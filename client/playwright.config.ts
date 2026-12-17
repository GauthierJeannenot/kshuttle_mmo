/**
 * Tests de bout en bout dans un vrai navigateur (Chromium sans affichage) contre le vrai serveur.
 *
 * Lancement : `npm run e2e` dans `client/`, avec PostgreSQL lancé (`npm run db:up` dans `server/`).
 * Playwright démarre lui-même le serveur de jeu (port 8091) et Vite (port 5174) :
 * - DATABASE_URL : base du serveur (par défaut, celle de server/docker-compose.yml) ;
 * - QUEST_KILLS_OVERRIDE=3 : quêtes journalières raccourcies à 3 victoires, sans toucher au calibrage.
 */
import { defineConfig, devices } from "@playwright/test";

const GAME_PORT = 8091;
const WEB_PORT = 5174;
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://mmo:mmo@localhost:5432/mmo";
export const E2E_QUEST_KILLS = 3;
/** Adresse du serveur de jeu, passée au client par `?server=`. */
export const E2E_GAME_URL = `ws://localhost:${GAME_PORT}`;

export default defineConfig({
  testDir: "e2e",
  // Une seule partie à la fois : un monde partagé, un serveur.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 6 * 60_000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  webServer: [
    {
      command: "npx tsx src/main.ts",
      cwd: "../server",
      // ALLOW_GUESTS : les tests jouent sans compte Google (écran invité, réservé aux serveurs de test).
      env: { DATABASE_URL, PORT: String(GAME_PORT), QUEST_KILLS_OVERRIDE: String(E2E_QUEST_KILLS), ALLOW_GUESTS: "1" },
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
