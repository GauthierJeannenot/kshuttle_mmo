/**
 * Validation des textes envoyés au serveur (nom, chat) selon les limites publiées (`LIMITS`),
 * et seau à jetons local pour ne pas dépasser le débit du chat.
 */
import { LIMITS } from "../../../shared/protocol";

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;

/** Retire les caractères de contrôle puis les espaces aux bords. */
export function cleanText(raw: string): string {
  return raw.replace(CONTROL_CHARS, "").trim();
}

/**
 * Longueur comptée en unités UTF-16 (`String.length`) : c'est la mesure la plus stricte,
 * donc toujours acceptée si le serveur compte en points de code (voir NOTES-PROTOCOLE.md).
 */
export function validateName(raw: string): string | null {
  const name = cleanText(raw);
  if (name.length < LIMITS.nameMin) return `Le nom doit faire au moins ${LIMITS.nameMin} caractères.`;
  if (name.length > LIMITS.nameMax) return `Le nom doit faire au plus ${LIMITS.nameMax} caractères.`;
  return null;
}

/** Message de chat nettoyé, ou null s'il est vide ou trop long. */
export function cleanChat(raw: string): string | null {
  const text = cleanText(raw);
  if (!text || text.length > LIMITS.chatMax) return null;
  return text;
}

/** Seau à jetons : `rate` jetons par seconde, `burst` au plus. */
export class TokenBucket {
  private tokens: number;
  private last: number | null = null;

  constructor(
    private readonly rate: number,
    private readonly burst: number,
  ) {
    this.tokens = burst;
  }

  /** Consomme un jeton si possible. `now` en millisecondes. */
  take(now: number): boolean {
    if (this.last !== null) this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  /** Millisecondes avant le prochain jeton disponible. */
  waitMs(now: number): number {
    const tokens = this.last === null ? this.tokens : Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    return tokens >= 1 ? 0 : Math.ceil(((1 - tokens) / this.rate) * 1000);
  }
}
