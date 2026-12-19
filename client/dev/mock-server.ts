/**
 * Serveur FACTICE pour essayer le client sans le vrai serveur. Il imite le contrat v2
 * (`shared/protocol.ts`) de façon simple ; ce n'est pas le serveur du jeu.
 *
 * Lancement : `npm run mock` (port 8090 par défaut).
 * Variables :
 * - PORT : port d'écoute ;
 * - MOCK_LATENCY_MS : latence simulée dans chaque sens ;
 * - MOCK_BUILD : build des nouveaux personnages (`bulwark` par défaut, `thunder`, `hunter`, `runecaster`, `volva`, `valkyrie`) ;
 * - MOCK_MAX_PLAYERS : joueurs simultanés au plus (30 par défaut) ;
 * - MOCK_BOT : `0` pour ne pas faire apparaître le compagnon factice qui chasse seul
 *   (il accepte toute invitation de groupe : clic droit sur lui ou `/inviter Ylva`).
 *
 * Imite : un `move` = un tick (`shared/simulation.ts`), validation stricte (`bad_message`),
 * débits (`LIMITS`), codes de fermeture (`CLOSE_CODES`), entités mortes gardées à `hp = 0`.
 */
import { WebSocketServer, type WebSocket } from "ws";
import {
  BASE_CLASSES,
  EVOLUTION_BASE,
  EVOLUTIONS,
  CLOSE_CODES,
  LIMITS,
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  type ClientMessage,
  type BaseClass,
  type Evolution,
  type ServerMessage,
} from "../../shared/protocol";
import { HOMUN_SKILLS, makeRecipes, SHOP } from "./mock/content";
import { MockParties } from "./mock/party";
import { validateClientMessage } from "./mock/validate";
import { INVENTORY_SIZE, MockWorld, STORAGE_SIZE, type Character } from "./mock/world";

const PORT = Number(process.env.PORT ?? 8090);
const LATENCY_MS = Number(process.env.MOCK_LATENCY_MS ?? 0);
/** Classe par défaut d'un nouveau personnage sans `hello.job` (`MOCK_JOB`). */
/** `MOCK_JOB` peut aussi nommer une évolution (ex. `alchemist`) : le personnage naît déjà évolué. */
const MOCK_EVOLUTION = (EVOLUTIONS as readonly string[]).includes(process.env.MOCK_JOB ?? "") ? (process.env.MOCK_JOB as Evolution) : null;
const JOB = (MOCK_EVOLUTION ? EVOLUTION_BASE[MOCK_EVOLUTION] : (BASE_CLASSES as readonly string[]).includes(process.env.MOCK_JOB ?? "") ? process.env.MOCK_JOB : "guardian") as BaseClass;
const MAX_PLAYERS = Number(process.env.MOCK_MAX_PLAYERS ?? 30);
const WITH_BOT = process.env.MOCK_BOT !== "0";
/** Violations de débit tolérées (sur 10 s) avant fermeture 4004. */
const RATE_STRIKES = 5;

interface Client {
  ws: WebSocket;
  character: Character | null;
  token: string | null;
  bucket: Bucket;
  chatBucket: Bucket;
  strikes: number[];
  helloTimer: ReturnType<typeof setTimeout>;
}

