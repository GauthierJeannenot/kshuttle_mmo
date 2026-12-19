/**
 * Inventaire et équipement, sans rendu : tri, comparaison avec l'objet porté, résumés, règles d'affichage
 * de l'itémisation (contrat 2.9 : dix emplacements, raffinage, affixes, âmes, recyclage).
 */
import {
  DUAL_WIELD,
  JOB_WEAPONS,
  REFINE,
  TWO_HANDED,
  type Job,
  type EquipSlot,
  type ItemInstance,
  type Recipe,
  type SkillInfo,
  type SelfState,
  type StatKey,
} from "../../../shared/protocol";
import { ELEMENT_NAMES } from "./monster-traits";
import { formatStat, JOB_LABELS, LOCATION_LABELS, RARITY_LABELS, RARITY_RANK, SLOT_ORDER, STAT_ORDER, WEAPON_TYPE_LABELS } from "./labels";

const KIND_ORDER: Record<ItemInstance["kind"], number> = { equipment: 0, consumable: 1, material: 2, soul: 3 };

/** Équipement d'abord, puis consommables, matériaux et âmes ; rareté décroissante ; nom. */
export function sortInventory(items: readonly ItemInstance[]): ItemInstance[] {
  return [...items].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] ||
      a.name.localeCompare(b.name, "fr"),
  );
}

export function isEquippable(item: ItemInstance): item is ItemInstance & { equip: NonNullable<ItemInstance["equip"]> } {
  return item.kind === "equipment" && !!item.equip && item.equip.locations.length > 0;
}

/** La classe peut-elle porter l'objet (liste de classes, type d'arme) ? Le niveau est vérifié à part. */
export function jobCanWear(item: ItemInstance, job: Job): boolean {
  const e = item.equip;
  if (!e) return false;
  if (!e.jobs.includes(job)) return false;
  return !e.weapon || JOB_WEAPONS[job].includes(e.weapon.type);
}

/** Peut-on porter cette arme en main gauche maintenant (2.23, `DUAL_WIELD`, arme à une main en main droite) ? */
export function canOffhand(item: ItemInstance, me: Pick<SelfState, "job" | "level" | "equipment">): boolean {
  const t = item.equip?.weapon?.type;
  const right = me.equipment.weapon?.equip?.weapon?.type;
  if (!t || !right || TWO_HANDED.includes(right)) return false;
  if (!DUAL_WIELD.jobs.includes(me.job) || !DUAL_WIELD.weapons.includes(t)) return false;
  return jobCanWear(item, me.job) && (item.equip?.minLevel ?? 0) <= me.level;
}

/**
 * Emplacements que l'objet prendrait (comme le serveur) : un accessoire va dans le premier emplacement
 * d'accessoire libre, sinon le premier.
 */
export function targetSlots(item: ItemInstance, equipment: SelfState["equipment"]): EquipSlot[] {
  return (item.equip?.locations ?? []).map((l): EquipSlot => {
    if (l !== "accessory") return l;
    if (!equipment.accessory_1) return "accessory_1";
    if (!equipment.accessory_2) return "accessory_2";
    return "accessory_1";
  });
}

/** Objet(s) que l'équipement de `item` remplacerait (un couvre-chef couvrant peut en remplacer plusieurs). */
export function displacedBy(item: ItemInstance, equipment: SelfState["equipment"]): ItemInstance[] {
  const slots = targetSlots(item, equipment);
  const t = item.equip?.weapon?.type;
  if (t && TWO_HANDED.includes(t)) slots.push("shield");
  const out: ItemInstance[] = [];
  for (const s of slots) {
    const prev = equipment[s];
    if (prev && prev.uid !== item.uid && !out.some((o) => o.uid === prev.uid)) out.push(prev);
  }
  return out;
}

function addInto(into: Partial<Record<StatKey, number>>, from: Partial<Record<StatKey, number>> | undefined, sign = 1): void {
  for (const [k, v] of Object.entries(from ?? {}) as Array<[StatKey, number]>) into[k] = (into[k] ?? 0) + sign * v;
}

