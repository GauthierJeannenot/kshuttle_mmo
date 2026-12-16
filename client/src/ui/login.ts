/** Écran de connexion : choix du nom et, pour un nouveau personnage, de sa classe de départ (contrat 2.11). */
import { LIMITS, type BaseClass } from "../../../shared/protocol";
import { BASE_CLASS_ORDER, JOB_HINTS, JOB_LABELS } from "../game/labels";
import { cleanText, validateName } from "../game/text";
import { el } from "./dom";

export interface LoginResult {
  name: string;
  /** Vrai si le joueur veut un nouveau personnage (on oublie le jeton mémorisé). */
  fresh: boolean;
  /** Classe de départ d'un nouveau personnage (ignorée pour un personnage existant). */
  job: BaseClass;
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
    const job = el("select", { title: "Classe de départ d'un nouveau personnage" });
    for (const c of BASE_CLASS_ORDER) job.append(el("option", { value: c, title: JOB_HINTS[c] }, JOB_LABELS[c]));
    const jobHint = el("small", { className: "login-hint" }, JOB_HINTS[BASE_CLASS_ORDER[0]!]);
    job.addEventListener("change", () => (jobHint.textContent = JOB_HINTS[job.value as BaseClass]));
    const jobRow = el("label", {}, opts.hasToken ? "Classe (nouveau personnage)" : "Classe de départ", job, jobHint);
    const error = el("p", { className: "login-error" }, opts.message ?? "");
    const play = el("button", { type: "submit" }, opts.hasToken ? "Reprendre mon personnage" : "Entrer dans le monde");
    const fresh = el("button", { type: "button", className: "secondary" }, "Nouveau personnage");
    fresh.hidden = !opts.hasToken;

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
      resolve({ name: cleanText(input.value), fresh: isFresh, job: job.value as BaseClass });
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit(false);
    });
    fresh.addEventListener("click", () => submit(true));
  });
}
