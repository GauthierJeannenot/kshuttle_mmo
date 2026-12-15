/**
 * Simulation qui fait autorité pour une zone.
 *
 * Indépendante du réseau : la passerelle lui transmet les intentions des joueurs
 * (`setMove`, `attack`), appelle `step(dt)` à chaque tick, puis lit `snapshot()`
 * et vide la file d'événements (`drainEvents`). Cela la rend testable sans WebSocket.
 */

import type { EntityId, EntityKind, EntityState, ServerMessage, Vec2 } from "../../shared/protocol.ts";
import { config } from "./config.ts";
import { boxCollides, distance, moveWithCollisions, type Zone } from "./zone.ts";

export type GameEvent = Extract<ServerMessage, { t: "event" }>;

interface Combatant {
  id: EntityId;
  kind: EntityKind;
  name: string;
  pos: Vec2;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  respawnDelay: number;
  /** Instant (temps de simulation, s) à partir duquel une nouvelle attaque est permise. */
  nextAttackAt: number;
  /** Instant de réapparition si l'entité est morte, sinon null. */
  respawnAt: number | null;
}

export interface Player extends Combatant {
  kind: "player";
  /** Identifiant du personnage en base. */
  characterId: number;
  /** Direction voulue, appliquée à chaque tick jusqu'au prochain `move`. */
  moveDir: Vec2;
  /** Dernier `move.seq` reçu. */
  receivedSeq: number;
  /** Dernier `move.seq` appliqué par la simulation (renvoyé dans `snapshot.ackSeq`). */
  ackSeq: number;
}

export interface Monster extends Combatant {
  kind: "monster";
  spawn: Vec2;
  wanderDir: Vec2;
  wanderUntil: number;
  /** Cible de riposte : le dernier joueur qui l'a frappé. */
  aggroTarget: EntityId | null;
}

export type AttackResult = "ok" | "attacker_dead" | "no_target" | "invalid_target" | "target_dead" | "out_of_range" | "cooldown";

export interface PlayerSpawnInput {
  characterId: number;
  name: string;
  pos?: Vec2;
  hp?: number;
}

export interface WorldOptions {
  /** Générateur aléatoire dans [0, 1[ (injectable pour des tests déterministes). */
  rng?: () => number;
  /** Faire apparaître les monstres de la zone (désactivable dans les tests). */
  spawnMonsters?: boolean;
}

export class World {
  readonly zone: Zone;
  /** Temps de simulation écoulé, en secondes. */
  time = 0;
  tick = 0;

  private readonly players = new Map<EntityId, Player>();
  private readonly monsters = new Map<EntityId, Monster>();
  private events: GameEvent[] = [];
  private readonly rng: () => number;
  private nextMonsterId = 1;

  constructor(zone: Zone, options: WorldOptions = {}) {
    this.zone = zone;
    this.rng = options.rng ?? Math.random;
    if (options.spawnMonsters ?? true) {
      for (const spawn of zone.monsterSpawns) this.addMonster(spawn);
    }
  }

  // -------------------------------------------------------------------------
  // Entités
  // -------------------------------------------------------------------------

  static playerEntityId(characterId: number): EntityId {
    return `p${characterId}`;
  }

  addPlayer(input: PlayerSpawnInput): Player {
    const c = config.player;
    let pos = input.pos ? { ...input.pos } : { ...this.zone.playerSpawn };
    // Position enregistrée devenue invalide (zone modifiée depuis) : retour au point d'apparition.
    if (!this.isValidPosition(pos, c.radius)) pos = { ...this.zone.playerSpawn };
    let hp = input.hp ?? c.maxHp;
    if (!(hp > 0)) {
      // Personnage sauvegardé mort : il réapparaît directement.
      hp = c.maxHp;
      pos = { ...this.zone.playerSpawn };
    }
    const player: Player = {
      id: World.playerEntityId(input.characterId),
      kind: "player",
      characterId: input.characterId,
      name: input.name,
      pos,
      facing: 0,
      hp: Math.min(hp, c.maxHp),
      maxHp: c.maxHp,
      radius: c.radius,
      speed: c.speed,
      attackDamage: c.attackDamage,
      attackRange: c.attackRange,
      attackCooldown: c.attackCooldown,
      respawnDelay: c.respawnDelay,
      nextAttackAt: 0,
      respawnAt: null,
      moveDir: { x: 0, y: 0 },
      receivedSeq: -1,
      ackSeq: 0,
    };
    this.players.set(player.id, player);
    return player;
  }