/** Écart de statistiques si l'on équipait `item` à la place de ce qu'il déplace (positif = mieux). */
export function statDelta(item: ItemInstance, displaced: readonly ItemInstance[]): Partial<Record<StatKey, number>> {
  const sum: Partial<Record<StatKey, number>> = {};
  addInto(sum, item.equip?.total);
  for (const d of displaced) addInto(sum, d.equip?.total, -1);
  const out: Partial<Record<StatKey, number>> = {};
  for (const stat of STAT_ORDER) if (sum[stat]) out[stat] = sum[stat];
  return out;
}

/** « ATK +12, DEF +2 % » */
export function formatStats(stats: Partial<Record<StatKey, number>> | undefined): string {
  if (!stats) return "";
  return STAT_ORDER.filter((s) => stats[s] !== undefined && stats[s] !== 0)
    .map((s) => formatStat(s, stats[s]!))
    .join(", ");
}

/** Nom affiché : « +7 Lame de frêne [1] » (raffinage et emplacements d'âme, comme Ragnarok). */
export function displayName(item: ItemInstance): string {
  const e = item.equip;
  if (!e) return item.name;
  const refine = e.refine > 0 ? `+${e.refine} ` : "";
  const slots = e.souls.length > 0 ? ` [${e.souls.length}]` : "";
  return `${refine}${item.name}${slots}`;
}

/** Description complète d'un objet, ligne par ligne (infobulle). */
export function itemLines(item: ItemInstance): string[] {
  const lines = [`${displayName(item)} — ${RARITY_LABELS[item.rarity]}`];
  const e = item.equip;
  if (e) {
    const where = e.locations.map((l) => LOCATION_LABELS[l]).join(" + ");
    lines.push(e.weapon ? `${WEAPON_TYPE_LABELS[e.weapon.type]} de niveau ${e.weapon.level} · ATK ${e.weapon.atk}` : where);
    if (e.def) lines.push(`DEF ${e.def}`);
    if (e.weapon?.element) lines.push(`Élément : ${ELEMENT_NAMES[e.weapon.element]}`);
    if (e.weapon?.stars) lines.push(`Éclats d'étoile : ${e.weapon.stars}`);
    if (e.weapon?.crafter) lines.push(`Forgé par ${e.weapon.crafter}`);
    lines.push(`Total : ${formatStats(e.total) || "—"}`);
    for (const a of e.affixes) lines.push(`Affixe ${RARITY_LABELS[a.rarity].toLowerCase()} : ${formatStat(a.stat, a.value)}`);
    if (e.souls.length > 0) lines.push(`Âmes : ${e.souls.map((s) => s?.name ?? "emplacement libre").join(", ")}`);
    lines.push(`Niveau ${e.minLevel} · ${jobsText(e.jobs)}`);
  }
  if (item.soul) lines.push(`S'enchâsse : ${LOCATION_LABELS[item.soul.location]}`);
  if (item.description && !item.soul) lines.push(item.description);
  else if (item.soul) lines.push(item.soul.description);
  lines.push(`Recyclage : ${Math.floor(item.value / 2)} ◉`);
  return lines;
}

/** Emplacements dans l'ordre d'affichage, avec l'objet porté s'il y en a un. */
export function equipmentSlots(equipment: SelfState["equipment"]): { slot: EquipSlot; item: ItemInstance | undefined }[] {
  return SLOT_ORDER.map((slot) => ({ slot, item: equipment[slot] }));
}

/** Objets de l'inventaire qui peuvent aller dans `slot`. */
export function candidatesFor(items: readonly ItemInstance[], slot: EquipSlot): ItemInstance[] {
  const loc = slot === "accessory_1" || slot === "accessory_2" ? "accessory" : slot;
  return sortInventory(items.filter((i) => isEquippable(i) && i.equip.locations.includes(loc)));
}

// ---------------------------------------------------------------------------
// Raffinage, âmes
// ---------------------------------------------------------------------------

