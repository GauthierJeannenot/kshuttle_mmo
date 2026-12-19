/**
 * Équipement du bot d'équilibrage, par palier et par classe (contrat 2.9 : tout l'équipement se fabrique ;
 * le bot porte ce qu'un joueur aurait forgé avec les composants de la zone précédente). Contrat 2.11 :
 * une liste par famille d'armes, reprise par les classes qui la portent.
 */
import type { ItemDefId, Job } from "../../shared/protocol.ts";

export type GearTier = Record<Job, ItemDefId[]>;

type Family = "shield_melee" | "mace" | "two_handed" | "bow" | "caster" | "dagger" | "katar" | "axe" | "knuckle";

/** Famille d'équipement du bot pour chaque classe. */
const FAMILY: Record<Job, Family> = {
  guardian: "shield_melee",
  bulwark: "shield_melee",
  // Valkyrie aux gantelets du Moine (2.23).
  valkyrie: "knuckle",
  thunder: "two_handed",
  archer: "bow",
  hunter: "bow",
  skald: "bow",
  mage: "caster",
  runecaster: "caster",
  vitki: "caster",
  // Acolyte qui chasse seul : « acolyte de combat » de Ragnarok, masse et bouclier (son arme de départ).
  support: "mace",
  volva: "caster",
  thief: "dagger",
  vargr: "dagger",
  shadowblade: "katar",
  merchant: "axe",
  smith: "axe",
  alchemist: "axe",
};

function tier(lists: Record<Family, ItemDefId[]>): GearTier {
  return Object.fromEntries(Object.entries(FAMILY).map(([job, f]) => [job, lists[f]])) as GearTier;
}

/** Járnviðr (niveau 1) : objets du palier 1. */
export const TIER1_GEAR: GearTier = tier({
  shield_melee: ["jarnvidr_glaive", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  mace: ["oak_cudgel", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  two_handed: ["boarding_axe", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  bow: ["ash_bow", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  caster: ["seidr_wand", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  dagger: ["birch_knife", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  // Paliers 1 et 2 : aucun katar n'existe à ces niveaux, la famille garde la dague (seule la Lame d'ombre, évolution, la porte).
  katar: ["birch_knife", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  axe: ["hand_axe", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  knuckle: ["wolf_claws", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
});

/** Hrímheiðr (niveau 10) : paliers 1 et 2. */
export const TIER2_GEAR: GearTier = tier({
  shield_melee: ["ironwood_spear", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  mace: ["oak_cudgel", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  two_handed: ["boarding_axe", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  bow: ["ash_bow", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "fang_gauntlets", "wolfjaw_ring"],
  caster: ["seidr_wand", "linden_shield", "moss_hood", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "ash_rune_charm", "fang_gauntlets"],
  dagger: ["bog_cutter", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  katar: ["bog_cutter", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  axe: ["hand_axe", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  knuckle: ["iron_knuckles", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
});

/** Niðafjöll (niveau 20) : palier 3. */
export const TIER3_GEAR: GearTier = tier({
  shield_melee: ["rime_pike", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  mace: ["cairn_flail", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  two_handed: ["rime_axe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  bow: ["moor_greatbow", "archer_band", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "bog_gloves", "raven_brooch"],
  caster: ["cairn_staff", "barrow_targe", "volva_diadem", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "will_o_charm", "frigg_rosary"],
  dagger: ["rime_dirk", "barrow_targe", "barrow_helm", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "raven_brooch"],
  // Katar à deux mains : pas de bouclier (avant le 18/12/2026, cette famille portait par erreur une dague et un bouclier).
  katar: ["barrow_katar", "fang_katar", "barrow_helm", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "raven_brooch"],
  axe: ["cairn_hatchet", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  knuckle: ["iron_knuckles", "troll_fists", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
});

/** Équipement d'un palier pour une classe. */
export function gearFor(tier: GearTier, job: Job): ItemDefId[] {
  return tier[job];
}
