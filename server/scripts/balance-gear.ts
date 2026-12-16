/** Équipement commun de départ du bot d'équilibrage, par palier (zones 2 et 3). */
import { BUILD_ROLE, type Build, type ItemDefId, type Role } from "../../shared/protocol.ts";

export const TIER2_GEAR: Record<Role, ItemDefId[]> = {
  guardian: ["ironwood_spear", "moss_hood", "rime_tunic", "fang_gauntlets", "rime_boots", "wolfjaw_ring"],
  striker: ["ironwood_spear", "moss_hood", "rime_tunic", "fang_gauntlets", "rime_boots", "wolfjaw_ring"],
  support: ["seidr_wand", "moss_hood", "rime_tunic", "fang_gauntlets", "rime_boots", "wolfjaw_ring"],
};
export const TIER3_GEAR: Record<Role, ItemDefId[]> = {
  guardian: ["rime_axe", "barrow_helm", "frostweave_mail", "bog_gloves", "moor_boots", "will_o_charm"],
  striker: ["rime_axe", "barrow_helm", "frostweave_mail", "bog_gloves", "moor_boots", "will_o_charm"],
  support: ["cairn_staff", "barrow_helm", "frostweave_mail", "bog_gloves", "moor_boots", "will_o_charm"],
};


/** Équipement d'un palier pour un build (celui de son rôle). */
export function gearFor(tier: Record<Role, ItemDefId[]>, build: Build): ItemDefId[] {
  return tier[BUILD_ROLE[build]];
}
