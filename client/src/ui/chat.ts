/**
 * Fenêtre de chat à onglets (zone, global, groupe). Les commandes (`/inviter Nom`…) passent par la saisie. Entrée : ouvrir/envoyer ; Échap : quitter la saisie.
 * Les lignes système s'affichent dans tous les onglets ; un onglet inactif signale les nouveaux messages.
 */
import { LIMITS, type ChatChannel } from "../../../shared/protocol";
import type { ChatResult } from "../game/session";
import type { ChatLine } from "../game/state";
import { el } from "./dom";

const TAB_LABELS: Record<ChatChannel, string> = { zone: "Zone", global: "Global", party: "Groupe" };
const CHANNELS: ChatChannel[] = ["zone", "global", "party"];

export class ChatWindow {
  private readonly log: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly hint: HTMLDivElement;
  private readonly tabs = new Map<ChatChannel, HTMLButtonElement>();
  private channel: ChatChannel = "zone";
  private lastLines: readonly ChatLine[] = [];
  private lastLength = -1;
  private lastRenderedChannel: ChatChannel | null = null;
  /** Nombre de lignes déjà vues par onglet (pour le signal « non lu »). */
  private readonly seen: Record<ChatChannel, number> = { zone: 0, global: 0, party: 0 };

  constructor(
    root: HTMLElement,
    private readonly onSend: (channel: ChatChannel, text: string) => ChatResult,
    private readonly waitMs: () => number,
  ) {
    const tabBar = el("div", { className: "chat-tabs" });
    for (const ch of CHANNELS) {
      const b = el("button", { type: "button", className: "chat-tab" }, TAB_LABELS[ch]);
      b.addEventListener("click", () => this.select(ch));
      this.tabs.set(ch, b);
      tabBar.append(b);
    }
    this.log = el("div", { className: "chat-log" });
    this.input = el("input", { type: "text", maxLength: LIMITS.chatMax });
    this.hint = el("div", { className: "chat-hint" });
    const form = el("form", { className: "chat" }, tabBar, this.log, this.hint, this.input);
    root.appendChild(form);
    this.select("zone");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = this.input.value;
      if (!text.trim()) {
        this.input.blur();
        return;
      }
      const result = this.onSend(this.channel, text);
      if (result === "sent") {
        this.input.value = "";
        this.hint.textContent = "";
        this.input.blur();
      } else if (result === "rate") {
        this.hint.textContent = `Doucement : vous pourrez reparler dans ${Math.max(1, Math.ceil(this.waitMs() / 1000))} s.`;
      } else if (result === "unknown_command") {
        this.hint.textContent = "Commande inconnue ou incomplète (voir le chat).";
      } else if (result === "invalid") {
        this.hint.textContent = `Message vide ou trop long (${LIMITS.chatMax} caractères au plus).`;
      } else {
        this.hint.textContent = "Hors ligne : message non envoyé.";
      }
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.input.blur();
      // Tab bascule d'onglet pendant la saisie.
      if (e.key === "Tab") {
        e.preventDefault();
        this.select(CHANNELS[(CHANNELS.indexOf(this.channel) + 1) % CHANNELS.length]!);
      }
    });
  }

  /** Donne le focus à la saisie (touche Entrée en jeu). */
  focus(): void {
    this.input.focus();
  }

  get typing(): boolean {
    return document.activeElement === this.input;
  }

  private select(ch: ChatChannel): void {
    this.channel = ch;
    this.input.placeholder = `Entrée pour parler (${TAB_LABELS[ch].toLowerCase()})`;
    for (const [c, b] of this.tabs) b.classList.toggle("active", c === ch);
    this.lastLength = -1;
  }

  update(lines: readonly ChatLine[]): void {
    if (lines === this.lastLines && lines.length === this.lastLength && this.lastRenderedChannel === this.channel) return;
    const visible = lines.filter((l) => l.channel === "system" || l.channel === this.channel);
    this.log.replaceChildren(
      ...visible.map((l) =>
        el(
          "div",
          { className: `chat-line chat-${l.channel}` },
          el("b", {}, `${l.from} : `),
          l.text,
        ),
      ),
    );
    this.log.scrollTop = this.log.scrollHeight;
    // Non lus : lignes de l'autre canal arrivées depuis sa dernière consultation.
    for (const ch of CHANNELS) {
      const count = lines.filter((l) => l.channel === ch).length;
      if (ch === this.channel) this.seen[ch] = count;
      this.tabs.get(ch)!.classList.toggle("unread", ch !== this.channel && count > this.seen[ch]);
    }
    this.lastLines = lines;
    this.lastLength = lines.length;
    this.lastRenderedChannel = this.channel;
  }
}