  removePlayer(id: EntityId): void {
    this.players.delete(id);
    for (const m of this.monsters.values()) {
      if (m.aggroTarget === id) m.aggroTarget = null;
    }
  }

  addMonster(spawn: Vec2): Monster {
    const c = config.monster;
    const monster: Monster = {
      id: `m${this.nextMonsterId++}`,
      kind: "monster",
      name: c.name,
      pos: { ...spawn },
      facing: 0,
      hp: c.maxHp,
      maxHp: c.maxHp,
      radius: c.radius,
      speed: c.speed,
      attackDamage: c.attackDamage,
      attackRange: c.attackRange,
      attackCooldown: c.attackCooldown,
      respawnDelay: c.respawnDelay,
      nextAttackAt: 0,
      respawnAt: null,
      spawn: { ...spawn },
      wanderDir: { x: 0, y: 0 },
      wanderUntil: 0,
      aggroTarget: null,
    };
    this.monsters.set(monster.id, monster);
    return monster;
  }

  getPlayer(id: EntityId): Player | undefined {
    return this.players.get(id);
  }

  getMonster(id: EntityId): Monster | undefined {
    return this.monsters.get(id);
  }

  allMonsters(): Monster[] {
    return [...this.monsters.values()];
  }

  isValidPosition(pos: Vec2, radius: number): boolean {
    return Number.isFinite(pos.x) && Number.isFinite(pos.y) && !boxCollides(this.zone.info, pos, radius);
  }

  // -------------------------------------------------------------------------
  // Intentions des joueurs
  // -------------------------------------------------------------------------

  /**
   * Enregistre une intention de déplacement. Les `seq` périmés (inférieurs ou égaux
   * au dernier reçu, par ex. réordonnés) sont ignorés.
   */
  setMove(playerId: EntityId, seq: number, dir: Vec2): void {
    const p = this.players.get(playerId);
    if (!p || seq <= p.receivedSeq) return;
    p.receivedSeq = seq;
    const norm = Math.hypot(dir.x, dir.y);
    // Le contrat demande un vecteur normalisé ou nul ; on renormalise par prudence.
    p.moveDir = norm > 1e-6 ? { x: dir.x / norm, y: dir.y / norm } : { x: 0, y: 0 };
  }

  /** Attaque d'un joueur sur une cible. Le socle n'autorise que les monstres (pas de PvP). */
  attack(attackerId: EntityId, targetId: EntityId): AttackResult {
    const attacker = this.players.get(attackerId);
    if (!attacker || attacker.respawnAt !== null) return "attacker_dead";
    const target = this.monsters.get(targetId);
    if (!target) return this.players.has(targetId) ? "invalid_target" : "no_target";
    if (target.respawnAt !== null) return "target_dead";
    if (distance(attacker.pos, target.pos) > attacker.attackRange) return "out_of_range";
    if (this.time < attacker.nextAttackAt) return "cooldown";

    this.strike(attacker, target);
    // Riposte : le monstre prend pour cible le dernier joueur qui l'a frappé.
    if (target.respawnAt === null) target.aggroTarget = attacker.id;
    return "ok";
  }

  // -------------------------------------------------------------------------
  // Simulation
  // -------------------------------------------------------------------------

  step(dt: number): void {
    this.time += dt;
    this.tick++;

    for (const p of this.players.values()) {
      p.ackSeq = Math.max(p.ackSeq, p.receivedSeq);
      if (p.respawnAt !== null) {
        if (this.time >= p.respawnAt) this.respawn(p, this.zone.playerSpawn);
        continue;
      }
      if (p.moveDir.x !== 0 || p.moveDir.y !== 0) {
        p.facing = Math.atan2(p.moveDir.y, p.moveDir.x);
        p.pos = moveWithCollisions(this.zone.info, p.pos, { x: p.moveDir.x * p.speed * dt, y: p.moveDir.y * p.speed * dt }, p.radius);
      }
    }

    for (const m of this.monsters.values()) {
      if (m.respawnAt !== null) {
        if (this.time >= m.respawnAt) this.respawn(m, m.spawn);
        continue;
      }
      this.updateMonster(m, dt);
    }
  }

