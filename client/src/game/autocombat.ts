/**
 * Combat automatique côté client : le serveur l'exécute, le client n'en règle que la configuration.
 *
 * - Fonctions pures d'édition de la configuration (ordre des compétences, sélection des monstres).
 * - `AutoCombatModel` : état affiché, avec modifications « optimistes » en attente de confirmation
 *   par le serveur (message `self`), pour que l'interface réagisse au clic sans attendre l'aller-retour.
 */
import { AUTO_SKILL_SLOTS, CURABLE_AILMENTS, type AutoCombatConfig, type HuntArea, type MonsterTypeId, type SelfState, type SkillId } from "../../../shared/protocol";
import { PENDING_CONFIG_TIMEOUT_MS } from "../config";

/** Le serveur propose 50 % pour s'asseoir (contrat 2.7). */
export const DEFAULT_AUTO_CONFIG: AutoCombatConfig = { skillOrder: [], supportOrder: [], targets: "all", potionBelowPct: null, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [...CURABLE_AILMENTS], bosses: "avoid" };

export function cloneConfig(c: AutoCombatConfig): AutoCombatConfig {
  return {
    skillOrder: [...c.skillOrder],
    supportOrder: [...(c.supportOrder ?? [])],
    targets: c.targets === "all" ? "all" : [...c.targets],
    potionBelowPct: c.potionBelowPct,
    restBelowPct: c.restBelowPct,
    hunt: { ...c.hunt },
    cureAilments: [...(c.cureAilments ?? CURABLE_AILMENTS)],
    bosses: c.bosses ?? "avoid",
  };
}

function sameHunt(a: HuntArea, b: HuntArea): boolean {
  return a.mode === b.mode && (a.mode !== "radius" || b.mode !== "radius" || a.tiles === b.tiles);
}

