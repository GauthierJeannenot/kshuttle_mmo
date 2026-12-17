/**
 * Noms de compte et mots de passe : règles, hachage argon2id, vérification.
 *
 * Règles choisies par Gauthier (17/12/2026) :
 * - nom de compte : 3 à 20 caractères parmi a-z, 0-9, « - » et « _ », sans distinction de casse
 *   (stocké en minuscules) ;
 * - mot de passe : au moins 8 caractères, au plus 128, sans règle de composition.
 *
 * Aucun mot de passe en clair ne sort de ce module : ni journal, ni base, ni message d'erreur.
 */

import argon2 from "argon2";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/**
 * Coût d'argon2id : profil recommandé par l'OWASP (19 Mio, 2 passes, 1 fil), soit quelques dizaines
 * de millisecondes par vérification ; assez lent pour décourager une attaque hors ligne, assez léger
 * pour un petit VPS.
 */
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/** Nom de compte normalisé (minuscules, sans espaces autour), ou null s'il ne respecte pas les règles. */
export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().toLowerCase();
  return /^[a-z0-9_-]+$/.test(name) && name.length >= USERNAME_MIN && name.length <= USERNAME_MAX ? name : null;
}

/** Problème du mot de passe proposé, ou null s'il est acceptable. Compte les caractères, pas les octets. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string") return "mot de passe attendu";
  const length = [...password].length;
  if (length < PASSWORD_MIN) return `le mot de passe doit faire au moins ${PASSWORD_MIN} caractères`;
  if (length > PASSWORD_MAX) return `le mot de passe doit faire au plus ${PASSWORD_MAX} caractères`;
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, HASH_OPTIONS);
}

/** Vérifie un mot de passe contre son empreinte ; une empreinte illisible vaut un refus. */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/**
 * Vérification factice pour un nom de compte inconnu : même durée qu'une vraie, pour ne pas révéler
 * par le temps de réponse quels noms existent.
 */
export async function verifyDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword("compte-inexistant-factice");
  await verifyPassword(await dummyHash, password);
}
