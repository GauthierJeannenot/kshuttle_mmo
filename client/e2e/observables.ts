/**
 * Observables d'un parcours de bout en bout : écoute les trames WebSocket que le serveur envoie au
 * navigateur (aucun changement de protocole ni de client) et en tire des mesures de rythme.
 *
 * Chaque parcours écrit `e2e-report/<parcours>.json` ; `e2e/report.ts` en fait un tableau Markdown
 * (résumé de la tâche GitHub Actions).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { EntityId, SelfState, ServerMessage } from "../../shared/protocol";

export const REPORT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "e2e-report");

/** Une quête suivie pendant le parcours. */
export interface QuestObservation {
  id: string;
  monster: string;
  target: number;
  /** Victoires atteintes à la fin du parcours. */
  kills: number;
  /** Ms depuis la prise des quêtes : objectif atteint, puis quête rendue (`null` = pas encore). */
  doneAtMs: number | null;
  claimedAtMs: number | null;
}

/** Rapport d'un parcours, écrit en JSON. */
export interface RunReport {
  run: string;
  /** Métier actif. */
  build: string;
  startedAt: string;
  /** Durée de la prise des quêtes à la fin du parcours. */
  durationMs: number;
  levelStart: number;
  levelEnd: number;
  xpGained: number;
  currencyGained: number;
  kills: number;
  deaths: number;
  potions: number;
  damageTaken: number;
  damageDealt: number;
  /** PV minimum atteints, en % des PV max. */
  minHpPct: number;
  /** Temps passé par zone (ms), ville comprise. */
  zoneMs: Record<string, number>;
  /** Temps passé hors de la ville (trajets dans les zones compris). */
  outsideTownMs: number;
  killsPerMin: number;
  xpPerMin: number;
  quests: QuestObservation[];
}

export class RunObserver {
  private you: EntityId | null = null;
  private self: SelfState | null = null;
  private zone = "";
  private zoneSince = 0;
  private readonly zoneMs: Record<string, number> = {};
  private startMs = 0;
  private started = false;
  private levelStart = 0;
  private currencyStart = 0;
  private xpGained = 0;
  private kills = 0;
  private deaths = 0;
  private potions = 0;
  /** Consommables en inventaire par définition : une baisse = consommables utilisés. */
  private consumables = new Map<string, number>();
  private damageTaken = 0;
  private damageDealt = 0;
  private minHpPct = 100;
  private readonly quests = new Map<string, QuestObservation>();

  constructor(
    page: Page,
    private readonly run: string,
    private readonly townId = "town",
  ) {
    page.on("websocket", (ws) => {
      ws.on("framereceived", ({ payload }) => {
        if (typeof payload !== "string") return;
        try {
          this.onMessage(JSON.parse(payload) as ServerMessage);
        } catch {
          // Trame illisible : ignorée, le test lui-même dira si le jeu est cassé.
        }
      });
    });
  }

  /** À appeler juste après la prise des quêtes : les mesures partent de là. */
  start(): void {
    this.started = true;
    this.startMs = Date.now();
    this.zoneSince = this.startMs;
    this.levelStart = this.self?.level ?? 0;
    this.currencyStart = this.self?.currency ?? 0;
  }

  private now(): number {
    return Date.now() - this.startMs;
  }

  private enterZone(zone: string): void {
    if (this.started && this.zone) this.zoneMs[this.zone] = (this.zoneMs[this.zone] ?? 0) + Date.now() - this.zoneSince;
    this.zone = zone;
    this.zoneSince = Date.now();
  }

  private onSelf(next: SelfState): void {
    const prev = this.self;
    if (this.started && prev) {
      // XP gagnée, niveaux franchis compris.
      this.xpGained += next.level > prev.level ? prev.xpToNext - prev.xp + next.xp : Math.max(0, next.xp - prev.xp);
    }
    this.self = next;
    if (!this.started || !next.questsTaken) return;
    for (const q of next.quests) {
      const o = this.quests.get(q.id) ?? { id: q.id, monster: q.monsterType, target: q.target, kills: 0, doneAtMs: null, claimedAtMs: null };
      if (q.kills > o.kills) this.kills += q.kills - o.kills;
      o.kills = q.kills;
      if (o.doneAtMs === null && q.kills >= q.target) o.doneAtMs = this.now();
      if (o.claimedAtMs === null && q.claimed) o.claimedAtMs = this.now();
      this.quests.set(q.id, o);
    }
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case "welcome":
        this.you = msg.you;
        this.enterZone(msg.zone.id);
        this.onSelf(msg.self);
        break;
      case "zone_change":
        this.enterZone(msg.zone.id);
        break;
      case "self":
        this.onSelf(msg.self);
        break;
      case "snapshot": {
        if (!this.started) break;
        const me = msg.entities.find((e) => e.id === this.you);
        if (me && me.maxHp > 0 && me.hp > 0) this.minHpPct = Math.min(this.minHpPct, (100 * me.hp) / me.maxHp);
        break;
      }
      case "event":
        if (!this.started) break;
        if (msg.kind === "death" && msg.target === this.you) this.deaths++;
        if (msg.kind === "damage" && msg.target === this.you) this.damageTaken += msg.amount;
        if (msg.kind === "damage" && msg.source === this.you) this.damageDealt += msg.amount;
        break;
      case "inventory": {
        // Potions bues : baisse du stock de consommables (les soins de potion arrivent par paliers
        // pendant 60 s depuis le contrat v17, compter les événements `heal` surestimerait).
        const next = new Map<string, number>();
        for (const it of msg.items) if (it.kind === "consumable") next.set(it.def, (next.get(it.def) ?? 0) + it.quantity);
        if (this.started) {
          for (const [def, before] of this.consumables) this.potions += Math.max(0, before - (next.get(def) ?? 0));
        }
        this.consumables = next;
        break;
      }
    }
  }

  report(): RunReport {
    this.enterZone(this.zone);
    const durationMs = this.now();
    const outsideTownMs = Object.entries(this.zoneMs)
      .filter(([z]) => z !== this.townId)
      .reduce((s, [, ms]) => s + ms, 0);
    const minutes = (ms: number) => Math.max(ms, 1) / 60_000;
    return {
      run: this.run,
      build: this.self?.job ?? "",
      startedAt: new Date(this.startMs).toISOString(),
      durationMs,
      levelStart: this.levelStart,
      levelEnd: this.self?.level ?? 0,
      xpGained: this.xpGained,
      currencyGained: (this.self?.currency ?? 0) - this.currencyStart,
      kills: this.kills,
      deaths: this.deaths,
      potions: this.potions,
      damageTaken: this.damageTaken,
      damageDealt: this.damageDealt,
      minHpPct: Math.round(this.minHpPct),
      zoneMs: { ...this.zoneMs },
      outsideTownMs,
      killsPerMin: round1(this.kills / minutes(outsideTownMs)),
      xpPerMin: round1(this.xpGained / minutes(durationMs)),
      quests: [...this.quests.values()],
    };
  }

  /** Écrit le rapport JSON du parcours et le renvoie. */
  write(): RunReport {
    const report = this.report();
    mkdirSync(REPORT_DIR, { recursive: true });
    writeFileSync(join(REPORT_DIR, `${this.run}.json`), JSON.stringify(report, null, 2));
    return report;
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
