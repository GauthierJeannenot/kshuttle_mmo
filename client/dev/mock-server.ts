/**
 * Serveur FACTICE pour essayer le client sans le vrai serveur (qui vit sur une autre branche).
 * Il imite `shared/protocol.ts` de façon simple ; ce n'est pas le serveur du jeu.
 *
 * Lancement : `npm run mock` (port 8090 par défaut).
 * Variables : PORT (port d'écoute), MOCK_LATENCY_MS (latence simulée dans chaque sens).
 *
 * Hypothèses imitées (voir NOTES-PROTOCOLE.md) : un `move` = un tick de déplacement,
 * vitesse et collisions identiques à `src/game/movement.ts`, portée d'attaque de 2 tuiles.
 */
import { WebSocketServer, type WebSocket } from "ws";
import {
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  type ClientMessage,
  type EntityState,
  type ServerMessage,
  type Vec2,
  type ZoneInfo,
} from "../../shared/protocol";
import { collides, normalize, stepMovement } from "../src/game/movement";

const PORT = Number(process.env.PORT ?? 8090);
const LATENCY_MS = Number(process.env.MOCK_LATENCY_MS ?? 0);
const TICK_S = 1 / SERVER_TICK_HZ;
const ATTACK_RANGE = 2;
const ATTACK_COOLDOWN_S = 0.6;
const MONSTER_RESPAWN_S = 5;
const PLAYER_RESPAWN_S = 3;
const MAX_MESSAGES_PER_SECOND = 60;
const MONSTER_SPEED = 1.2;

// --- Zone de démonstration : bordure de murs + quelques blocs, générée de façon déterministe.
function makeZone(): ZoneInfo {
  const width = 40;
  const height = 30;
  const tiles: number[][] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      const nearSpawn = Math.abs(x - 20) < 4 && Math.abs(y - 15) < 4;
      row.push(border || (!nearSpawn && rand() < 0.07) ? 1 : 0);
    }
    tiles.push(row);
  }
  // Un petit mur en L pour tester le glissement.
  for (let x = 8; x < 16; x++) tiles[8]![x] = 1;
  for (let y = 8; y < 14; y++) tiles[y]![8] = 1;
  return { id: "clairiere-test", name: "Clairière de test", width, height, tiles };
}

const zone = makeZone();

interface Entity extends EntityState {
  spawn: Vec2;
  deadUntil: number | null;
  wanderDir: Vec2;
  wanderUntil: number;
}

interface Client {
  ws: WebSocket;
  entityId: string | null;
  token: string | null;
  queue: { seq: number; dir: Vec2 }[];
  ackSeq: number;
  lastAttack: number;
  msgWindowStart: number;
  msgCount: number;
}

const entities = new Map<string, Entity>();
const clients = new Set<Client>();
/** Personnages connus par jeton (survivent à la déconnexion tant que le factice tourne). */
const characters = new Map<string, Entity>();
let tick = 0;
let nextId = 1;
const now = () => tick * TICK_S;

function freeSpot(near: Vec2): Vec2 {
  for (let i = 0; i < 200; i++) {
    const p = { x: near.x + (Math.random() - 0.5) * 6, y: near.y + (Math.random() - 0.5) * 6 };
    if (!collides(zone, p)) return p;
  }
  return { ...near };
}

function makeEntity(kind: EntityState["kind"], name: string, pos: Vec2, maxHp: number): Entity {
  return {
    id: `${kind[0]}${nextId++}`,
    kind,
    name,
    pos: { ...pos },
    facing: 0,
    hp: maxHp,
    maxHp,
    spawn: { ...pos },
    deadUntil: null,
    wanderDir: { x: 0, y: 0 },
    wanderUntil: 0,
  };
}

// Monstres provisoires (noms inventés, passifs).
const MONSTER_NAMES = ["Gloubule", "Ronceboule", "Pétiole", "Mousserin", "Cailloute"];
for (let i = 0; i < 12; i++) {
  const spot = freeSpot({ x: 6 + Math.random() * 28, y: 5 + Math.random() * 20 });
  const m = makeEntity("monster", MONSTER_NAMES[i % MONSTER_NAMES.length]!, spot, 40);
  entities.set(m.id, m);
}
const guide = makeEntity("npc", "Guide", { x: 22.5, y: 13.5 }, 100);
entities.set(guide.id, guide);