/** Raffinage suivant : chance (%), palier sûr, matériau et monnaie ; `null` si déjà au maximum. */
export function nextRefine(item: ItemInstance): { chance: number; safe: boolean; material: string; currency: number; target: number } | null {
  const e = item.equip;
  if (!e || e.refine >= REFINE.maxLevel) return null;
  const table = e.weapon ? REFINE.weapon[e.weapon.level] : REFINE.armor;
  const chance = table.rates[e.refine] ?? 0;
  return { chance, safe: chance >= 100, material: table.material, currency: table.currency, target: e.refine + 1 };
}

const HEAD = ["head_top", "head_mid", "head_low"];

/** L'âme peut-elle aller dans cet objet (même famille d'emplacement, un emplacement libre) ? */
export function soulFits(soul: ItemInstance, item: ItemInstance): boolean {
  const loc = soul.soul?.location;
  const e = item.equip;
  if (!loc || !e || !e.souls.includes(null)) return false;
  if (HEAD.includes(loc)) return e.locations.some((l) => HEAD.includes(l));
  return e.locations.includes(loc);
}

/** Âmes de l'inventaire qui peuvent aller dans cet objet. */
export function fittingSouls(items: readonly ItemInstance[], item: ItemInstance): ItemInstance[] {
  return items.filter((s) => s.kind === "soul" && soulFits(s, item));
}

/** Un objet ne passe qu'une fois à la forge d'affixes : possible tant qu'il n'en a aucun. */
export function canForgeAffixes(item: ItemInstance): boolean {
  return !!item.equip && item.equip.affixes.length === 0;
}

// ---------------------------------------------------------------------------
// Fabrication
// ---------------------------------------------------------------------------

/** Quantité possédée d'un objet (toutes piles de l'inventaire). */
export function countOwned(items: readonly ItemInstance[], def: string): number {
  return items.reduce((n, i) => n + (i.def === def ? i.quantity : 0), 0);
}

/** Composants manquants d'une recette (vide = tout est là). */
export function missingMaterials(recipe: Recipe, items: readonly ItemInstance[]): Array<{ name: string; missing: number }> {
  return recipe.materials
    .map((m) => ({ name: m.name, missing: m.quantity - countOwned(items, m.item) }))
    .filter((m) => m.missing > 0);
}

/** Recettes à afficher pour un build : celles de ses objets, version ordinaire avant la version à emplacements. */
/** Classes qui portent un objet, en texte court (« toutes les classes » si aucune n'est exclue). */
export function jobsText(jobs: readonly Job[]): string {
  if (jobs.length >= Object.keys(JOB_WEAPONS).length) return "toutes les classes";
  return jobs.map((j) => JOB_LABELS[j]).join(", ");
}

export function recipesForJob(recipes: readonly Recipe[], job: Job | null, skills: readonly SkillInfo[] = []): Recipe[] {
  // Potions (2.19) : recette d'une compétence, montrée à la classe qui l'a dans son arbre.
  const fits = (r: Recipe, j: Job): boolean => (r.requires ? skills.find((s) => s.id === r.requires!.skill)?.tree === j : jobCanWear(r.item, j));
  return recipes
    .filter((r) => !job || fits(r, job))
    .sort((a, b) => a.minLevel - b.minLevel || a.item.name.localeCompare(b.item.name, "fr") || Number(a.slotted) - Number(b.slotted));
}

/** Chance affichée d'une fabrication : de base, −25 avec un élément, −15 par éclat, bornée à 1–100 (sans le dé). */
export function craftChance(recipe: Recipe, stars: number, element: boolean): number {
  return Math.min(100, Math.max(1, recipe.baseChance - 15 * stars - (element ? 25 : 0)));
}

/**
 * Différence entre deux inventaires, pour signaler les nouveautés : quantité gagnée par `uid`.
 * Sert à marquer les objets « nouveaux » dans le panneau.
 */
export function gainedItems(before: readonly ItemInstance[], after: readonly ItemInstance[]): Map<string, number> {
  const prev = new Map(before.map((i) => [i.uid, i.quantity]));
  const out = new Map<string, number>();
  for (const i of after) {
    const gain = i.quantity - (prev.get(i.uid) ?? 0);
    if (gain > 0) out.set(i.uid, gain);
  }
  return out;
}