function sameList(a: readonly SkillId[], b: readonly SkillId[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

export function sameConfig(a: AutoCombatConfig, b: AutoCombatConfig): boolean {
  if (a.potionBelowPct !== b.potionBelowPct || a.restBelowPct !== b.restBelowPct) return false;
  if ((a.bosses ?? "avoid") !== (b.bosses ?? "avoid")) return false;
  if (!sameHunt(a.hunt ?? { mode: "zone" }, b.hunt ?? { mode: "zone" })) return false;
  if (!sameList(a.skillOrder, b.skillOrder) || !sameList(a.supportOrder ?? [], b.supportOrder ?? [])) return false;
  const ca = new Set(a.cureAilments ?? []);
  const cb = b.cureAilments ?? [];
  if (ca.size !== cb.length || !cb.every((x) => ca.has(x))) return false;
  if (a.targets === "all" || b.targets === "all") return a.targets === b.targets;
  // L'ordre des types sélectionnés n'a pas de sens : on compare des ensembles.
  if (a.targets.length !== b.targets.length) return false;
  const set = new Set(a.targets);
  return b.targets.every((t) => set.has(t));
}

// --- Ordre des compétences -------------------------------------------------

/** Déplace la compétence d'indice `from` vers l'indice `to` (glisser-déposer). */
export function reorderSkill(order: readonly SkillId[], from: number, to: number): SkillId[] {
  const out = [...order];
  if (from < 0 || from >= out.length) return out;
  const clamped = Math.max(0, Math.min(out.length - 1, to));
  const [moved] = out.splice(from, 1);
  out.splice(clamped, 0, moved!);
  return out;
}

/** Monte (`delta` = -1) ou descend (+1) une compétence d'un cran (flèches). */
export function moveSkill(order: readonly SkillId[], skill: SkillId, delta: -1 | 1): SkillId[] {
  const i = order.indexOf(skill);
  if (i < 0) return [...order];
  return reorderSkill(order, i, i + delta);
}

/**
 * Pose ou retire une compétence de la barre (ou de la liste de soutien), en fin de liste. Au plus `slots`
 * compétences (`AUTO_SKILL_SLOTS` pour la barre) : une de plus est ignorée.
 */
export function toggleSkillInOrder(order: readonly SkillId[], skill: SkillId, slots: number = AUTO_SKILL_SLOTS): SkillId[] {
  if (order.includes(skill)) return order.filter((s) => s !== skill);
  return order.length >= slots ? [...order] : [...order, skill];
}

/**
 * Liste affichée dans l'onglet « ordre des compétences » : la rotation d'abord, dans son ordre,
 * puis les compétences disponibles qui n'y sont pas.
 */
export function skillOrderView(order: readonly SkillId[], available: readonly SkillId[]): { id: SkillId; enabled: boolean }[] {
  const known = new Set(available);
  const inOrder = order.filter((s) => known.has(s));
  const rest = available.filter((s) => !order.includes(s));
  return [...inOrder.map((id) => ({ id, enabled: true })), ...rest.map((id) => ({ id, enabled: false }))];
}

// --- Sélection des monstres --------------------------------------------------

export function isTargetSelected(targets: AutoCombatConfig["targets"], type: MonsterTypeId): boolean {
  return targets === "all" || targets.includes(type);
}

/**
 * Bascule un type de monstre.
 * Depuis « tous », un clic sur un type ne garde que celui-là (c'est le geste fréquent : « je ne chasse que ça »).
 * Une sélection vidée revient à « tous » (le contrat n'a pas de « aucun » ; pour ne rien chasser,
 * on coupe l'auto-combat).
 */
export function toggleTargetType(targets: AutoCombatConfig["targets"], type: MonsterTypeId): AutoCombatConfig["targets"] {
  if (targets === "all") return [type];
  const next = targets.includes(type) ? targets.filter((t) => t !== type) : [...targets, type];
  return next.length === 0 ? "all" : next;
}

/** Valeur du seuil de potion bornée à 0–100, ou null. */
export function clampPotionPct(v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(100, Math.round(v)));
}

// --- État affiché --------------------------------------------------------------

interface Pending<T> {
  value: T;
  at: number;
}

export class AutoCombatModel {
  /** Dernier état confirmé par le serveur. */
  serverEnabled = false;
  serverConfig: AutoCombatConfig = cloneConfig(DEFAULT_AUTO_CONFIG);
  private pendingEnabled: Pending<boolean> | null = null;
  private pendingConfig: Pending<AutoCombatConfig> | null = null;

  /** État affiché : la demande en attente si elle existe, sinon l'état serveur. */
  get enabled(): boolean {
    return this.pendingEnabled ? this.pendingEnabled.value : this.serverEnabled;
  }

  get config(): AutoCombatConfig {
    return this.pendingConfig ? this.pendingConfig.value : this.serverConfig;
  }

  get hasPending(): boolean {
    return this.pendingEnabled !== null || this.pendingConfig !== null;
  }

  /** Nouvel état serveur : une demande en attente confirmée disparaît. */
  onServer(auto: Pick<SelfState["autoCombat"], "enabled" | "config">): void {
    this.serverEnabled = auto.enabled;
    this.serverConfig = cloneConfig(auto.config);
    if (this.pendingEnabled && this.pendingEnabled.value === auto.enabled) this.pendingEnabled = null;
    if (this.pendingConfig && sameConfig(this.pendingConfig.value, auto.config)) this.pendingConfig = null;
  }

  requestEnabled(enabled: boolean, now: number): void {
    this.pendingEnabled = { value: enabled, at: now };
  }

  requestConfig(config: AutoCombatConfig, now: number): void {
    this.pendingConfig = { value: cloneConfig(config), at: now };
  }

  /** Refus du serveur : on revient à son état. */
  onRejected(action: "auto_toggle" | "auto_config"): void {
    if (action === "auto_toggle") this.pendingEnabled = null;
    else this.pendingConfig = null;
  }

  /** Abandonne les demandes restées sans réponse trop longtemps (message perdu, reconnexion). */
  expire(now: number): void {
    if (this.pendingEnabled && now - this.pendingEnabled.at > PENDING_CONFIG_TIMEOUT_MS) this.pendingEnabled = null;
    if (this.pendingConfig && now - this.pendingConfig.at > PENDING_CONFIG_TIMEOUT_MS) this.pendingConfig = null;
  }

  clearPending(): void {
    this.pendingEnabled = null;
    this.pendingConfig = null;
  }
}
