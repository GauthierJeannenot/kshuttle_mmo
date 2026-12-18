/**
 * Écran de connexion au compte (contrat 2.14) : nom de compte et mot de passe (comptes créés par
 * l'administrateur, pas d'inscription), création du personnage du compte (un seul par compte), puis
 * « Jouer ». Permet aussi de changer son mot de passe. Renvoie le nom et le jeton de jeu à envoyer
 * dans `hello`.
 */
import { LIMITS } from "../../../shared/protocol";
import { JOB_LABELS } from "../game/labels";
import { cleanText, validateName } from "../game/text";
import { ApiError, PASSWORD_MIN, USERNAME_MAX, type AccountApi, type AccountConfig, type CharacterSummary } from "../net/accounts";
import { createClassPicker } from "./class-picker";
import { el } from "./dom";

export interface AccountLogin {
  name: string;
  /** Jeton de jeu, à envoyer dans `hello.token`. */
  token: string;
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "invalid_credentials":
        return "Nom de compte ou mot de passe incorrect.";
      case "account_locked":
        return `Trop d'essais : ${err.message.replace(/^trop d'essais : /, "")}.`;
      case "wrong_password":
        return "Mot de passe actuel incorrect.";
      case "weak_password":
        return `Nouveau mot de passe refusé : ${err.message}.`;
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
      el("p", { className: "login-sub" }, "Connecte-toi avec le compte qu'on t'a fourni"),
      body,
      error,
      el("p", { className: "login-server" }, `Serveur : ${opts.serverUrl}`),
    );
    const screen = el("div", { className: "login-screen" }, card);
    root.appendChild(screen);

    /** Message sous le formulaire : erreur (rouge) ou confirmation (vert). */
    const say = (text: string, ok = false) => {
      error.textContent = text;
      error.classList.toggle("ok", ok);
    };

    const fail = (err: unknown) => {
      say(errorText(err));
      // Session refusée : retour au formulaire de connexion (pas pour un simple mauvais mot de passe).
      if (err instanceof ApiError && err.status === 401 && err.code !== "invalid_credentials") showSignIn();
    };

    const logoutButton = () => {
      const b = el("button", { type: "button", className: "secondary" }, "Se déconnecter");
      b.addEventListener("click", async () => {
        await api.logout();
        say("");
        showSignIn();
      });
      return b;
    };

    // --- Étape 1 : nom de compte et mot de passe ----------------------------------------
    function showSignIn(): void {
      if (!config) {
        const retry = el("button", { type: "button" }, "Réessayer");
        retry.addEventListener("click", () => window.location.reload());
        body.replaceChildren(el("p", {}, "Le serveur ne répond pas."), retry);
        return;
      }
      const username = el("input", {
        type: "text",
        name: "username",
        autocomplete: "username",
        maxLength: USERNAME_MAX,
        placeholder: "Nom de compte",
        value: api.username ?? "",
      });
      const password = el("input", { type: "password", name: "password", autocomplete: "current-password", placeholder: "Mot de passe" });
      const submit = el("button", { type: "submit" }, "Se connecter");
      const form = el(
        "form",
        { className: "login-form" },
        el("label", {}, "Nom de compte", username),
        el("label", {}, "Mot de passe", password),
        el("div", { className: "login-actions" }, submit),
        el("p", { className: "login-hint" }, "Pas de compte ou mot de passe oublié ? Demande à l'administrateur du jeu."),
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!username.value.trim() || !password.value) {
          say("Saisis ton nom de compte et ton mot de passe.");
          return;
        }
        submit.disabled = true;
        say("");
        api.login(username.value.trim(), password.value).then(showCharacters, (err) => {
          submit.disabled = false;
          password.value = "";
          fail(err);
          password.focus();
        });
      });
      body.replaceChildren(form);
      (username.value ? password : username).focus();
    }

    // --- Changement de mot de passe ------------------------------------------------------
    function passwordButton(back: () => void): HTMLButtonElement {
      const b = el("button", { type: "button", className: "secondary" }, "Changer de mot de passe");
      b.addEventListener("click", () => {
        say("");
        showPasswordChange(back);
      });
      return b;
    }

    function showPasswordChange(back: () => void): void {
      const current = el("input", { type: "password", autocomplete: "current-password" });
      const next = el("input", { type: "password", autocomplete: "new-password", minLength: PASSWORD_MIN });
      const confirm = el("input", { type: "password", autocomplete: "new-password" });
      const save = el("button", { type: "submit" }, "Enregistrer");
      const cancel = el("button", { type: "button", className: "secondary" }, "Annuler");
      cancel.addEventListener("click", () => {
        say("");
        back();
      });
      const form = el(
        "form",
        { className: "login-form" },
        // Champ caché : aide les gestionnaires de mots de passe à associer le nouveau mot de passe au compte.
        el("input", { type: "text", autocomplete: "username", value: api.username ?? "", hidden: true, readOnly: true }),
        el("label", {}, "Mot de passe actuel", current),
        el("label", {}, `Nouveau mot de passe (${PASSWORD_MIN} caractères minimum)`, next),
        el("label", {}, "Confirmer le nouveau mot de passe", confirm),
        el("div", { className: "login-actions" }, save, cancel),
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if ([...next.value].length < PASSWORD_MIN) {
          say(`Le nouveau mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`);
          next.focus();
          return;
        }
        if (next.value !== confirm.value) {
          say("Les deux nouveaux mots de passe diffèrent.");
          confirm.focus();
          return;
        }
        save.disabled = true;
        say("");
        api.changePassword(current.value, next.value).then(
          () => {
            back();
            say("Mot de passe changé. Tes autres appareils sont déconnectés.", true);
          },
          (err) => {
            save.disabled = false;
            fail(err);
          },
        );
      });
      body.replaceChildren(form);
      current.focus();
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
        el("div", { className: "login-actions" }, passwordButton(() => showCharacters(characters))),
      );
      play.focus();
    }

    function showCreate(): void {
      const input = el("input", { type: "text", maxLength: LIMITS.nameMax, placeholder: "Nom du personnage", autocomplete: "off" });
      const picker = createClassPicker();
      const create = el("button", { type: "submit" }, "Créer mon personnage");
      const form = el(
        "form",
        { className: "login-form" },
        el("label", {}, "Nom", input),
        el("div", { className: "login-field" }, el("span", {}, "Classe de départ"), picker.element),
        el("div", { className: "login-actions" }, create, logoutButton()),
        el("div", { className: "login-actions" }, passwordButton(showCreate)),
      );
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const problem = validateName(input.value);
        if (problem) {
          say(problem);
          input.focus();
          return;
        }
        create.disabled = true;
        say("");
        api.createCharacter(cleanText(input.value), picker.value()).then(showCharacters, (err) => {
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
