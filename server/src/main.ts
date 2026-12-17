/**
 * Point d'entrée du serveur.
 *
 * Variables d'environnement (lues aussi depuis `server/.env` s'il existe) :
 * - DATABASE_URL (obligatoire) : chaîne de connexion PostgreSQL.
 * - PORT (optionnel) : port WebSocket, 8080 par défaut.
 * - GOOGLE_CLIENT_ID : identifiant client OAuth Google (public, pas un secret). Sans lui, personne ne
 *   peut se connecter, sauf en mode invité.
 * - ALLOW_GUESTS=1 (tests et développement local uniquement) : jouer sans compte, un jeton inconnu crée
 *   un personnage anonyme. Ne jamais la définir en production.
 * - QUEST_KILLS_OVERRIDE (tests uniquement) : nombre de victoires de toute quête journalière, à la
 *   place du calibrage. Sert au test de bout en bout ; ne jamais la définir en jeu réel.
 */

import { existsSync } from "node:fs";
import { config } from "./config.ts";
import { consoleLogger, GameServer } from "./gateway.ts";
import { PgCharacterStore } from "./persistence.ts";
import { setQuestKillsOverride } from "./quests.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  consoleLogger.error(
    "DATABASE_URL manquante. Lancer PostgreSQL (npm run db:up) puis copier .env.example en .env.",
  );
  process.exit(1);
}

const port = process.env.PORT ? Number(process.env.PORT) : config.network.defaultPort;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  consoleLogger.error(`PORT invalide : ${process.env.PORT}`);
  process.exit(1);
}

if (process.env.QUEST_KILLS_OVERRIDE) {
  const kills = Number(process.env.QUEST_KILLS_OVERRIDE);
  if (!Number.isInteger(kills) || kills < 1) {
    consoleLogger.error(`QUEST_KILLS_OVERRIDE invalide : ${process.env.QUEST_KILLS_OVERRIDE}`);
    process.exit(1);
  }
  setQuestKillsOverride(kills);
  consoleLogger.warn(`QUEST_KILLS_OVERRIDE=${kills} : quêtes journalières raccourcies (mode test, pas pour le jeu réel)`);
}

let store: PgCharacterStore;
try {
  store = await PgCharacterStore.connect(databaseUrl);
} catch (err) {
  consoleLogger.error("connexion à PostgreSQL impossible (la base est-elle lancée ? npm run db:up)", err);
  process.exit(1);
}

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
const allowGuests = process.env.ALLOW_GUESTS === "1";
if (allowGuests) consoleLogger.warn("ALLOW_GUESTS=1 : jeu sans compte autorisé (mode test, pas pour le jeu réel)");
if (!googleClientId) consoleLogger.warn("GOOGLE_CLIENT_ID absente : connexion Google désactivée");

const server = new GameServer({ port, store, accounts: { store, googleClientId }, allowGuests });
await server.start();

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  consoleLogger.info(`${signal} reçu, arrêt en cours...`);
  await server.stop();
  await store.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