class Bucket {
  private tokens: number;
  private last = Date.now();
  constructor(
    private readonly rate: number,
    private readonly burst: number,
  ) {
    this.tokens = burst;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
  retryAfterMs(): number {
    return Math.ceil(((1 - this.tokens) / this.rate) * 1000);
  }
}

const clients = new Set<Client>();
/** Personnages connus par jeton (survivent à la déconnexion tant que le factice tourne). */
const characters = new Map<string, Character>();

function sendRaw(ws: WebSocket, msg: ServerMessage): void {
  const data = JSON.stringify(msg);
  const out = () => ws.readyState === ws.OPEN && ws.send(data);
  if (LATENCY_MS > 0) setTimeout(out, LATENCY_MS);
  else out();
}

function closeWith(ws: WebSocket, code: number, reason: string): void {
  const close = () => ws.readyState === ws.OPEN && ws.close(code, reason);
  if (LATENCY_MS > 0) setTimeout(close, LATENCY_MS + 5);
  else close();
}

const world = new MockWorld((to, msg) => {
  for (const c of clients) {
    if (!c.character) continue;
    if (to === "zone" || to === c.character.id) sendRaw(c.ws, msg);
  }
});

let bot: Character | null = null;
const parties = new MockParties(
  () => [...[...clients].flatMap((c) => (c.character ? [c.character] : [])), ...(bot ? [bot] : [])],
  (to, msg) => {
    for (const c of clients) if (c.character?.id === to) sendRaw(c.ws, msg);
  },
  world.zone.id,
);
setInterval(() => parties.flush(), 250);

function chatAll(from: string, text: string): void {
  for (const c of clients) if (c.character) sendRaw(c.ws, { t: "chat", channel: "zone", from, text });
}

function handle(c: Client, msg: ClientMessage): void {
  if (msg.t === "hello") {
    if (c.character) {
      sendRaw(c.ws, { t: "error", code: "bad_message", message: "hello déjà reçu." });
      return;
    }
    clearTimeout(c.helloTimer);
    if (msg.protocol !== PROTOCOL_VERSION) {
      sendRaw(c.ws, { t: "error", code: "protocol_mismatch", message: `Le serveur parle la version ${PROTOCOL_VERSION}.` });
      closeWith(c.ws, CLOSE_CODES.protocolMismatch, "protocol_mismatch");
      return;
    }
    const playing = [...clients].filter((o) => o.character).length;
    let character = msg.token ? characters.get(msg.token) : undefined;
    // Même personnage connecté ailleurs : l'ancienne connexion est fermée (4003).
    const previous = character ? [...clients].find((o) => o !== c && o.character === character) : undefined;
    if (!previous && playing >= MAX_PLAYERS) {
      sendRaw(c.ws, { t: "error", code: "server_full", message: "Serveur plein.", retryAfterMs: 5000 });
      closeWith(c.ws, CLOSE_CODES.serverFull, "server_full");
      return;
    }
    if (previous) {
      previous.character = null;
      closeWith(previous.ws, CLOSE_CODES.connectedElsewhere, "connected_elsewhere");
    }
    let token = msg.token;
    if (!character || !token) {
      token = `jeton-${Math.random().toString(36).slice(2)}`;
      const name = msg.name.trim().slice(0, LIMITS.nameMax) || "Anonyme";
      character = world.createCharacter(name, msg.job ?? JOB);
      if (MOCK_EVOLUTION) world.forceEvolution(character, MOCK_EVOLUTION);
      characters.set(token, character);
    }
    world.enter(character);
    c.character = character;
    c.token = token;
    sendRaw(c.ws, {
      t: "welcome",
      protocol: PROTOCOL_VERSION,
      you: character.id,
      token,
      zone: world.zone,
      skills: world.skillInfos(),
      self: world.selfState(character),
      inventory: structuredClone(character.inventory),
      inventorySize: INVENTORY_SIZE,
      cart: structuredClone(character.cartItems),
      homunSkills: structuredClone(HOMUN_SKILLS),
      referenceBuilds: [],
      rift: null,
      shop: structuredClone(SHOP),
      storage: structuredClone(character.storage),
      storageSize: STORAGE_SIZE,
      recipes: makeRecipes(character.level, character.attributes.dex, character.attributes.luk),
    });
    chatAll("Serveur factice", `${character.name} entre dans la zone.`);
    return;
  }
  const me = c.character;
  if (!me) {
    sendRaw(c.ws, { t: "error", code: "bad_message", message: "Envoyez d'abord hello." });
    return;
  }
  switch (msg.t) {
    case "chat": {
      if (!c.chatBucket.take()) {
        sendRaw(c.ws, { t: "error", code: "rate_limited", message: "Chat trop rapide.", retryAfterMs: c.chatBucket.retryAfterMs() });
        return;
      }
      const members = msg.channel === "party" ? parties.members(me.id) : null;
      if (msg.channel === "party" && !members) {
        sendRaw(c.ws, { t: "rejected", action: "chat", reason: "no_party" });
        return;
      }
      for (const o of clients) {
        if (!o.character || (members && !members.includes(o.character.id))) continue;
        sendRaw(o.ws, { t: "chat", channel: msg.channel, from: me.name, text: msg.text.trim() });
      }
      break;
    }
    case "party_invite":
    case "party_answer":
    case "party_leave":
    case "party_kick":
      parties.handle(me, msg);
      break;
    case "ping":
      sendRaw(c.ws, { t: "pong", clientTime: msg.clientTime, serverTime: world.wall() });
      break;
    default:
      world.handle(me, msg);
  }
}

function strike(c: Client): void {
  const now = Date.now();
  c.strikes = c.strikes.filter((t) => now - t < 10_000);
  c.strikes.push(now);
  sendRaw(c.ws, { t: "error", code: "rate_limited", message: "Trop de messages.", retryAfterMs: c.bucket.retryAfterMs() });
  if (c.strikes.length >= RATE_STRIKES) closeWith(c.ws, CLOSE_CODES.rateExceeded, "rate_exceeded");
}

const wss = new WebSocketServer({ port: PORT });
wss.on("listening", () => {
  console.log(`Serveur factice prêt sur ws://localhost:${PORT} (latence simulée : ${LATENCY_MS} ms, classe par défaut : ${JOB})`);
});
wss.on("error", (err) => {
  console.error(`Serveur factice : impossible d'écouter sur le port ${PORT} :`, err.message);
  process.exit(1);
});
wss.on("connection", (ws) => {
  const c: Client = {
    ws,
    character: null,
    token: null,
    bucket: new Bucket(LIMITS.messagesPerSecond, LIMITS.messagesBurst),
    chatBucket: new Bucket(LIMITS.chatPerSecond, LIMITS.chatBurst),
    strikes: [],
    helloTimer: setTimeout(() => closeWith(ws, CLOSE_CODES.helloTimeout, "hello_timeout"), LIMITS.helloTimeoutMs),
  };
  clients.add(c);
  ws.on("message", (raw) => {
    if (String(raw).length > 4096) {
      sendRaw(ws, { t: "error", code: "bad_message", message: "Trame trop longue." });
      return;
    }
    if (!c.bucket.take()) {
      strike(c);
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(String(raw));
    } catch {
      sendRaw(ws, { t: "error", code: "bad_message", message: "JSON invalide." });
      return;
    }
    const problem = validateClientMessage(data);
    if (problem) {
      console.warn("Message refusé :", problem, String(raw).slice(0, 200));
      sendRaw(ws, { t: "error", code: "bad_message", message: problem });
      return;
    }
    const msg = data as ClientMessage;
    const run = () => {
      if (clients.has(c)) handle(c, msg);
    };
    if (LATENCY_MS > 0) setTimeout(run, LATENCY_MS);
    else run();
  });
  ws.on("close", () => {
    clearTimeout(c.helloTimer);
    clients.delete(c);
    const ch = c.character;
    if (ch) {
      world.leave(ch.id);
      parties.remove(ch.id);
      chatAll("Serveur factice", `${ch.name} quitte la zone.`);
    }
  });
});

// Compagnon factice : un autre « joueur » qui chasse seul, pour voir des monstres attribués à quelqu'un d'autre.
if (WITH_BOT) {
  bot = world.createCharacter("Ylva", "archer", true);
  world.enter(bot);
}

// Pas fixe qui rattrape le temps réel : sous Windows, setInterval(50) tourne plus lentement
// (résolution ≈ 15,6 ms), ce qui ferait déborder la file des `move` envoyés à 20 Hz.
const TICK_MS = 1000 / SERVER_TICK_HZ;
let nextTickAt = performance.now();
setInterval(() => {
  const t = performance.now();
  let steps = 0;
  while (t >= nextTickAt && steps++ < 10) {
    world.step();
    if (world.snapshotDue()) {
      const entities = world.snapshotEntities();
      for (const c of clients) {
        if (!c.character) continue;
        sendRaw(c.ws, {
          t: "snapshot",
          tick: world.tick,
          serverTime: world.wall(),
          ackSeq: world.ackOf(c.character.id),
          entities,
        });
      }
    }
    nextTickAt += TICK_MS;
  }
  if (t - nextTickAt > 1000) nextTickAt = t; // trop de retard (machine en pause) : on repart
}, 5);

// Arrêt propre : les clients sont prévenus (4006) et se reconnecteront.
process.on("SIGINT", () => {
  for (const c of clients) c.ws.close(CLOSE_CODES.serverShutdown, "server_shutdown");
  setTimeout(() => process.exit(0), 100);
});