function send(c: Client, msg: ServerMessage): void {
  const data = JSON.stringify(msg);
  const out = () => c.ws.readyState === c.ws.OPEN && c.ws.send(data);
  if (LATENCY_MS > 0) setTimeout(out, LATENCY_MS);
  else out();
}

function broadcast(msg: ServerMessage): void {
  for (const c of clients) if (c.entityId) send(c, msg);
}

function handle(c: Client, msg: ClientMessage): void {
  if (msg.t !== "hello" && !c.entityId) {
    send(c, { t: "error", code: "bad_message", message: "Envoyez d'abord hello." });
    return;
  }
  switch (msg.t) {
    case "hello": {
      if (msg.protocol !== PROTOCOL_VERSION) {
        send(c, { t: "error", code: "protocol_mismatch", message: `Le serveur parle la version ${PROTOCOL_VERSION}.` });
        c.ws.close();
        return;
      }
      let entity = msg.token ? characters.get(msg.token) : undefined;
      let token = msg.token;
      if (!entity || !token) {
        token = `jeton-${Math.random().toString(36).slice(2)}`;
        entity = makeEntity("player", String(msg.name).slice(0, 20) || "Anonyme", freeSpot({ x: 20, y: 15 }), 100);
        characters.set(token, entity);
      }
      entity.name = String(msg.name).slice(0, 20) || entity.name;
      entities.set(entity.id, entity);
      c.entityId = entity.id;
      c.token = token;
      send(c, { t: "welcome", protocol: PROTOCOL_VERSION, you: entity.id, token, zone });
      broadcast({ t: "chat", from: "Serveur factice", text: `${entity.name} entre dans la zone.` });
      break;
    }
    case "move":
      if (typeof msg.seq !== "number" || typeof msg.dir?.x !== "number" || typeof msg.dir?.y !== "number") {
        send(c, { t: "error", code: "bad_message", message: "move invalide" });
        return;
      }
      if (msg.seq <= c.ackSeq) return;
      if (c.queue.length > 10) {
        console.warn(`File des move pleine pour ${c.entityId} : intention ${msg.seq} ignorée.`);
        return;
      }
      c.queue.push({ seq: msg.seq, dir: normalize(msg.dir) });
      break;
    case "attack": {
      const self = entities.get(c.entityId!)!;
      const target = entities.get(msg.target);
      if (!target || target.kind !== "monster" || target.deadUntil !== null || self.deadUntil !== null) return;
      if (Math.hypot(target.pos.x - self.pos.x, target.pos.y - self.pos.y) > ATTACK_RANGE) {
        send(c, { t: "chat", from: "Serveur factice", text: "Trop loin pour attaquer." });
        return;
      }
      if (now() - c.lastAttack < ATTACK_COOLDOWN_S) return;
      c.lastAttack = now();
      self.facing = Math.atan2(target.pos.y - self.pos.y, target.pos.x - self.pos.x);
      const amount = 6 + Math.floor(Math.random() * 10);
      target.hp = Math.max(0, target.hp - amount);
      broadcast({ t: "event", kind: "damage", target: target.id, amount, source: self.id });
      if (target.hp === 0) {
        target.deadUntil = now() + MONSTER_RESPAWN_S;
        broadcast({ t: "event", kind: "death", target: target.id, source: self.id });
      } else {
        // Monstre passif : il riposte seulement quand on le frappe.
        const back = 2 + Math.floor(Math.random() * 5);
        self.hp = Math.max(0, self.hp - back);
        broadcast({ t: "event", kind: "damage", target: self.id, amount: back, source: target.id });
        if (self.hp === 0) {
          self.deadUntil = now() + PLAYER_RESPAWN_S;
          broadcast({ t: "event", kind: "death", target: self.id, source: target.id });
        }
      }
      break;
    }
    case "chat": {
      const text = String(msg.text ?? "").trim().slice(0, 200);
      if (text) broadcast({ t: "chat", from: entities.get(c.entityId!)!.name, text });
      break;
    }
    case "ping":
      send(c, { t: "pong", clientTime: msg.clientTime, serverTime: Date.now() });
      break;
    default:
      send(c, { t: "error", code: "bad_message", message: "Type de message inconnu." });
  }
}

