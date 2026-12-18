/** Bandeau d'état : connexion, latence, messages importants (erreurs, reconnexion). */
import type { ConnectionStatus } from "../net/connection";
import { el } from "./dom";

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  idle: "Hors ligne",
  connecting: "Connexion…",
  open: "Connecté",
  reconnecting: "Reconnexion…",
  stopped: "Déconnecté",
};

export class Hud {
  private readonly status: HTMLSpanElement;
  private readonly ping: HTMLSpanElement;
  private readonly banner: HTMLDivElement;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: HTMLElement) {
    this.status = el("span", { className: "hud-status" });
    this.ping = el("span", { className: "hud-ping" }, "— ms");
    this.banner = el("div", { className: "banner" });
    this.banner.hidden = true;
    root.append(
      el("div", { className: "hud" }, this.status, this.ping),
      this.banner,
      el(
        "div",
        { className: "help" },
        "ZQSD : se déplacer · 1-6 : compétences · clic : cibler (PNJ : lui parler) · X : auto-combat (clic droit : réglages) · V : s'asseoir · M : carte · C : personnage · I : inventaire · B : boutique · O : homoncule · N : échoppe (clic sur une enseigne : l'ouvrir) · J : chasse · K : quêtes · Entrée : chat · clic droit sur un joueur : inviter dans le groupe",
      ),
    );
    this.setStatus("idle");
  }

  setStatus(status: ConnectionStatus, detail?: string): void {
    this.status.textContent = detail ? `${STATUS_TEXT[status]} (${detail})` : STATUS_TEXT[status];
    this.status.dataset.status = status;
  }

  setLatency(rtt: number | null): void {
    this.ping.textContent = rtt === null ? "— ms" : `${Math.round(rtt)} ms`;
    this.ping.dataset.level = rtt === null ? "" : rtt < 80 ? "good" : rtt < 200 ? "ok" : "bad";
  }

  /** Affiche un message ; `durationMs` absent = reste affiché. Un bouton optionnel peut être fourni. */
  showBanner(text: string, kind: "info" | "warn" | "error", durationMs?: number, action?: { label: string; run: () => void }): void {
    this.banner.replaceChildren(text);
    if (action) {
      const b = el("button", { type: "button" }, action.label);
      b.addEventListener("click", action.run);
      this.banner.append(" ", b);
    }
    this.banner.className = `banner banner-${kind}`;
    this.banner.hidden = false;
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = durationMs ? setTimeout(() => this.hideBanner(), durationMs) : null;
  }

  hideBanner(): void {
    this.banner.hidden = true;
  }
}
