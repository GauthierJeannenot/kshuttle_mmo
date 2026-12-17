/** Choix de la classe de départ : six cartes cliquables (nom, style, arme, résumé, évolutions). */
import type { BaseClass } from "../../../shared/protocol";
import { BASE_CLASS_ORDER, CLASS_EVOLUTIONS, CLASS_STYLES, JOB_HINTS, JOB_LABELS, STARTER_WEAPON_LABELS } from "../game/labels";
import { el } from "./dom";

export interface ClassPicker {
  /** Grille des six cartes, à insérer dans un formulaire. */
  element: HTMLElement;
  /** Classe choisie. */
  value(): BaseClass;
}

/** Carte d'une classe de départ. */
function classCard(job: BaseClass): HTMLButtonElement {
  const [a, b] = CLASS_EVOLUTIONS[job];
  const card = el(
    "button",
    { type: "button", className: "class-card" },
    el("strong", {}, JOB_LABELS[job]),
    el("span", { className: "class-style" }, CLASS_STYLES[job]),
    el("span", { className: "class-weapon" }, `Arme : ${STARTER_WEAPON_LABELS[job]}`),
    el("span", { className: "class-hint" }, JOB_HINTS[job]),
    el("span", { className: "class-evo" }, `Évolue en ${JOB_LABELS[a]} ou ${JOB_LABELS[b]}`),
  );
  card.dataset.job = job;
  card.setAttribute("role", "radio");
  return card;
}

/** Crée la grille ; une seule carte choisie à la fois (`initial`, Gardien par défaut). */
export function createClassPicker(initial: BaseClass = BASE_CLASS_ORDER[0]!): ClassPicker {
  let job = initial;
  const cards = BASE_CLASS_ORDER.map(classCard);
  const select = (chosen: BaseClass) => {
    job = chosen;
    for (const c of cards) {
      const on = c.dataset.job === chosen;
      c.classList.toggle("on", on);
      c.setAttribute("aria-checked", String(on));
    }
  };
  for (const c of cards) c.addEventListener("click", () => select(c.dataset.job as BaseClass));
  select(job);
  const element = el("div", { className: "class-grid" }, ...cards);
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", "Classe de départ");
  return { element, value: () => job };
}