  snapshot(): EntityState[] {
    const out: EntityState[] = [];
    for (const e of [...this.players.values(), ...this.monsters.values()]) {
      out.push({
        id: e.id,
        kind: e.kind,
        name: e.name,
        pos: { x: round3(e.pos.x), y: round3(e.pos.y) },
        facing: round3(e.facing),
        hp: e.hp,
        maxHp: e.maxHp,
      });
    }
    return out;
  }

  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // -------------------------------------------------------------------------
  // Interne
  // -------------------------------------------------------------------------

  private strike(attacker: Combatant, target: Combatant): void {
    attacker.nextAttackAt = this.time + attacker.attackCooldown;
    attacker.facing = Math.atan2(target.pos.y - attacker.pos.y, target.pos.x - attacker.pos.x);
    const amount = Math.min(attacker.attackDamage, target.hp);
    target.hp -= amount;
    this.events.push({ t: "event", kind: "damage", target: target.id, amount, source: attacker.id });
    if (target.hp <= 0) this.kill(target, attacker.id);
  }

  private kill(e: Combatant, source: EntityId): void {
    e.hp = 0;
    e.respawnAt = this.time + e.respawnDelay;
    this.events.push({ t: "event", kind: "death", target: e.id, source });
    if (e.kind === "monster") {
      (e as Monster).aggroTarget = null;
    } else {
      (e as Player).moveDir = { x: 0, y: 0 };
      for (const m of this.monsters.values()) {
        if (m.aggroTarget === e.id) m.aggroTarget = null;
      }
    }
  }

  private respawn(e: Combatant, at: Vec2): void {
    e.hp = e.maxHp;
    e.pos = { ...at };
    e.respawnAt = null;
    e.nextAttackAt = this.time;
    if (e.kind === "player") (e as Player).moveDir = { x: 0, y: 0 };
    this.events.push({ t: "event", kind: "respawn", target: e.id });
  }

  private updateMonster(m: Monster, dt: number): void {
    const c = config.monster;

    // Riposte : poursuivre et frapper la cible, tant qu'elle est vivante et pas trop loin du point d'apparition.
    if (m.aggroTarget !== null) {
      const target = this.players.get(m.aggroTarget);
      if (!target || target.respawnAt !== null || distance(m.pos, m.spawn) > c.leashDistance) {
        m.aggroTarget = null;
      } else {
        const d = distance(m.pos, target.pos);
        if (d <= m.attackRange) {
          if (this.time >= m.nextAttackAt) this.strike(m, target);
        } else {
          const dir = { x: (target.pos.x - m.pos.x) / d, y: (target.pos.y - m.pos.y) / d };
          this.moveMonster(m, dir, dt);
        }
        return;
      }
    }

    // Errance : alterner marche dans une direction au hasard et pause, sans trop s'éloigner.
    if (this.time >= m.wanderUntil) {
      const [minPhase, maxPhase] = c.wanderPhase;
      m.wanderUntil = this.time + minPhase + this.rng() * (maxPhase - minPhase);
      const fromSpawn = distance(m.pos, m.spawn);
      if (fromSpawn > c.wanderRadius) {
        m.wanderDir = { x: (m.spawn.x - m.pos.x) / fromSpawn, y: (m.spawn.y - m.pos.y) / fromSpawn };
      } else if (this.rng() < 0.4) {
        m.wanderDir = { x: 0, y: 0 };
      } else {
        const angle = this.rng() * Math.PI * 2;
        m.wanderDir = { x: Math.cos(angle), y: Math.sin(angle) };
      }
    }
    if (m.wanderDir.x !== 0 || m.wanderDir.y !== 0) this.moveMonster(m, m.wanderDir, dt);
  }

  private moveMonster(m: Monster, dir: Vec2, dt: number): void {
    m.facing = Math.atan2(dir.y, dir.x);
    m.pos = moveWithCollisions(this.zone.info, m.pos, { x: dir.x * m.speed * dt, y: dir.y * m.speed * dt }, m.radius);
  }
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