function simulate(): void {
  tick++;
  const t = now();
  // Un `move` consommé par tick et par joueur.
  for (const c of clients) {
    const e = c.entityId ? entities.get(c.entityId) : undefined;
    const input = c.queue.shift();
    if (!e || !input) continue;
    c.ackSeq = input.seq;
    if (e.deadUntil !== null) continue;
    e.pos = stepMovement(zone, e.pos, input.dir, TICK_S);
    if (input.dir.x !== 0 || input.dir.y !== 0) e.facing = Math.atan2(input.dir.y, input.dir.x);
  }
  for (const e of entities.values()) {
    if (e.deadUntil !== null) {
      if (t >= e.deadUntil) {
        e.deadUntil = null;
        e.hp = e.maxHp;
        e.pos = e.kind === "monster" ? freeSpot(e.spawn) : freeSpot({ x: 20, y: 15 });
        broadcast({ t: "event", kind: "respawn", target: e.id });
      }
      continue;
    }
    if (e.kind === "monster") {
      if (t >= e.wanderUntil) {
        const a = Math.random() * Math.PI * 2;
        e.wanderDir = Math.random() < 0.4 ? { x: 0, y: 0 } : { x: Math.cos(a), y: Math.sin(a) };
        e.wanderUntil = t + 1 + Math.random() * 3;
      }
      const before = e.pos;
      e.pos = stepMovement(zone, e.pos, e.wanderDir, TICK_S, MONSTER_SPEED);
      if (e.wanderDir.x !== 0 || e.wanderDir.y !== 0) e.facing = Math.atan2(e.wanderDir.y, e.wanderDir.x);
      if (before.x === e.pos.x && before.y === e.pos.y) e.wanderUntil = t;
    }
  }
  if (tick % (SERVER_TICK_HZ / SNAPSHOT_HZ) === 0) {
    // Les monstres morts disparaissent de l'instantané ; les joueurs morts restent (hp = 0).
    const list: EntityState[] = [...entities.values()]
      .filter((e) => e.kind !== "monster" || e.deadUntil === null)
      .map(({ id, kind, name, pos, facing, hp, maxHp }) => ({ id, kind, name, pos: { ...pos }, facing, hp, maxHp }));
    for (const c of clients) {
      if (c.entityId) send(c, { t: "snapshot", tick, ackSeq: c.ackSeq, entities: list });
    }
  }
}

const wss = new WebSocketServer({ port: PORT });
wss.on("listening", () => {
  console.log(`Serveur factice prêt sur ws://localhost:${PORT} (latence simulée : ${LATENCY_MS} ms)`);
});
wss.on("error", (err) => {
  console.error(`Serveur factice : impossible d'écouter sur le port ${PORT} :`, err.message);
  process.exit(1);
});
wss.on("connection", (ws) => {
  const c: Client = {
    ws,
    entityId: null,
    token: null,
    queue: [],
    ackSeq: 0,
    lastAttack: -Infinity,
    msgWindowStart: Date.now(),
    msgCount: 0,
  };
  clients.add(c);
  ws.on("message", (raw) => {
    const at = Date.now();
    if (at - c.msgWindowStart > 1000) {
      c.msgWindowStart = at;
      c.msgCount = 0;
    }
    if (++c.msgCount > MAX_MESSAGES_PER_SECOND) {
      if (c.msgCount === MAX_MESSAGES_PER_SECOND + 1) {
        send(c, { t: "error", code: "rate_limited", message: "Trop de messages." });
      }
      return;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      send(c, { t: "error", code: "bad_message", message: "JSON invalide." });
      return;
    }
    const process = () => handle(c, msg);
    if (LATENCY_MS > 0) setTimeout(process, LATENCY_MS);
    else process();
  });
  ws.on("close", () => {
    clients.delete(c);
    if (c.entityId) {
      const e = entities.get(c.entityId);
      entities.delete(c.entityId);
      if (e) broadcast({ t: "chat", from: "Serveur factice", text: `${e.name} quitte la zone.` });
    }
  });
});

// Pas fixe qui rattrape le temps réel : sous Windows, setInterval(50) tourne plus lentement
// (résolution ≈ 15,6 ms), ce qui ferait déborder la file des `move` envoyés à 20 Hz.
const TICK_MS = 1000 / SERVER_TICK_HZ;
let nextTickAt = performance.now();
setInterval(() => {
  const t = performance.now();
  let steps = 0;
  while (t >= nextTickAt && steps++ < 10) {
    simulate();
    nextTickAt += TICK_MS;
  }
  if (t - nextTickAt > 1000) nextTickAt = t; // trop de retard (machine en pause) : on repart
}, 5);
