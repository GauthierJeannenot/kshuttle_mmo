/**
 * Test de fumée sans rendu : un client Node utilise la même logique que le navigateur
 * (GameSession) contre un serveur (factice par défaut), se déplace puis s'arrête,
 * mesure l'écart entre position prédite et position serveur, puis active le combat
 * automatique et attend de l'XP.
 *
 * Lancement : `npm run smoke` (serveur factice démarré à part), ou
 * `npx tsx dev/smoke.ts ws://localhost:8080` pour viser un autre serveur.
 */
import WebSocket from "ws";
import { PROTOCOL_VERSION, type ClientMessage, type Vec2 } from "../../shared/protocol";
import { GameSession } from "../src/game/session";
import { parseServerMessage } from "../src/net/messages";

const url = process.argv[2] ?? "ws://localhost:8090";
const ws = new WebSocket(url);
const sender = {
  get isOpen() {
    return ws.readyState === WebSocket.OPEN;
  },
  send(msg: ClientMessage) {
    if (!this.isOpen) return false;
    ws.send(JSON.stringify(msg));
    return true;
  },
};
const session = new GameSession(sender);
const t0 = performance.now();
ws.on("open", () => sender.send({ t: "hello", protocol: PROTOCOL_VERSION, name: "Fumee" }));
ws.on("message", (raw) => {
  const msg = parseServerMessage(String(raw));
  if (msg) session.onMessage(msg, performance.now());
});

