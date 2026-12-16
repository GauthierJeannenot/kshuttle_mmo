/** Écran de connexion : choix du nom et, pour un nouveau personnage, de sa classe de départ (contrat 2.11). */
import { LIMITS, type BaseClass } from "../../../shared/protocol";
import { BASE_CLASS_ORDER, CLASS_EVOLUTIONS, CLASS_STYLES, JOB_HINTS, JOB_LABELS, STARTER_WEAPON_LABELS } from "../game/labels";
import { cleanText, validateName } from "../game/text";
import { el } from "./dom";

export interface LoginResult {
  name: string;
  /** Vrai si le joueur veut un nouveau personnage (on oublie le jeton mémorisé). */
  fresh: boolean;
  /** Classe de départ d'un nouveau personnage (ignorée pour un personnage existant). */
  job: BaseClass;
}

/** Carte d'une classe de départ : nom, style, arme de départ, résumé, évolutions. */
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

export function showLogin(
  root: HTMLElement,
  opts: { serverUrl: string; savedName?: string; hasToken: boolean; message?: string },
): Promise<LoginResult> {
  return new Promise((resolve) => {
    const input = el("input", {
      type: "text",
      maxLength: LIMITS.nameMax,
      value: opts.savedName ?? "",
      placeholder: "Nom du personnage",
      autocomplete: "off",
    });

    // Classe de départ : six cartes, une seule choisie (Gardien par défaut).
    let job: BaseClass = BASE_CLASS_ORDER[0]!;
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
    const classGrid = el("div", { className: "class-grid" }, ...cards);
    classGrid.setAttribute("role", "radiogroup");
    classGrid.setAttribute("aria-label", "Classe de départ");
    const jobRow = el("div", { className: "login-field" }, el("span", {}, "Classe de départ"), classGrid,
      el("small", { className: "login-hint" }, "Les autres classes restent jouables ensuite, depuis le panneau personnage."));

    const error = el("p", { className: "login-error" }, opts.message ?? "");
    const play = el("button", { type: "submit" }, opts.hasToken ? "Reprendre mon personnage" : "Entrer dans le monde");
    const fresh = el("button", { type: "button", className: "secondary" }, "Nouveau personnage");
    fresh.hidden = !opts.hasToken;
    // Personnage mémorisé : la classe ne compte que pour un nouveau personnage, on ne l'affiche qu'à sa demande.
    jobRow.hidden = opts.hasToken;

    const form = el(
      "form",
      { className: "login-card" },
      el("h1", {}, "Projet MMO"),
      el("p", { className: "login-sub" }, "Boucle de base · visuels provisoires"),
      el("label", {}, "Nom", input),
      jobRow,
      error,
      el("div", { className: "login-actions" }, play, fresh),
      el("p", { className: "login-server" }, `Serveur : ${opts.serverUrl}`),
    );
    const screen = el("div", { className: "login-screen" }, form);
    root.appendChild(screen);
    input.focus();
    input.select();

    const submit = (isFresh: boolean) => {
      const problem = validateName(input.value);
      if (problem) {
        error.textContent = problem;
        input.focus();
        return;
      }
      screen.remove();
      resolve({ name: cleanText(input.value), fresh: isFresh, job });
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit(false);
    });
    fresh.addEventListener("click", () => {
      // Premier clic : montrer le choix de classe ; second clic : créer le personnage.
      if (jobRow.hidden) {
        jobRow.hidden = false;
        fresh.textContent = "Créer ce personnage";
        return;
      }
      submit(true);
    });
  });
}
