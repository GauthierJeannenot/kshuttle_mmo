/** Fenêtre de chat de zone. Entrée : ouvrir/envoyer ; Échap : quitter la saisie. */
import type { ChatLine } from "../game/state";
import { el } from "./dom";

export const CHAT_MAX_LENGTH = 200;

export class ChatWindow {
  private readonly log: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private rendered = 0;
  private lastLines: readonly ChatLine[] = [];

  constructor(root: HTMLElement, onSend: (text: string) => boolean) {
    this.log = el("div", { className: "chat-log" });
    this.input = el("input", {
      type: "text",
      maxLength: CHAT_MAX_LENGTH,
      placeholder: "Entrée pour parler (zone)",
    });
    const form = el("form", { className: "chat" }, this.log, this.input);
    root.appendChild(form);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = this.input.value;
      if (text.trim() && onSend(text)) this.input.value = "";
      this.input.blur();
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.input.blur();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && document.activeElement !== this.input && !isTyping()) {
        e.preventDefault();
        this.input.focus();
      }
    });
  }

  /** Ajoute les nouvelles lignes (la liste peut avoir été tronquée par le début). */
  update(lines: readonly ChatLine[]): void {
    if (lines !== this.lastLines || lines.length !== this.rendered) {
      this.log.replaceChildren(
        ...lines.map((l) =>
          el(
            "div",
            { className: l.system ? "chat-line system" : "chat-line" },
            el("b", {}, `${l.from} : `),
            l.text,
          ),
        ),
      );
      this.log.scrollTop = this.log.scrollHeight;
      this.rendered = lines.length;
      this.lastLines = lines;
    }
  }
}

function isTyping(): boolean {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA");
}
