/**
 * Écran de connexion au compte (contrat 2.14) : bouton « Se connecter avec Google », création du
 * personnage du compte (un seul par compte), puis « Jouer ». Renvoie le nom et le jeton de jeu à
 * envoyer dans `hello`.
 */
import type { BaseClass } from "../../../shared/protocol";
import { LIMITS } from "../../../shared/protocol";
import { BASE_CLASS_ORDER, JOB_HINTS, JOB_LABELS } from "../game/labels";
import { cleanText, validateName } from "../game/text";
import { ApiError, type AccountApi, type AccountConfig, type CharacterSummary } from "../net/accounts";
import { el } from "./dom";

export interface AccountLogin {
  name: string;
  /** Jeton de jeu, à envoyer dans `hello.token`. */
  token: string;
}

/** API minimale de Google Identity Services utilisée ici. */
interface GoogleId {
  initialize(opts: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: "popup"; auto_select?: boolean }): void;
  renderButton(parent: HTMLElement, opts: Record<string, string | number>): void;
  disableAutoSelect(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

const GIS_SRC = "https://accounts.google.com/gsi/client";
let gisLoading: Promise<GoogleId> | null = null;

/** Charge la bibliothèque Google Identity Services, une seule fois. */
function loadGoogle(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  gisLoading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google indisponible")));
    script.onerror = () => {
      gisLoading = null;
      reject(new Error("Google injoignable"));
    };
    document.head.appendChild(script);
  });
  return gisLoading;
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "invalid_credential":
        return "Google n'a pas pu confirmer ton identité, réessaie.";
      case "google_disabled":
        return "La connexion Google n'est pas encore configurée sur ce serveur.";
      case "account_full":
        return "Ce compte a déjà son personnage.";
      case "bad_name":
        return "Nom invalide.";
      case "rate_limited":
        return "Trop de tentatives, patiente un peu.";
      case "unauthorized":
        return "Session expirée, reconnecte-toi.";
    }
    return err.message;
  }
  return "Serveur injoignable, réessaie dans un instant.";
}

export function showAccount(
  root: HTMLElement,
  opts: { api: AccountApi; config: AccountConfig | null; serverUrl: string; message?: string },
): Promise<AccountLogin> {
  const { api, config } = opts;
  return new Promise((resolve) => {
    const body = el("div", { className: "login-body" });
    const error = el("p", { className: "login-error" }, opts.message ?? "");
    const card = el(
      "div",
      { className: "login-card" },
      el("h1", {}, "Projet MMO"),
      el("p", { className: "login-sub" }, "Un compte Google garde ta progression"),
      body,
      error,
      el("p", { className: "login-server" }, `Serveur : ${opts.serverUrl}`),
    );
    const screen = el("div", { className: "login-screen" }, card);
    root.appendChild(screen);

    const fail = (err: unknown) => {
      error.textContent = errorText(err);
      if (err instanceof ApiError && err.status === 401) showSignIn();
    };

    const logoutButton = () => {
      const b = el("button", { type: "button", className: "secondary" }, "Se déconnecter");
      b.addEventListener("click", async () => {
        await api.logout();
        window.google?.accounts.id.disableAutoSelect();
        error.textContent = "";
        showSignIn();
      });
      return b;
    };

    // --- Étape 1 : connexion Google -----------------------------------------------------
    function showSignIn(): void {
      if (!config) {
        const retry = el("button", { type: "button" }, "Réessayer");
        retry.addEventListener("click", () => window.location.reload());
        body.replaceChildren(el("p", {}, "Le serveur ne répond pas."), retry);
        return;
      }
      if (!config.googleClientId) {
        body.replaceChildren(el("p", {}, "La connexion Google n'est pas encore configurée sur ce serveur."));
        return;
      }
      const slot = el("div", { className: "google-slot" }, "Chargement de Google…");
      body.replaceChildren(slot);
      const clientId = config.googleClientId;
      loadGoogle()
        .then((google) => {
          google.initialize({
            client_id: clientId,
            ux_mode: "popup",
            callback: (r) => {
              error.textContent = "";
              api.loginGoogle(r.credential).then(showCharacters, fail);
            },
          });
          slot.replaceChildren();
          google.renderButton(slot, { theme: "filled_blue", size: "large", text: "signin_with", shape: "pill", locale: "fr" });
        })
        .catch(() => {
          slot.textContent = "Impossible de charger la connexion Google (bloqueur de contenu ?).";
        });
    }

    // --- Étape 2 : personnage du compte ---------------------------------------------------
    function showCharacters(characters: CharacterSummary[]): void {
      const c = characters[0];
      if (!c) {
        showCreate();
        return;
      }
      const play = el("button", { type: "button" }, "Entrer dans le monde");
      play.addEventListener("click", () => {
        play.disabled = true;
        api.playToken(c.id).then(
          (token) => {
            screen.remove();
            resolve({ name: c.name, token });
          },
          (err) => {
            play.disabled = false;
            fail(err);
          },
        );
      });
      body.replaceChildren(
        el("div", { className: "account-character" }, el("strong", {}, c.name), el("span", {}, `${JOB_LABELS[c.job]} · niveau ${c.level}`)),
        el("div", { className: "login-actions" }, play, logoutButton()),
      );
      play.focus();
    }

    function showCreate(): void {
      const input = el("input", { type: "text", maxLength: LIMITS.nameMax, placeholder: "Nom du personnage", autocomplete: "off" });
      const job = el("select", { title: "Classe de départ" });
      for (const k of BASE_CLASS_ORDER) job.append(el("option", { value: k, title: JOB_HINTS[k] }, JOB_LABELS[k]));
      const hint = el("small", { className: "login-hint" }, JOB_HINTS[BASE_CLASS_ORDER[0]!]);
      job.addEventListener("change", () => (hint.textContent = JOB_HINTS[job.value as BaseClass]));
      const create = el("button", { type: "submit" }, "Créer mon personnage");
      const form = el(
        "form",
        { className: "login-form" },
        el("label", {}, "Nom", input),
        el("label", {}, "Classe de départ", job, hint),
        el("div", { className: "login-actions" }, create, logoutButton()),
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const problem = validateName(input.value);
        if (problem) {
          error.textContent = problem;
          input.focus();
          return;
        }
        create.disabled = true;
        error.textContent = "";
        api.createCharacter(cleanText(input.value), job.value as BaseClass).then(showCharacters, (err) => {
          create.disabled = false;
          fail(err);
        });
      });
      body.replaceChildren(form);
      input.focus();
    }

    if (api.session) {
      api.characters().then(showCharacters, (err) => {
        fail(err);
        if (!(err instanceof ApiError)) {
          const retry = el("button", { type: "button" }, "Réessayer");
          retry.addEventListener("click", () => window.location.reload());
          body.replaceChildren(retry);
        }
      });
    }
    else showSignIn();
  });
}
