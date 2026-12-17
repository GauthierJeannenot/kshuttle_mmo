/**
 * Calibrage des boss de zone (contrat 2.13) : 9 joueurs de niveau 30 en 3 groupes de 3 (tank, soigneur, dégâts),
 * équipement forgé du palier 3, réglage « focus », sans potion. Cible : boss vaincu en ~10 min, peu de morts
 * grâce aux soigneurs ; un groupe seul n'y arrive pas.
 *
 * Usage : SEED=1 npx tsx scripts/boss-raid.ts [zone] [groupes] [minutes max] [×PV] [×ATK boss] [×ATK escorte] [état retiré]
 * (RAID_DEBUG=1 : état des joueurs toutes les 20 s).
 *
 * Mesures du 17/12/2026 (3 graines) : 9 joueurs tuent Eldkló en 10 min, Hati en 10-11 min, Brokkr en 10 min ;
 * un groupe seul met 27 à 60 min.
 */
import type { Job, ZoneId } from "../../shared/protocol.ts";
import { addXp } from "../src/character.ts";
import { xpToNext } from "../src/content/progression.ts";
import { MONSTER_TYPES_BY_ID, monsterStats } from "../src/content/monsters.ts";
import { ZONES } from "../src/content/zones.ts";
import { findPath } from "../src/pathfinding.ts";
import { PartyManager } from "../src/party.ts";
import { World, type Player } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";
import { TIER3_GEAR } from "./balance-gear.ts";
import { botAllocate, botBars, botLearn, equipGear, jobCharacter } from "../test/sim-helpers.ts";

/** Composition : un tank, un soigneur, un dégât par groupe. */
const GROUPS: Job[][] = [
  ["guardian", "support", "mage"],
  ["guardian", "support", "archer"],
  ["guardian", "support", "thief"],
];
/** Niveau de métier d'un joueur de niveau 30 (classe de départ). */
const JOB_LEVEL = 35;
/** Retour au combat après une mort (réapparition puis marche). */
const WALK_BACK_S = 20;

export interface RaidResult {
  killed: boolean;
  seconds: number;
  deaths: number;
  bossHpLeftPct: number;
  /** Dégâts subis par les joueurs, par source. */
  taken: { boss: number; escort: number; other: number };
  /** Dégâts infligés au boss par seconde. */
  dps: number;
  /** Soins reçus par les joueurs. */
  healed: number;
  /** Autres dégâts subis, par monstre ou état. */
  otherBy: Record<string, number>;
  /** Morts par classe et par phase (fin = boss sous 30 % de PV). */
  deathsBy: Record<string, number>;
  /** Dégâts du boss par compétence. */
  bySkill: Record<string, number>;
}

/** Multiplicateurs d'essai sur les PV et l'ATK du boss (calibrage sans toucher aux fiches). */
export interface RaidTuning {
  hpMul?: number;
  atkMul?: number;
  escortAtkMul?: number;
  /** Retire les compétences du boss qui infligent ce type d'état (essai). */
  withoutAilment?: string;
}