let maxOffset = 0;
let dir: Vec2 = { x: 0, y: 0 };
let last = performance.now();
const loop = setInterval(() => {
  const now = performance.now();
  session.update(now - last, dir, now);
  last = now;
  const p = session.state.predictor;
  maxOffset = Math.max(maxOffset, Math.hypot(p.visualOffset.x, p.visualOffset.y));
}, 16);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  while (!session.state.canMove()) {
    if (performance.now() - t0 > 5000) throw new Error(`Pas de welcome/instantané depuis ${url}`);
    await wait(50);
  }
  const start = { ...session.state.predictor.pos! };
  // Deux tours d'un petit carré (≈ 6 s de déplacement continu).
  for (let lap = 0; lap < 2; lap++) {
    for (const d of [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }]) {
      dir = d;
      await wait(700);
    }
  }
  dir = { x: 0, y: 0 };
  await wait(1500);
  const s = session.state;
  const predicted = s.predictor.pos!;
  const server = s.selfEntity!.pos;
  const gap = Math.hypot(predicted.x - server.x, predicted.y - server.y);
  console.log(`Départ (${start.x.toFixed(2)}, ${start.y.toFixed(2)}) → arrivée prédite (${predicted.x.toFixed(2)}, ${predicted.y.toFixed(2)})`);
  console.log(`Écart prédit/serveur à l'arrêt : ${gap.toFixed(4)} tuile`);
  console.log(`Plus grande correction visuelle pendant le trajet : ${maxOffset.toFixed(4)} tuile`);
  console.log(`Intentions en attente : ${s.predictor.pending.length} · latence : ${s.latency.smoothedRtt?.toFixed(0)} ms`);
  if (gap > 0.01 || s.predictor.pending.length > 0 || maxOffset > 0.01) {
    console.error("ÉCHEC : écart final, intentions jamais acquittées ou corrections pendant le trajet.");
    process.exit(1);
  }

  // Contrat 2.4 : quêtes du jour données d'office, coffre annoncé.
  console.log(`Quêtes du jour : ${s.me!.quests.map((q) => `${q.monsterType} ${q.kills}/${q.target}`).join(", ")} · coffre : ${s.storage.length}/${s.storageSize}`);
  if (s.me!.quests.length < 1 || s.storageSize <= 0) {
    console.error("ÉCHEC : quêtes du jour absentes ou coffre inconnu.");
    process.exit(1);
  }

  // Départ en ville (zone sûre, sans monstres) : on passe la porte vers Járnviðr pour chasser.
  if (s.zone!.monsterTypes.length === 0) {
    // Contrat 2.6 : prendre les quêtes chez la messagère lance l'automatisation ; se déplacer la coupe.
    const giver = [...s.latest.values()].find((e) => e.kind === "npc" && e.npcRole === "quests");
    if (giver) {
      session.moveTo({ x: giver.pos.x + 1, y: giver.pos.y });
      const t3 = performance.now();
      while (!s.npcInReach("quests") && performance.now() - t3 < 15000) await wait(200);
      session.takeQuests();
      const t4 = performance.now();
      while (!s.me!.questAuto && performance.now() - t4 < 3000) await wait(100);
      console.log(`Quêtes prises : ${s.me!.questsTaken} · automatisation : ${s.me!.questAuto}`);
      if (!s.me!.questsTaken || !s.me!.questAuto) {
        console.error("ÉCHEC : la prise des quêtes chez la messagère ne lance pas l'automatisation.");
        process.exit(1);
      }
    }
    const from = s.zone!.id;
    const gate = [...s.latest.values()].find((e) => e.kind === "gate" && e.gateTo === "jarnvidr");
    if (!gate) {
      console.error("ÉCHEC : départ dans une zone sans monstres et sans porte vers Járnviðr.");
      process.exit(1);
    }
    session.moveTo(gate.pos);
    const t2 = performance.now();
    while (s.zone!.id === from && performance.now() - t2 < 20000) await wait(200);
    console.log(`Porte : ${from} → ${s.zone!.id} · automatisation des quêtes : ${s.me!.questAuto ? "active" : "coupée"}`);
    if (giver && s.me!.questAuto) {
      console.error("ÉCHEC : un déplacement manuel aurait dû couper l'automatisation des quêtes.");
      process.exit(1);
    }
    if (s.zone!.id === from) {
      console.error("ÉCHEC : la porte de la ville ne mène nulle part.");
      process.exit(1);
    }
    while (!s.canMove()) await wait(50);
  }

  // Contrat 2.7 : répartition des 48 points de départ (attribut principal du build à 15 = 32 points,
  // VIT 9 = 16 points). Attribut principal : DEX à l'arc, INT pour les lanceurs de sorts, FOR sinon.
  const points = s.me!.unspentPoints;
  const build = s.me!.build;
  const main = build === "hunter" ? "dex" : build === "runecaster" || build === "volva" ? "int" : "str";
  session.raiseAttribute(main, 14);
  session.raiseAttribute("vit", 8);
  const tPoints = performance.now();
  while (s.me!.unspentPoints !== 0 && performance.now() - tPoints < 5000) await wait(100);
  console.log(`Attributs (${build}) : ${points} points → ${main} ${s.me!.attributes[main]}, VIT ${s.me!.attributes.vit}, ATK ${s.me!.derived.atk} + ${s.me!.derived.weaponAtk}, PV ${s.me!.derived.maxHp}`);
  if (s.me!.unspentPoints !== 0 || s.me!.attributes[main] !== 15) {
    console.error("ÉCHEC : les points d'attributs n'ont pas été dépensés.");
    process.exit(1);
  }

  // Combat automatique : on l'active et on attend de l'XP (ou un niveau) pendant 20 s au plus.
  const before = { level: s.me!.level, xp: s.me!.xp };
  if (!s.auto.enabled) session.toggleAuto(performance.now());
  const t1 = performance.now();
  while (performance.now() - t1 < 20000) {
    const me = s.me!;
    if (me.level > before.level || me.xp > before.xp) break;
    await wait(200);
  }
  const me = s.me!;
  console.log(`Auto-combat : ${s.auto.enabled ? "actif" : "inactif"} · niveau ${before.level} → ${me.level}, XP ${before.xp} → ${me.xp}`);
  console.log(`Inventaire : ${s.inventory.length} objets · notifications : ${s.notices.map((n) => n.text).join(" | ") || "aucune"}`);
  clearInterval(loop);
  if (me.level === before.level && me.xp === before.xp) {
    console.error("ÉCHEC : aucune XP gagnée par le combat automatique.");
    process.exit(1);
  }

  // Contrat 2.2 : progression de chasse comptée, boutique et potions refusées proprement
  // (personnage neuf : ni monnaie ni potion).
  const hunted = Object.values(me.hunts).reduce((n, h) => n + h.kills + h.cycles, 0);
  console.log(`Paliers de chasse : ${JSON.stringify(me.hunts)} · boutique : ${s.shop.map((o) => `${o.name} ${o.price} ◉`).join(", ")}`);
  if (hunted === 0 || s.shop.length === 0) {
    console.error("ÉCHEC : aucune victoire comptée dans les paliers de chasse, ou boutique vide.");
    process.exit(1);
  }
  const rejections: string[] = [];
  ws.on("message", (raw) => {
    const msg = parseServerMessage(String(raw));
    if (msg?.t === "rejected") rejections.push(`${msg.action}:${msg.reason}`);
  });
  if (me.currency < s.shop[0]!.price) sender.send({ t: "buy", item: s.shop[0]!.item, quantity: 1 });
  sender.send({ t: "use_item", item: "objet-inexistant" });
  await wait(500);
  console.log(`Refus reçus : ${rejections.join(", ") || "aucun"}`);
  if (!rejections.includes("use_item:invalid_item") || (me.currency < s.shop[0]!.price && !rejections.includes("buy:not_enough_currency"))) {
    console.error("ÉCHEC : refus attendus de la boutique ou des potions absents.");
    process.exit(1);
  }
  ws.close();
  console.log("OK");
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
