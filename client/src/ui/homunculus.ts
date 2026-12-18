/**
 * Homoncule de l'Alchimiste (contrat 2.21) : choix de l'espèce, état (PV, niveau, faim, intimité), stats,
 * points de compétence à répartir à la main et évolution. Les compétences sont lancées seules par l'homoncule.
 */
import { HOMUN_SPECIES, HOMUNCULUS, type HomunSkillInfo, type HomunSpecies, type HomunState, type ItemInstance, type SelfState } from "../../../shared/protocol";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface HomunActions {
  create(species: HomunSpecies): void;
  learn(skill: string): void;
  evolve(): void;
}

/** Rôle de chaque espèce, affiché au choix. */
export const HOMUN_ROLES: Record<HomunSpecies, string> = {
  eir: "Soin : soigne son maître, le rend plus rapide.",
  mokkur: "Rempart : encaisse, protège son maître.",
  hrafn: "Attaque rapide : esquive et coups répétés.",
  glod: "Magie : sorts de feu, renforts au hasard.",
};

/** Compétence de classe qui donne l'homoncule (Appel de l'homoncule). */
export const HOMUN_CALL_SKILL = "mokkurkalfi_call";

/** Aliment de l'espèce dans le sac. */
function foodCount(inventory: readonly ItemInstance[], species: HomunSpecies): number {
  const def = HOMUNCULUS.food[species];
  return inventory.filter((i) => i.def === def).reduce((n, i) => n + i.quantity, 0);
}

/** Une compétence d'homoncule peut-elle recevoir un point ? Sinon, la raison. */
export function homunLearnBlock(h: HomunState, s: HomunSkillInfo): string | null {
  const level = h.skills[s.id] ?? 0;
  if (s.species !== h.species) return "Autre espèce";
  if (level >= s.maxLevel) return "Maximum";
  if (s.ultimate && (!h.evolved || h.intimacy < HOMUNCULUS.evolveIntimacy)) return `Forme évoluée et intimité ${HOMUNCULUS.evolveIntimacy}`;
  if (s.requires && (h.skills[s.requires.skill] ?? 0) < s.requires.level) return "Prérequis";
  if (h.skillPoints <= 0) return "Aucun point";
  return null;
}

/** L'homoncule peut-il évoluer ? Sinon, la raison. */
export function homunEvolveBlock(h: HomunState, inventory: readonly ItemInstance[]): string | null {
  if (h.evolved) return "Déjà évolué";
  if (h.dead) return "Mort";
  if (h.intimacy < HOMUNCULUS.evolveIntimacy) return `Intimité ${h.intimacy} / ${HOMUNCULUS.evolveIntimacy}`;
  if (!inventory.some((i) => i.def === HOMUNCULUS.evolveItem)) return "Il faut une Pierre d'éveil (forge)";
  return null;
}