export function raid(zoneId: ZoneId, groups: number, maxMinutes: number, seed = 1, tuning: RaidTuning = {}): RaidResult {
  let s = seed;
  const rng = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const pm = new PartyManager();
  const zone = zoneFromDef(ZONES.find((z) => z.id === zoneId)!);
  const world = new World(zone, { rng, partyOf: (id) => pm.partyOf(id)?.members ?? null });
  world.step(); // le boss prend sa place
  const boss = world.allMonsters().find((m) => m.type.mvp)!;
  // Les stats de monstre sont en cache par type : on les ajuste en place (processus d'essai à part).
  const scale = (t: typeof boss.type, k: number) => {
    const st = monsterStats(t) as { atkMin: number; atkMax: number };
    st.atkMin = Math.round(st.atkMin * k);
    st.atkMax = Math.round(st.atkMax * k);
  };
  scale(boss.type, tuning.atkMul ?? 1);
  scale(MONSTER_TYPES_BY_ID.get(boss.type.escortType!)!, tuning.escortAtkMul ?? 1);
  boss.maxHp = boss.hp = Math.round(boss.maxHp * (tuning.hpMul ?? 1));
  if (tuning.withoutAilment) {
    boss.type = { ...boss.type, skills: boss.type.skills.filter((k) => !(k.effect.kind === "attack" && k.effect.ailment?.id === tuning.withoutAilment)) };
  }
  const taken = { boss: 0, escort: 0, other: 0 };
  let dealt = 0;
  let healed = 0;
  const deathsBy: Record<string, number> = {};
  const otherBy: Record<string, number> = {};
  const bySkill: Record<string, number> = {};
  const players: Player[] = [];
  /** Place joignable par le boss autour de lui (sinon il se téléporte, comme dans Ragnarok). */
  const near = (k: number) => {
    for (let r = 2; r < 8; r += 0.5) {
      const a = k * 0.7 + r;
      const c = { x: boss.pos.x + Math.cos(a) * r, y: boss.pos.y + Math.sin(a) * r };
      if (findPath(zone.info, boss.pos, c)) return c;
    }
    return { ...boss.pos };
  };
  GROUPS.slice(0, groups).forEach((jobs, g) => {
    const members = jobs.map((job, i) => {
      const data = jobCharacter(zone.info.id, zone.playerSpawn, job);
      while (data.level < 30) addXp(data, xpToNext(data.level) - data.xp);
      data.xp = 0;
      data.jobs[job] = { level: JOB_LEVEL, xp: 0 };
      equipGear(data, TIER3_GEAR[job]);
      botAllocate(data);
      botLearn(data);
      data.hp = Number.MAX_SAFE_INTEGER;
      const p = world.addPlayer({ characterId: g * 3 + i + 1, name: `${job}${g + 1}`, data });
      p.pos = near(g * 3 + i);
      world.setAutoConfig(p.id, {
        ...botBars(p.data),
        targets: "all",
        potionBelowPct: 0,
        restBelowPct: 0,
        hunt: { mode: "zone" },
        cureAilments: [],
        bosses: "focus",
      });
      world.setAutoEnabled(p.id, true);
      return p;
    });
    for (const m of members.slice(1)) {
      pm.invite(members[0]!.id, m.id, 0);
      pm.answer(m.id, members[0]!.id, true, 0);
    }
    players.push(...members);
  });
  if (process.env.RAID_DEBUG) for (const p of players) console.log(p.name, JSON.stringify(p.data.autoCombat.config.skillOrder), JSON.stringify(p.data.autoCombat.config.supportOrder), JSON.stringify(p.data.skills), "PV", p.hp, "SP", p.sp, "DEF", p.stats.derived.def, p.stats.derived.softDef ?? "", "FLEE", p.stats.derived.flee);
  // Le premier coup lance le combat (boss passif).
  const back = new Map<string, number>();
  let deaths = 0;
  const ticks = maxMinutes * 60 * 20;
  const start = world.time;
  for (let i = 0; i < ticks && boss.hp > 0 && boss.respawnAt === null; i++) {
    world.step();
    for (const ev of world.drainEvents()) {
      const player = "target" in ev && players.some((p) => p.id === ev.target);
      if (ev.kind === "death" && player) {
        deaths++;
        const who = players.find((p) => p.id === ev.target)!.data.job;
        deathsBy[who] = (deathsBy[who] ?? 0) + 1;
        const phase = boss.hp / boss.maxHp < 0.3 ? "fin" : "début";
        deathsBy[phase] = (deathsBy[phase] ?? 0) + 1;
      }
      if (ev.kind === "respawn" && player) back.set(ev.target, world.time + WALK_BACK_S);
      if (ev.kind === "damage" && player) {
        const src = world.getMonster(ev.source);
        if (ev.source === boss.id) {
          taken.boss += ev.amount;
          const k = ev.skill ?? ev.ailment ?? "attaque";
          bySkill[k] = (bySkill[k] ?? 0) + ev.amount;
        }
        else if (src?.escortOf === boss.id) taken.escort += ev.amount;
        else {
          taken.other += ev.amount;
          const k = src ? src.type.id : (ev.ailment ?? ev.skill ?? "?");
          otherBy[k] = (otherBy[k] ?? 0) + ev.amount;
        }
      }
      if (ev.kind === "damage" && ev.target === boss.id) dealt += ev.amount;
      if (ev.kind === "heal" && player) healed += ev.amount;
    }
    world.drainOutbox();
    world.drainZoneMessages();
    if (process.env.RAID_DEBUG && i % 400 === 0)
      console.log(Math.round(world.time - start), `boss ${boss.pos.x.toFixed(0)},${boss.pos.y.toFixed(0)}`, players.map((p) => `${p.name}:${p.hp}@${Math.round(Math.hypot(p.pos.x - boss.pos.x, p.pos.y - boss.pos.y))}>${p.autoTarget === boss.id ? "B" : (p.autoTarget ?? "-")}`).join(" "));
    for (const [id, at] of back) {
      if (world.time < at) continue;
      back.delete(id);
      const p = players.find((x) => x.id === id)!;
      p.pos = near(players.indexOf(p));
    }
  }
  const seconds = Math.round(world.time - start);
  return {
    killed: boss.hp <= 0 || boss.respawnAt !== null,
    seconds,
    deaths,
    bossHpLeftPct: Math.round((100 * boss.hp) / boss.maxHp),
    taken,
    dps: Math.round(dealt / Math.max(1, seconds)),
    healed,
    bySkill,
    deathsBy,
    otherBy,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const zone = (process.argv[2] ?? "jarnvidr") as ZoneId;
  const groups = Number(process.argv[3] ?? 3);
  const minutes = Number(process.argv[4] ?? 30);
  const tuning: RaidTuning = { hpMul: Number(process.argv[5] ?? 1), atkMul: Number(process.argv[6] ?? 1), escortAtkMul: Number(process.argv[7] ?? 1), withoutAilment: process.argv[8] };
  // Une graine par processus : les réglages s'appliquent en place sur les stats en cache.
  for (const seed of [Number(process.env.SEED ?? 1)]) console.log(zone, `${groups} groupe(s)`, `graine ${seed}`, JSON.stringify(raid(zone, groups, minutes, seed, tuning)));
}
