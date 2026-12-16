/**
 * Équipement du bot d'équilibrage, par palier et par build (contrat 2.9 : tout l'équipement se fabrique ;
 * le bot porte ce qu'un joueur aurait forgé avec les composants de la zone précédente).
 */
import type { Build, ItemDefId } from "../../shared/protocol.ts";

export type GearTier = Record<Build, ItemDefId[]>;

/** Járnviðr (niveau 1) : objets du palier 1. */
export const TIER1_GEAR: GearTier = {
  bulwark: ["jarnvidr_glaive", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  valkyrie: ["jarnvidr_glaive", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  thunder: ["boarding_axe", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  hunter: ["ash_bow", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  runecaster: ["seidr_wand", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
  volva: ["seidr_wand", "linden_shield", "moss_hood", "linen_tunic", "wool_hood", "bark_sandals", "ash_rune_charm"],
};

/** Hrímheiðr (niveau 10) : paliers 1 et 2. */
export const TIER2_GEAR: GearTier = {
  bulwark: ["ironwood_spear", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  valkyrie: ["ironwood_spear", "linden_shield", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  thunder: ["boarding_axe", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "wolfjaw_ring", "fang_gauntlets"],
  hunter: ["ash_bow", "moss_hood", "rime_glasses", "rime_tunic", "rime_scarf", "rime_boots", "fang_gauntlets", "wolfjaw_ring"],
  runecaster: ["seidr_wand", "linden_shield", "moss_hood", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "ash_rune_charm", "fang_gauntlets"],
  volva: ["seidr_wand", "linden_shield", "moss_hood", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "ash_rune_charm", "fang_gauntlets"],
};

/** Niðafjöll (niveau 20) : palier 3. */
export const TIER3_GEAR: GearTier = {
  bulwark: ["rime_pike", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  valkyrie: ["rime_pike", "barrow_targe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  thunder: ["rime_axe", "barrow_helm", "rime_glasses", "frostweave_mail", "hrimheidr_cloak", "moor_boots", "wolfjaw_ring", "hrimheidr_necklace"],
  hunter: ["moor_greatbow", "archer_band", "rime_glasses", "moor_jerkin", "hrimheidr_cloak", "moor_boots", "bog_gloves", "raven_brooch"],
  runecaster: ["cairn_staff", "linden_shield", "volva_diadem", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "will_o_charm", "frigg_rosary"],
  volva: ["cairn_staff", "barrow_targe", "volva_diadem", "rime_glasses", "seidr_robe", "rime_scarf", "rime_boots", "will_o_charm", "frigg_rosary"],
};

/** Équipement d'un palier pour un build. */
export function gearFor(tier: GearTier, build: Build): ItemDefId[] {
  return tier[build];
}
