/**
 * Tests de bout en bout dans un vrai navigateur (Chromium sans affichage) contre le vrai serveur.
 *
 * Lancement : `npm run e2e` dans `client/`, avec PostgreSQL lancé (`npm run db:up` dans `server/`).
 * Playwright démarre lui-même le serveur de jeu (port 8091) et Vite (port 5174) ;
 * DATABASE_URL : base du serveur (par défaut, celle de server/docker-compose.yml).
 *
 * Les quêtes ne sont pas accélérées : chaque parcours joue ses quêtes du jour en temps réel
 * (~10 min chacune, plus les trajets). Ces tests tournent chaque nuit (workflow « Nuit »), pas sur les PR.
 * Chaque parcours écrit ses observables dans `e2e-report/` (voir e2e/observables.ts, e2e/report.ts).
 */
import { defineConfig, devices } from "@playwright/test";

// Ports surchargeables pour lancer deux séries de parcours côte à côte.
const GAME_PORT = Number(process.env.E2E_GAME_PORT ?? 8091);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://mmo:mmo@localhost:5432/mmo";
/** Adresse du serveur de jeu, passée au client par `?server=`. */
export const E2E_GAME_URL = `ws://localhost:${GAME_PORT}`;

export default defineConfig({
  testDir: "e2e",
  // Un monde partagé, un seul serveur : les parcours y jouent ensemble, chacun son personnage.
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Toutes les quêtes du jour en temps réel : jusqu'à ~40 min par parcours.
  timeout: 60 * 60_000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1280, height: 800 },
    // Pas de trace : sur des parcours de 30 min et plus, elle pèserait des centaines de Mo.
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    {
      command: "npx tsx src/main.ts",
      cwd: "../server",
      // ALLOW_GUESTS : les tests jouent sans compte Google (écran invité, réservé aux serveurs de test).
      env: { DATABASE_URL, PORT: String(GAME_PORT), ALLOW_GUESTS: "1" },
      // Le serveur n'a pas d'adresse HTTP : on attend qu'il écoute sur son port.
      port: GAME_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      env: { BROWSER: "none" },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