export class HomunWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();
  /** Choix d'une autre espèce demandé (remplace l'homoncule). */
  private choosing = false;

  constructor(
    parent: HTMLElement,
    private readonly actions: HomunActions,
  ) {
    this.win = new FloatingWindow(parent, "Homoncule", "win-homun");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  update(me: SelfState | null, skills: readonly HomunSkillInfo[], inventory: readonly ItemInstance[]): void {
    if (!this.win.visible || !me) return;
    const h = me.homun ?? null;
    const unlocked = me.job === "alchemist" && (me.skills.evolution?.levels[HOMUN_CALL_SKILL] ?? me.skills.base.levels[HOMUN_CALL_SKILL] ?? 0) > 0;
    if (!this.memo.changed(JSON.stringify([h, unlocked, me.inCombat, this.choosing, foodCount(inventory, h?.species ?? "eir"), inventory.some((i) => i.def === HOMUNCULUS.evolveItem)]))) return;

    if (!unlocked && !h) {
      this.win.body.replaceChildren(el("p", { className: "hint" }, "Réservé à l'Alchimiste : apprenez Appel de l'homoncule pour en créer un."));
      return;
    }
    if (!h || this.choosing) {
      this.win.body.replaceChildren(this.speciesPicker(h, me.inCombat, unlocked));
      return;
    }
    this.win.setTitle(`Homoncule · ${h.name}`);
    this.win.body.replaceChildren(this.status(h, inventory, me.job === "alchemist"), this.skillList(h, skills), this.footer(h, inventory, me.inCombat));
  }

  private speciesPicker(h: HomunState | null, inCombat: boolean, unlocked: boolean): HTMLElement {
    const cards = HOMUN_SPECIES.map((sp) => {
      const b = el(
        "button",
        { type: "button", className: "homun-species", disabled: inCombat || !unlocked || h?.species === sp },
        el("strong", {}, HOMUNCULUS.names[sp][0]),
        el("small", {}, ` → ${HOMUNCULUS.names[sp][1]}`),
        el("div", { className: "hint" }, HOMUN_ROLES[sp]),
      );
      b.addEventListener("click", () => {
        this.choosing = false;
        this.actions.create(sp);
      });
      return b;
    });
    const back = el("button", { type: "button", className: "small" }, "Annuler");
    back.addEventListener("click", () => {
      this.choosing = false;
      this.memo.reset();
    });
    return el(
      "div",
      {},
      el("p", { className: "hint" }, h ? `Changer d'espèce remplace ${h.name} : le nouveau repart du niveau 1.` : "Choisissez son espèce (en changer plus tard = repartir du niveau 1)."),
      inCombat ? el("p", { className: "hint warn" }, "Impossible en combat.") : "",
      el("div", { className: "homun-species-list" }, ...cards),
      h ? back : "",
    );
  }

  private status(h: HomunState, inventory: readonly ItemInstance[], alchemist: boolean): HTMLElement {
    const bar = (cls: string, value: number, max: number, text: string, title: string) => {
      const fill = el("div", { className: `bar-fill ${cls}` });
      fill.style.width = `${max > 0 ? Math.min(100, (value / max) * 100) : 100}%`;
      return el("div", { className: "bar", title }, fill, el("span", { className: "bar-text" }, text));
    };
    const food = foodCount(inventory, h.species);
    const s = h.stats;
    const state = !alchemist ? "Absent (classe Alchimiste seulement)" : h.dead ? "Mort : Résurrection de l'homoncule le ramène" : h.summoned ? "Appelé" : "Renvoyé (Appel de l'homoncule pour l'appeler)";
    return el(
      "div",
      { className: "homun-status" },
      el("p", {}, el("strong", {}, `${h.name} · niv. ${h.level}`), el("small", { className: h.dead ? "missing" : "" }, ` — ${state}`)),
      bar("hp", h.dead ? 0 : h.hp, h.maxHp, `${h.dead ? 0 : h.hp} / ${h.maxHp} PV`, "Points de vie"),
      bar("xp", h.xp, h.xpToNext, h.xpToNext > 0 ? `${h.xp} / ${h.xpToNext} XP` : "Niveau maximal", `Expérience : ${HOMUNCULUS.xpSharePct} % de l'XP de base de son maître`),
      bar("hunger", h.hunger, HOMUNCULUS.hungerMax, `Faim ${h.hunger} / ${HOMUNCULUS.hungerMax}`, `Il mange seul sous ${HOMUNCULUS.feedBelow} ; affamé, il perd de l'intimité`),
      bar("intimacy", h.intimacy, HOMUNCULUS.intimacyMax, `Intimité ${h.intimacy} / ${HOMUNCULUS.intimacyMax}`, `Repas : +${HOMUNCULUS.intimacyPerFeed} · mort : −${HOMUNCULUS.intimacyPerDeath} · évolution à ${HOMUNCULUS.evolveIntimacy}`),
      el("p", { className: food > 0 ? "hint" : "hint warn" }, food > 0 ? `Aliment dans le sac : ${food}` : "Plus d'aliment dans le sac : achetez-en à la boutique."),
      el(
        "div",
        { className: "homun-stats" },
        ...[
          ["FOR", s.str], ["AGI", s.agi], ["VIT", s.vit], ["INT", s.int], ["DEX", s.dex], ["CHA", s.luk],
          ["ATK", s.atk], ["MATK", s.matk], ["DEF", s.def], ["MDEF", s.mdef], ["Précision", s.hit], ["Esquive", s.flee],
        ].map(([k, v]) => el("span", {}, `${k} `, el("strong", {}, String(v)))),
        el("span", {}, "Attaque ", el("strong", {}, `${(s.attackDelayMs / 1000).toFixed(2)} s`)),
      ),
    );
  }

  private skillList(h: HomunState, skills: readonly HomunSkillInfo[]): HTMLElement {
    const rows = skills
      .filter((s) => s.species === h.species)
      .map((s) => {
        const level = h.skills[s.id] ?? 0;
        const block = homunLearnBlock(h, s);
        const plus = el("button", { type: "button", className: "small", disabled: block !== null, title: block ?? "Dépenser un point" }, "+");
        plus.addEventListener("click", () => this.actions.learn(s.id));
        const text = s.levels[Math.max(0, level - 1)] ?? "";
        const next = level < s.maxLevel ? s.levels[level] : undefined;
        return el(
          "div",
          { className: "homun-skill", title: [level > 0 ? `Actuel : ${text}` : "", next ? `Suivant : ${next}` : ""].filter(Boolean).join("\n") },
          el("span", { className: "item-name" }, s.name, s.ultimate ? el("small", { className: "inv-kind" }, " ultime") : ""),
          el("small", {}, ` ${level} / ${s.maxLevel} `),
          plus,
        );
      });
    return el(
      "div",
      { className: "homun-skills" },
      el("h3", {}, `Compétences · ${h.skillPoints} point${h.skillPoints > 1 ? "s" : ""}`),
      el("p", { className: "hint" }, `Un point tous les ${HOMUNCULUS.skillPointEvery} niveaux. Il lance ses compétences seul.`),
      ...rows,
    );
  }

  private footer(h: HomunState, inventory: readonly ItemInstance[], inCombat: boolean): HTMLElement {
    const block = homunEvolveBlock(h, inventory);
    const evolve = el("button", { type: "button", disabled: block !== null, title: block ?? "Consomme la Pierre d'éveil" }, h.evolved ? "Évolué" : `Évoluer en ${HOMUNCULUS.names[h.species][1]}`);
    evolve.addEventListener("click", () => this.actions.evolve());
    const change = el("button", { type: "button", className: "small", disabled: inCombat }, "Changer d'espèce…");
    change.addEventListener("click", () => {
      this.choosing = true;
      this.memo.reset();
    });
    return el("div", { className: "homun-footer" }, evolve, block && !h.evolved ? el("small", { className: "missing" }, ` ${block}`) : "", el("div", {}, change));
  }
}
