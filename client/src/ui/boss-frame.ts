/**
 * Bandeau du boss de zone (contrat 2.13) : barre de PV quand il est en vue, tombe et réapparition quand il est mort.
 * Faille ouverte (2.25) : une ligne de plus, sa zone, sa vague et le temps restant.
 */
import { RIFT, type BossStatus, type EntityState, type MonsterTypeId, type RiftState, type ZoneId } from "../../../shared/protocol";
import { ZONE_SHORT_NAMES } from "../game/labels";
import type { MonsterTypeInfo } from "../game/state";
import { el } from "./dom";
import { Memo } from "./window";

export interface BossLine {
  name: string;
  /** PV en fraction (0 à 1) quand le boss est en vue. */
  hp: number | null;
  text: string;
  /** Détail au survol (tombe : vainqueurs, heure). */
  title: string;
}

/** Heure locale « HH:MM » d'un temps serveur. */
function clock(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Lignes du bandeau, une par boss de la zone. Fonction pure (testée). */
export function bossLines(
  bosses: readonly BossStatus[],
  entities: readonly EntityState[],
  types: ReadonlyMap<MonsterTypeId, MonsterTypeInfo>,
  serverNow: number,
): BossLine[] {
  return bosses.map((b) => {
    const name = types.get(b.monsterType)?.name ?? b.monsterType;
    if (b.alive) {
      const e = entities.find((x) => x.kind === "monster" && x.monsterType === b.monsterType && x.hp > 0);
      if (!e) return { name, hp: null, text: `${name} rôde dans la zone`, title: "" };
      const hp = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;
      return { name, hp, text: `${name} · ${Math.ceil(hp * 100)} %`, title: `${e.hp} / ${e.maxHp} PV` };
    }
    if (!b.tomb) return { name, hp: null, text: `${name} : absent`, title: "" };
    const min = Math.max(0, Math.ceil((b.tomb.diedAt + b.respawnMinMs - serverNow) / 60_000));
    const max = Math.max(0, Math.ceil((b.tomb.diedAt + b.respawnMaxMs - serverNow) / 60_000));
    const when = max <= 0 ? "réapparition imminente" : `réapparition dans ${min} à ${max} min`;
    return {
      name,
      hp: null,
      text: `Tombe de ${name} · ${when}`,
      title: `Vaincu à ${clock(b.tomb.diedAt)}\nGroupe vainqueur : ${b.tomb.party.join(", ")}\nMVP : ${b.tomb.mvp}`,
    };
  });
}

/** Ligne de la faille ouverte (2.25), ou rien. Fonction pure (testée). */
export function riftLines(rift: RiftState | null, zone: ZoneId | undefined, serverNow: number): BossLine[] {
  if (!rift) return [];
  const where = ZONE_SHORT_NAMES[rift.zone] ?? rift.zone;
  const left = Math.max(0, Math.ceil((rift.until - serverNow) / 60_000));
  const here = rift.zone === zone;
  return [
    {
      name: "Faille",
      hp: null,
      text: here ? `Faille · vague ${rift.wave}/${RIFT.waves} · ${left} min` : `Faille ouverte à ${where} · ${left} min`,
      title: `Fermez-la avant la fin du temps : chaque participant reçoit ${RIFT.rewardComponents} composants de forge de la zone et l'XP de ${RIFT.rewardKillsXp} monstres.`,
    },
  ];
}

export class BossFrame {
  private readonly root: HTMLDivElement;
  private readonly memo = new Memo();

  constructor(parent: HTMLElement) {
    this.root = el("div", { className: "boss-frame" });
    parent.appendChild(this.root);
  }

  update(lines: readonly BossLine[]): void {
    if (!this.memo.changed(JSON.stringify(lines))) return;
    this.root.hidden = lines.length === 0;
    this.root.replaceChildren(
      ...lines.map((l) => {
        const row = el("div", { className: `boss-line${l.hp === null ? " away" : ""}`, title: l.title }, el("span", { className: "boss-name" }, l.text));
        if (l.hp !== null) {
          const fill = el("div", { className: "boss-fill" });
          fill.style.width = `${l.hp * 100}%`;
          row.append(el("div", { className: "boss-bar" }, fill));
        }
        return row;
      }),
    );
  }
}
