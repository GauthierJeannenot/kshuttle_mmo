/** Écran de connexion : choix du nom. */
import { LIMITS } from "../../../shared/protocol";
import { cleanText, validateName } from "../game/text";
import { el } from "./dom";

export interface LoginResult {
  name: string;
  /** Vrai si le joueur veut un nouveau personnage (on oublie le jeton mémorisé). */
  fresh: boolean;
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
      resolve({ name: cleanText(input.value), fresh: isFresh });
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit(false);
    });
    fresh.addEventListener("click", () => submit(true));
  });
}
