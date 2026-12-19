/**
 * Définitions d'objets : composants de forge, équipement, âmes, consommables (contrat 2.9).
 *
 * Itémisation de Ragnarok pre-renewal : chaque équipement reprend les chiffres d'un objet modèle de Ragnarok
 * (indiqué en commentaire pour la relecture ; référence rAthena gardée hors du dépôt), avec nos noms.
 * Objets fixes : la variance vient du raffinage, des affixes de forge et des emplacements d'âme.
 *
 * Sources : les monstres lâchent des composants, des âmes (0,01 %) et, très rarement, une version à
 * emplacements d'un équipement de leur zone. Tout l'équipement ordinaire se fabrique (`recipes.ts`).
 * Valeur de référence (`value`) : prix de Ragnarok ÷ 20 (1 ◉ ≈ 20 zénys) ; le recyclage en rend la moitié.
 */

import { HOMUNCULUS, JOB_WEAPONS, JOBS, type Element, type HomunSpecies, type EquipLocation, type ItemDefId, type ItemInstance, type Job, type Rarity, type StatKey, type StatusAilment, type WeaponType } from "../../../shared/protocol.ts";

interface BaseDef {
  id: ItemDefId;
  name: string;
  /** Valeur de référence, par unité. */
  value: number;
}

/** Composant de forge (butin des monstres, paliers de chasse, boss). */
export interface MaterialDef extends BaseDef {
  kind: "material";
  rarity: Rarity;
}

/**
 * Effet d'une âme, repris de la carte Ragnarok du monstre modèle. Les effets qui dépendent de la race ou de
 * l'élément des monstres (contrat 2.8), des effets d'état (2.12) ou des compétences (2.11) sont décrits ici
 * et appliqués par la simulation quand ces systèmes existent.
 */
export interface SoulEffect {
  bonus?: Partial<Record<StatKey, number>>;
  /** % de dégâts en plus contre une race de monstre. */
  damageVsRace?: Record<string, number>;
  /** % de dégâts en plus contre un élément de monstre. */
  damageVsElement?: Record<string, number>;
  /** % de dégâts reçus en moins d'une race de monstre. */
  reduceFromRace?: Record<string, number>;
  /** % de dégâts reçus en moins d'un élément. */
  reduceFromElement?: Record<string, number>;
  /** Régénération naturelle des PV, en % de plus. */
  hpRegenPct?: number;
  /** Insensible aux ralentissements (renforts négatifs de vitesse de déplacement et d'ASPD). */
  slowImmune?: boolean;
  /** Compétence connue tant que l'âme est portée. */
  grantSkill?: { skill: string; level: number };
  /** Chance d'infliger un état en attaquant (`attack`) ou à l'attaquant quand on est frappé (`hit_taken`), en %. */
  inflict?: { ailment: StatusAilment; chancePct: number; on: "attack" | "hit_taken" };
  /** Réduction de la chance de subir un état, en %. */
  resist?: { ailment: StatusAilment; pct: number };
}

export interface SoulDef extends BaseDef {
  kind: "soul";
  rarity: Rarity;
  location: EquipLocation;
  effect: SoulEffect;
  /** Texte d'aide chiffré. */
  description: string;
}

export interface EquipmentDef extends BaseDef {
  kind: "equipment";
  locations: EquipLocation[];
  jobs: readonly Job[];
  minLevel: number;
  /** Palier 1 à 4 (Járnviðr bas, Járnviðr haut, Hrímheiðr, Niðafjöll). */
  tier: 1 | 2 | 3 | 4;
  /** Bonus fixes. */
  bonus: Partial<Record<StatKey, number>>;
  weapon?: { type: WeaponType; level: 1 | 2 | 3; atk: number };
  /** DEF dure de la pièce. */
  def?: number;
  /** Emplacements d'âme de la version rare (ceux du modèle Ragnarok) ; 0 = pas de version à emplacements. */
  slots: number;
}

/**
 * Potion : rend `heal` PV sur `POTION_HEAL_MS` (un soin par `EFFECT_TICK_MS`) et soigne d'un coup les états
 * `cures` (contrat 2.12). Recharge commune à toutes les potions.
 */
export interface ConsumableDef extends BaseDef {
  kind: "consumable";
  rarity: Rarity;
  heal: number;
  /** Niveau requis pour la boire. */
  minLevel: number;
  /** États soignés (potions d'état de Ragnarok). */
  cures?: StatusAilment[];
  /**
   * Potion de renfort de l'Alchimiste (2.19) : renfort de stat sur la durée, une seule potion du même `group` à la
   * fois (la nouvelle remplace l'ancienne). Sans recharge de potion, perdu à la mort.
   */
  buff?: { group: "aspd"; stat: StatKey; amount: number; durationMs: number };
  /** Huile d'arme de l'Alchimiste (2.19) : élément de l'arme pour la durée (une seule huile à la fois). */
  oil?: { element: Element; durationMs: number };
  /** Aliment d'homoncule de cette espèce (2.21) : mangé seul depuis le sac, ou donné à la main. */
  homunFood?: HomunSpecies;
  /** Plume de Huginn (2.24, Fly Wing) : téléporte au hasard dans la zone actuelle, hors ville, sans recharge. */
  teleport?: true;
}

export type ItemDef = MaterialDef | SoulDef | EquipmentDef | ConsumableDef;

/** Recharge commune des potions, en ms. */
export const POTION_COOLDOWN_MS = 10_000;

/**
 * Durée du soin d'une potion de PV, en ms : le soin est étalé, pas rendu d'un coup, et une seule potion de PV
 * agit à la fois. Les soins ont été multipliés par 4 (100/250/500 → 400/1000/2000) pour garder la survie
 * d'avant en auto-combat (simulation des six classes de départ, trois zones).
 */
export const POTION_HEAL_MS = 60_000;

/** Lancer de potion : soin immédiat, sur la base d'avant le soin étalé (soin de la potion × ce facteur). */
export const POTION_TOSS_FACTOR = 0.25;

/** Texte d'aide d'un consommable, affiché dans la boutique et l'inventaire. */
export function consumableDescription(def: ConsumableDef): string {
  const level = def.minLevel > 1 ? ` Niveau ${def.minLevel} requis.` : "";
  const parts: string[] = [];
  if (def.heal > 0) parts.push(`Rend ${def.heal} PV en ${POTION_HEAL_MS / 1000} s.`);
  if (def.cures?.length) parts.push(`Soigne : ${def.cures.map((a) => CURE_NAMES[a]).join(", ")}.`);
  if (def.homunFood) return `Aliment de ${HOMUNCULUS.names[def.homunFood][0]} : rend ${HOMUNCULUS.feedAmount} de faim et ${HOMUNCULUS.intimacyPerFeed} d'intimité. Il le mange seul quand il a faim.`;
  if (def.buff) {
    return `Vitesse d'attaque +${def.buff.amount} % pendant ${def.buff.durationMs / 60_000} min (une seule potion de vitesse à la fois, cumulable avec les compétences ; perdue à la mort).${level}`;
  }
  if (def.teleport) return "Emporte au hasard ailleurs dans la zone (pas en ville). Utilisable aussi par l'auto-combat (onglet Automatismes).";
  if (def.oil) {
    return `Arme d'élément ${OIL_ELEMENT_NAMES[def.oil.element]} pendant ${def.oil.durationMs / 60_000} min (une seule huile à la fois ; perdue à la mort).${level}`;
  }
  return `${parts.join(" ")}${level} Recharge des potions : ${POTION_COOLDOWN_MS / 1000} s.`;
}

const OIL_ELEMENT_NAMES: Partial<Record<Element, string>> = { fire: "feu", water: "eau", wind: "vent", earth: "terre" };

const CURE_NAMES: Partial<Record<StatusAilment, string>> = {
  poison: "poison",
  silence: "silence",
  blind: "cécité",
  confusion: "confusion",
  curse: "malédiction",
};

/** Zone d'un palier : 1 et 2 → Járnviðr, 3 → Hrímheiðr, 4 → Niðafjöll. */
export function tierZone(tier: number): 1 | 2 | 3 {
  return tier <= 2 ? 1 : tier === 3 ? 2 : 3;
}

const ALL: readonly Job[] = JOBS;
/** Armures lourdes : lignée du gardien, Valkyrie, lignée du marchand. */
const PLATE: readonly Job[] = ["guardian", "bulwark", "thunder", "valkyrie", "merchant", "smith", "alchemist"];
/** Lanceurs de sorts : lignées du mage et du soutien. */
const CASTERS: readonly Job[] = ["mage", "runecaster", "vitki", "support", "volva", "valkyrie"];
/** Armures légères : lignées de l'archer et du voleur. */
const LIGHT: readonly Job[] = ["archer", "hunter", "skald", "thief", "shadowblade", "vargr"];
/** Porteurs de bouclier : tous sauf la lignée de l'archer (arcs à deux mains). */
const SHIELDS: readonly Job[] = JOBS.filter((j) => !["archer", "hunter", "skald"].includes(j));
/** Tous sauf les lanceurs de sorts. */
const NON_CASTERS: readonly Job[] = JOBS.filter((j) => !["mage", "runecaster", "vitki"].includes(j));

/** Classes qui manient ce type d'arme (`JOB_WEAPONS`). */
function wielders(type: WeaponType): Job[] {
  return JOBS.filter((j) => JOB_WEAPONS[j].includes(type));
}

function weapon(
  id: string,
  name: string,
  type: WeaponType,
  level: 1 | 2 | 3,
  minLevel: number,
  atk: number,
  value: number,
  bonus: Partial<Record<StatKey, number>> = {},
): EquipmentDef {
  const tier = minLevel < 5 ? 1 : minLevel < 10 ? 2 : minLevel < 20 ? 3 : 4;
  const jobs = wielders(type);
  return { id, name, kind: "equipment", locations: ["weapon"], jobs, minLevel, tier, bonus, weapon: { type, level, atk }, slots: [0, 3, 2, 1][level]!, value };
}

function gear(
  id: string,
  name: string,
  locations: EquipLocation[],
  minLevel: number,
  def: number,
  jobs: readonly Job[],
  value: number,
  slots: number,
  bonus: Partial<Record<StatKey, number>> = {},
): EquipmentDef {
  const tier = minLevel < 5 ? 1 : minLevel < 10 ? 2 : minLevel < 20 ? 3 : 4;
  return { id, name, kind: "equipment", locations, jobs, minLevel, tier, bonus, def: def || undefined, slots, value };
}

/**
 * Taux de chute des composants de forge par zone (Gauthier, 19/12/2026 : taux en baisse par palier, pour que les
 * recettes restent autour de 10 à 40 unités au lieu de centaines). Multiplie la chance de la table de butin.
 */
export const COMPONENT_RATE_BY_ZONE: Record<1 | 2 | 3, number> = { 1: 0.25, 2: 0.2, 3: 0.15 };

/** Zone d'origine de chaque composant de forge (celle du monstre qui le lâche). */
export const COMPONENT_ZONE: Partial<Record<ItemDefId, 1 | 2 | 3>> = {};

/**
 * Composant de forge : `roValue` est la valeur de référence (prix Ragnarok ÷ 20) au taux de chute de Ragnarok ;
 * elle est divisée par le taux de sa zone pour que le recyclage rapporte autant de ◉ par heure qu'avant.
 */
function component(id: ItemDefId, name: string, rarity: Rarity, roValue: number, zone: 1 | 2 | 3): MaterialDef {
  COMPONENT_ZONE[id] = zone;
  return { id, name, kind: "material", rarity, value: Math.round(roValue / COMPONENT_RATE_BY_ZONE[zone]) };
}

export const ITEMS: ItemDef[] = [
  // --- Composants de forge (butin des monstres) ---------------------------
  component("glowmoss_tuft", "Touffe de mousse-lueur", "common", 2, 1),
  component("root_dew", "Rosée des racines", "uncommon", 10, 1),
  component("grub_fluff", "Duvet de larve", "common", 1, 1),
  component("moon_clover", "Trèfle de lune", "common", 1, 1),
  component("rime_tusk", "Défense givrée", "common", 2, 1),
  component("frosted_hide", "Cuir givré", "common", 2, 1),
  component("iron_fang", "Croc de fer", "common", 3, 1),
  component("dusk_pelt", "Fourrure crépusculaire", "uncommon", 12, 1),
  component("bog_glimmer", "Lueur de tourbière", "common", 4, 2),
  component("cairn_stone", "Pierre de cairn", "common", 4, 2),
  component("barrow_dust", "Poussière de tertre", "uncommon", 20, 2),
  component("rime_shard", "Éclat de givre éternel", "common", 5, 2),
  component("black_iron", "Fer noir", "common", 6, 3),
  component("troll_hide", "Peau de troll", "common", 6, 3),
  component("wyrm_scale", "Écaille de wyrm", "common", 7, 3),
  component("ember_heart", "Cœur de braise", "uncommon", 30, 3),
  // Pierres élémentaires de la forge (modèles : Flame Heart, Mystic Frozen, Great Nature, Rough Wind).
  { id: "ember_stone", name: "Pierre de Muspell", kind: "material", rarity: "rare", value: 150 },
  { id: "rime_stone", name: "Pierre de Niflheim", kind: "material", rarity: "rare", value: 150 },
  { id: "bedrock_stone", name: "Pierre de Jörð", kind: "material", rarity: "rare", value: 150 },
  { id: "gale_stone", name: "Pierre de Hræsvelgr", kind: "material", rarity: "rare", value: 150 },
  // Éclat d'étoile (bonus d'ATK des armes forgées ; modèle : Star Crumb).
  { id: "star_shard", name: "Éclat d'étoile", kind: "material", rarity: "rare", value: 225 },
  // Métaux de raffinage, donnés par les paliers de chasse (modèles : Oridecon, Elunium).
  { id: "alloy", name: "Alliage", kind: "material", rarity: "rare", value: 55 },
  { id: "armor_reinforcement", name: "Renfort d'armure", kind: "material", rarity: "rare", value: 55 },
  // Composants exclusifs des boss : recettes à emplacements d'âme, un par zone.
  { id: "boss_core_z1", name: "Cœur de la Forêt de fer", kind: "material", rarity: "epic", value: 500 },
  { id: "boss_core_z2", name: "Croc de Hati", kind: "material", rarity: "epic", value: 1000 },
  { id: "boss_core_z3", name: "Enclume de Brokkr", kind: "material", rarity: "epic", value: 2000 },
  // Évolution de l'homoncule (2.21) : forgée avec un composant de chaque boss.
  { id: "awakening_stone", name: "Pierre d'éveil", kind: "material", rarity: "legendary", value: 5000 },

  // --- Armes (Ragnarok : ATK d'arme, niveau d'arme, niveau requis) -----------
  // Armes de niveau 1 : niveau requis ramené à 1 (Ragnarok : 2 à 4, mais on y joue d'abord en novice ;
  // ici la classe est choisie dès le niveau 1). Les classes qui les portent se déduisent de `JOB_WEAPONS`.
  weapon("ash_blade", "Lame de frêne", "sword_1h", 1, 1, 25, 5), // Sword [3]
  weapon("jarnvidr_glaive", "Glaive de Járnviðr", "sword_1h", 1, 1, 39, 75), // Falchion [3]
  weapon("barrow_runesword", "Épée runique du tertre", "sword_1h", 2, 14, 85, 850), // Scimitar [2]
  weapon("black_iron_blade", "Lame de fer noir", "sword_1h", 3, 27, 130, 2550), // Tsurugi [1]
  weapon("ironwood_spear", "Lance de bois-de-fer", "spear_1h", 1, 1, 44, 85), // Spear [3]
  weapon("rime_pike", "Pique de givre", "spear_1h", 2, 18, 80, 600), // entre Pike et Partizan [2]
  weapon("dvergr_lance", "Lance de dvergr", "spear_1h", 3, 27, 125, 2200), // Glaive/Partizan [1]
  weapon("oak_cudgel", "Gourdin de chêne", "mace", 1, 1, 37, 80), // Mace [3]
  weapon("cairn_flail", "Fléau des cairns", "mace", 2, 14, 69, 800), // Flail [2]
  weapon("dvergr_hammer", "Marteau de dvergr", "mace", 3, 27, 110, 2050), // Morning Star [1]
  weapon("boarding_axe", "Hache d'abordage", "axe_2h", 1, 1, 80, 270), // Battle Axe [3]
  weapon("rime_axe", "Hache de givre", "axe_2h", 2, 16, 120, 775), // Hammer [2]
  weapon("troll_greataxe", "Grande hache du troll", "axe_2h", 3, 28, 155, 1700), // Buster [1]
  weapon("yew_bow", "Arc d'if", "bow", 1, 1, 15, 50), // Bow [3], arc de départ (niveau 4 dans Ragnarok, ramené à 1)
  weapon("ash_bow", "Arc de frêne", "bow", 1, 1, 29, 125), // Composite Bow [3]
  weapon("moor_greatbow", "Grand arc de la lande", "bow", 2, 18, 50, 500, { dex: 1 }), // Great Bow [2]
  weapon("ullr_bow", "Arc d'Ullr", "bow", 3, 28, 100, 2100), // Kakkung [1]
  weapon("seidr_wand", "Baguette de seiðr", "staff", 1, 1, 15, 3, { matkPct: 15 }), // Rod [3]
  weapon("cairn_staff", "Bâton de cairn", "staff", 2, 12, 40, 475, { int: 2, matkPct: 15 }), // Staff [2]
  weapon("ember_rod", "Sceptre de braise", "staff", 3, 24, 60, 2250, { int: 3, matkPct: 15 }), // Arc Wand [1]
  // Contrat 2.11 : armes des nouvelles classes.
  weapon("birch_knife", "Couteau de bouleau", "dagger", 1, 1, 17, 3), // Knife [3]
  weapon("bog_cutter", "Coutelas des tourbières", "dagger", 1, 6, 30, 63), // Cutter [3]
  weapon("rime_dirk", "Dague de givre", "dagger", 2, 12, 47, 975), // Stiletto [2]
  weapon("black_iron_dirk", "Dague de fer noir", "dagger", 3, 24, 70, 2300), // Gladius [2]
  // Katar d'entrée (choix de Gauthier du 19/12/2026) : l'arme de référence de la Lame d'ombre dès son évolution
  // (Ragnarok n'a pas de katar sous le niveau 33 ; chiffres sous ceux du Jur).
  weapon("barrow_katar", "Katar des tertres", "katar", 2, 20, 105, 1600),
  weapon("fang_katar", "Katar à crocs", "katar", 2, 27, 125, 2550), // Jur [2]
  weapon("wyrm_katar", "Katar de wyrm", "katar", 2, 30, 148, 2050), // Katar [1]
  weapon("maple_fiddle", "Vièle d'érable", "instrument", 2, 1, 50, 150), // Violin [3]
  weapon("frost_mandolin", "Mandoline de givre", "instrument", 2, 14, 80, 1300), // Mandolin [2]
  weapon("skald_lute", "Luth du skald", "instrument", 3, 27, 115, 2400), // Lute [1]
  weapon("rune_codex", "Codex runique", "book", 2, 1, 85, 50), // Book [3]
  weapon("galdr_tome", "Grimoire du galdr", "book", 3, 24, 115, 1700), // Bible [2]
  weapon("hand_axe", "Hache de main", "axe_1h", 1, 1, 38, 25), // Axe [3]
  weapon("cairn_hatchet", "Hachette des cairns", "axe_1h", 2, 12, 75, 1200), // Orcish Axe [2]
  weapon("dvergr_cleaver", "Couperet de dvergr", "axe_1h", 3, 24, 90, 2000), // Cleaver [1]
  // Contrat 2.23 : épées et lances à deux mains, gantelets (chiffres de Ragnarok pre-renewal, prix ÷ 20).
  weapon("ash_greatsword", "Grande lame de frêne", "sword_2h", 1, 1, 60, 100), // Katana [3]
  weapon("barrow_greatsword", "Espadon du tertre", "sword_2h", 2, 18, 115, 1125), // Bastard Sword [2]
  weapon("black_iron_greatsword", "Espadon de fer noir", "sword_2h", 3, 27, 160, 3000), // Two-Handed Sword [1]
  weapon("rime_guisarme", "Guisarme de givre", "spear_2h", 2, 14, 84, 650), // Guisarme [2]
  weapon("moor_partisan", "Pertuisane de la lande", "spear_2h", 2, 18, 124, 1350), // Partizan [2]
  weapon("dvergr_halberd", "Hallebarde de dvergr", "spear_2h", 3, 27, 165, 2700), // Halberd [1]
  weapon("wolf_claws", "Griffes de loup", "knuckle", 1, 1, 30, 400), // Waghnakh [3]
  weapon("iron_knuckles", "Poings de fer", "knuckle", 2, 12, 65, 1600), // Hora [2]
  weapon("troll_fists", "Poings de troll", "knuckle", 3, 24, 115, 2650), // Fist [1]

  // --- Armures (DEF dure, MDEF, bonus ; emplacements de la version rare) ------
  gear("linen_tunic", "Tunique de lin", ["armor"], 1, 1, ALL, 1, 0), // Cotton Shirt
  gear("rime_tunic", "Tunique de givre", ["armor"], 5, 4, ALL, 500, 1), // Mantle [1]
  gear("seidr_robe", "Robe de seiðr", ["armor"], 10, 3, CASTERS, 400, 0, { mdef: 10 }), // Silk Robe
  gear("frostweave_mail", "Cotte tissée de givre", ["armor"], 12, 8, PLATE, 3250, 0), // Chain Mail
  gear("moor_jerkin", "Justaucorps de la lande", ["armor"], 12, 5, LIGHT, 1100, 1), // Coat [1]
  gear("trollhide_coat", "Manteau en peau de troll", ["armor"], 24, 6, ALL, 2000, 1), // Mink Coat [1]
  gear("black_iron_plate", "Plates de fer noir", ["armor"], 28, 10, PLATE, 4000, 0), // Full Plate
  gear("linden_shield", "Bouclier de tilleul", ["shield"], 1, 3, SHIELDS, 25, 1), // Guard [1]
  gear("barrow_targe", "Écu du tertre", ["shield"], 14, 4, SHIELDS, 700, 1), // Buckler [1]
  gear("black_iron_pavise", "Pavois de fer noir", ["shield"], 24, 6, ["guardian", "bulwark", "thunder", "valkyrie"], 1400, 0), // Shield
  gear("wool_hood", "Capuchon de laine", ["garment"], 1, 1, ALL, 50, 1), // Hood [1]
  gear("rime_scarf", "Écharpe de givre", ["garment"], 10, 2, ALL, 250, 1), // Muffler [1]
  gear("hrimheidr_cloak", "Cape de Hrímheiðr", ["garment"], 20, 4, NON_CASTERS, 1600, 1), // Manteau [1]
  gear("bark_sandals", "Sandales d'écorce", ["shoes"], 1, 1, ALL, 20, 1), // Sandals [1]
  gear("rime_boots", "Bottes de givre", ["shoes"], 5, 2, ALL, 175, 1), // Shoes [1]
  gear("moor_boots", "Bottes de la lande", ["shoes"], 14, 4, NON_CASTERS, 900, 1), // Boots [1]
  gear("deepstone_boots", "Bottes de pierre-profonde", ["shoes"], 24, 3, ALL, 1700, 1, { mdef: 3, luk: 3 }), // Slipper [1]
  gear("moss_hood", "Capuche de mousse", ["head_top"], 1, 1, ALL, 20, 1), // Bandana [1]
  gear("barrow_helm", "Heaume du tertre", ["head_top"], 14, 4, PLATE, 600, 1), // Cap [1]
  gear("black_iron_helm", "Heaume de fer noir", ["head_top"], 24, 6, PLATE, 2200, 1), // Helm [1]
  gear("volva_diadem", "Diadème de la völva", ["head_top"], 14, 3, CASTERS, 600, 0, { mdef: 1, int: 1 }), // Circlet
  gear("archer_band", "Bandeau d'archer", ["head_top"], 14, 1, ["archer", "hunter", "skald"], 300, 0, { dex: 2 }), // Cap of Concentration
  gear("cairn_mask", "Masque de cairn", ["head_top", "head_mid"], 20, 3, ALL, 1000, 0), // masque couvrant
  gear("rime_glasses", "Lunettes de givre", ["head_mid"], 5, 1, ALL, 200, 0), // Glasses
  gear("yggdrasil_twig", "Brindille d'Yggdrasil", ["head_low"], 1, 0, ALL, 25, 0), // Flower (réduit les dégâts des plantes, contrat 2.8)
  gear("dvergr_pipe", "Pipe du dvergr", ["head_low"], 20, 0, ALL, 500, 0, { vit: 1 }), // Smoking Pipe (réduit les dégâts des bêtes, contrat 2.8)

  // --- Accessoires (deux emplacements) ----------------------------------------
  gear("ash_rune_charm", "Charme runique de frêne", ["accessory"], 1, 0, ALL, 60, 1, { maxHp: 10 }), // Clip [1] (PS → PV, pas de PS chez nous)
  gear("fang_gauntlets", "Gantelets à crocs", ["accessory"], 10, 0, ALL, 1500, 0, { dex: 2 }), // Glove
  gear("wolfjaw_ring", "Anneau mâchoire-de-louve", ["accessory"], 10, 0, ALL, 1500, 0, { str: 2 }), // Ring
  gear("bog_gloves", "Gants des tourbières", ["accessory"], 20, 0, ALL, 1500, 1, { dex: 2 }), // Glove [1]
  gear("will_o_charm", "Charme du feu-follet", ["accessory"], 20, 0, ALL, 1500, 0, { int: 2 }), // Earring
  gear("hrimheidr_necklace", "Collier de Hrímheiðr", ["accessory"], 20, 0, ALL, 1500, 0, { vit: 2 }), // Necklace
  gear("raven_brooch", "Broche de corbeau", ["accessory"], 20, 0, ALL, 1500, 0, { agi: 2 }), // Brooch
  gear("frigg_rosary", "Chapelet de Frigg", ["accessory"], 20, 0, ALL, 750, 0, { luk: 2, mdef: 5 }), // Rosary
  gear("forge_gauntlets", "Gantelets de forge", ["accessory"], 28, 0, ALL, 2000, 1, { str: 1, dex: 1, atk: 5 }), // (nôtre)
  gear("wyrmscale_amulet", "Amulette d'écaille de wyrm", ["accessory"], 28, 3, ALL, 3750, 0, { mdef: 3 }), // Safety Ring

  // --- Consommables : hydromels de soin, un par zone -----------------------
  { id: "mead_sip", name: "Gorgée d'hydromel", kind: "consumable", rarity: "common", heal: 400, minLevel: 1, value: 10 },
  { id: "mead_horn", name: "Corne d'hydromel", kind: "consumable", rarity: "common", heal: 1000, minLevel: 10, value: 40 },
  { id: "heidrun_mead", name: "Hydromel de Heiðrún", kind: "consumable", rarity: "uncommon", heal: 2000, minLevel: 20, value: 90 },
  // Potions d'état (contrat 2.12), prix de Ragnarok ÷ 20.
  { id: "angelica_sprig", name: "Brin d'angélique", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 1, cures: ["poison"] }, // Green Herb
  { id: "sage_infusion", name: "Infusion de sauge", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 2, cures: ["poison", "silence", "blind", "confusion"] }, // Green Potion
  { id: "urd_water", name: "Eau de la source d'Urd", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 1, cures: ["curse"] }, // Holy Water
  { id: "eir_elixir", name: "Élixir d'Eir", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 25, cures: ["poison", "silence", "blind", "confusion", "curse"] }, // Panacea
  // Plume de Huginn (2.24), la Fly Wing de Ragnarok (60 zeny).
  { id: "huginn_feather", name: "Plume de Huginn", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 60, teleport: true }, // Fly Wing
  // Aliments d'homoncule (2.21), un par espèce (Ragnarok : Pet Food, Zargon, Garlet, Scell), en boutique.
  { id: "honeycomb", name: "Rayon de miel", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 6, homunFood: "eir" },
  { id: "clay_loaf", name: "Pain d'argile", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 6, homunFood: "mokkur" },
  { id: "rowan_berries", name: "Baies de sorbier", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 6, homunFood: "hrafn" },
  { id: "peat_ember", name: "Braise de tourbe", kind: "consumable", rarity: "common", heal: 0, minLevel: 1, value: 6, homunFood: "glod" },
  // Potions de renfort de l'Alchimiste (2.19), fabriquées seulement (recettes de Préparation), pas en boutique.
  { id: "vigor_draught", name: "Breuvage de vivacité", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 30, buff: { group: "aspd", stat: "aspdPct", amount: 10, durationMs: 1_800_000 } }, // Concentration Potion
  { id: "fury_draught", name: "Breuvage de fougue", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 20, value: 80, buff: { group: "aspd", stat: "aspdPct", amount: 15, durationMs: 1_800_000 } }, // Awakening Potion
  { id: "berserkr_draught", name: "Breuvage du berserkr", kind: "consumable", rarity: "rare", heal: 0, minLevel: 40, value: 200, buff: { group: "aspd", stat: "aspdPct", amount: 20, durationMs: 1_800_000 } }, // Berserk Potion
  { id: "ember_oil", name: "Huile de braise", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 40, oil: { element: "fire", durationMs: 1_200_000 } }, // Fire Converter
  { id: "rime_oil", name: "Huile de givre", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 40, oil: { element: "water", durationMs: 1_200_000 } }, // Water Converter
  { id: "gale_oil", name: "Huile de bourrasque", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 40, oil: { element: "wind", durationMs: 1_200_000 } }, // Wind Converter
  { id: "cairn_oil", name: "Huile de cairn", kind: "consumable", rarity: "uncommon", heal: 0, minLevel: 1, value: 40, oil: { element: "earth", durationMs: 1_200_000 } }, // Earth Converter

  // --- Âmes (cartes de Ragnarok des monstres modèles) ------------------------
  soul("soul_moss_wight", "Âme de vættelin des mousses", "rare", "armor", { bonus: { luk: 2, perfectDodge: 10 } }, "Armure : CHA +2, esquive parfaite +1 %."), // Poring
  soul("soul_root_grub", "Âme de larve des racines", "rare", "armor", { bonus: { vit: 1, maxHp: 100 } }, "Armure : VIT +1, PV max +100."), // Fabre
  soul("soul_mani_hare", "Âme de lièvre de Máni", "rare", "armor", { bonus: { luk: 1, crit: 10, perfectDodge: 10 } }, "Armure : CHA +1, critique +1 %, esquive parfaite +1 %."), // Lunatic
  soul("soul_rime_boar", "Âme de grisgivre", "rare", "weapon", { inflict: { ailment: "stun", chancePct: 5, on: "attack" } }, "Arme : 5 % d'étourdir la cible en attaquant."), // Savage Babe
  soul("soul_iron_wolf", "Âme de louve de Járnviðr", "rare", "armor", { bonus: { int: 1 } }, "Armure : INT +1."), // Baby Desert Wolf
  soul("soul_myrljos", "Âme de mýrljós", "rare", "weapon", { damageVsRace: { demihuman: 20 } }, "Arme : +20 % de dégâts contre les humanoïdes."), // Hydra
  soul("soul_cairn_haugbui", "Âme de haugbúi", "rare", "shoes", { hpRegenPct: 20 }, "Chaussures : régénération naturelle des PV +20 %."), // Zombie
  soul("soul_hrimkind", "Âme de hrímkind", "rare", "armor", { bonus: { def: 2 }, reduceFromElement: { wind: 10 } }, "Armure : DEF +2, dégâts de vent reçus −10 %."), // Steel Chonchon
  soul("soul_fallen_dvergr", "Âme de dvergr déchu", "rare", "accessory", { bonus: { dex: 3 } }, "Accessoire : DEX +3."), // Zerom
  soul("soul_cave_troll", "Âme de troll des cavernes", "rare", "armor", { bonus: { vit: 3 } }, "Armure : VIT +3."), // Savage
  soul("soul_abyss_wyrmling", "Âme de wyrmeau des abîmes", "rare", "weapon", { damageVsElement: { poison: 20 } }, "Arme : +20 % de dégâts contre les monstres de poison."), // Anacondaq
  // Monde 1-30 calqué sur Ragnarok (19/12/2026) : effets des cartes des monstres modèles (pre-renewal).
  soul("soul_sap_cocoon", "Âme de cocon de sève", "rare", "armor", { bonus: { maxHp: 700 } }, "Armure : PV max +700."), // Pupa
  soul("soul_ember_drop", "Âme de goutte de braise", "rare", "weapon", { bonus: { dex: 1, hit: 3 } }, "Arme : DEX +1, précision +3."), // Drops
  soul("soul_iron_gnat", "Âme de moucheron de fer", "rare", "shoes", { bonus: { agi: 1, flee: 2 } }, "Chaussures : AGI +1, esquive +2."), // Chonchon
  soul("soul_ash_chick", "Âme de poussin des cendres", "rare", "armor", { bonus: { str: 1, atk: 10 } }, "Armure : FOR +1, ATK +10."), // Picky
  soul("soul_heath_egg", "Âme d'œuf de coureur", "rare", "weapon", { damageVsRace: { formless: 20 } }, "Arme : +20 % de dégâts contre les informes."), // Peco Peco Egg
  soul("soul_crag_vulture", "Âme de vautour des crêtes", "rare", "garment", { bonus: { flee: 10 } }, "Cape : esquive +10."), // Condor
  soul("soul_bragi_cricket", "Âme de grillon de Bragi", "rare", "armor", { bonus: { dex: 1, atk: 5 } }, "Armure : DEX +1, ATK +5."), // Rocker
  soul("soul_saga_moth", "Âme de phalène de Sága", "rare", "accessory", { bonus: { agi: 1, flee: 3 } }, "Accessoire : AGI +1, esquive +3."), // Creamy
  soul("soul_venom_wight", "Âme de vættelin vénéneux", "rare", "accessory", { resist: { ailment: "poison", pct: 50 } }, "Accessoire : chance de subir le poison −50 %."), // Poporing
  soul("soul_crawler_egg", "Âme d'œuf de grouillard", "rare", "shield", { bonus: { maxHp: 400 } }, "Bouclier : PV max +400."), // Thief Bug Egg
  soul("soul_crawler", "Âme de grouillard", "rare", "armor", { bonus: { agi: 1 } }, "Armure : AGI +1."), // Thief Bug
  soul("soul_foundation_rat", "Âme de rat des fondations", "rare", "accessory", { bonus: { str: 2 } }, "Accessoire : FOR +2."), // Tarou
  soul("soul_hel_bat", "Âme de chauve-souris de Hel", "rare", "weapon", { bonus: { atk: 5 }, inflict: { ailment: "blind", chancePct: 5, on: "attack" } }, "Arme : ATK +5, 5 % d'aveugler la cible en attaquant."), // Familiar
  soul("soul_murk_jelly", "Âme de gelée des eaux noires", "rare", "weapon", { bonus: { atk: 5 }, inflict: { ailment: "sleep", chancePct: 5, on: "attack" } }, "Arme : ATK +5, 5 % d'endormir la cible en attaquant."), // Plankton
  soul("soul_hexed_willow", "Âme de saule ensorcelé", "rare", "head_top", { bonus: { maxHp: 80 } }, "Tête : PV max +80."), // Willow
  soul("soul_peat_spore", "Âme de spore de tourbe", "rare", "accessory", { bonus: { vit: 2 } }, "Accessoire : VIT +2."), // Spore
  soul("soul_peak_beetle", "Âme de hanneton des cimes", "rare", "head_top", { bonus: { def: 1 }, resist: { ailment: "silence", pct: 20 } }, "Tête : DEF +1, chance de subir le silence −20 %."), // Stainer
  soul("soul_stone_stag", "Âme de lucane des pierres", "rare", "shield", { bonus: { rangedReductionPct: 35 } }, "Bouclier : dégâts reçus à distance −35 %."), // Horn
  soul("soul_ratatoskr_kin", "Âme d'un fils de Ratatoskr", "rare", "head_top", { bonus: { def: 1 }, resist: { ailment: "sleep", pct: 20 } }, "Tête : DEF +1, chance de subir le sommeil −20 %."), // Coco
  soul("soul_pass_hedgehog", "Âme de hérisson des cols", "rare", "weapon", { damageVsRace: { insect: 20 } }, "Arme : +20 % de dégâts contre les insectes."), // Caramel
  soul("soul_heath_wolf", "Âme de loup des landes", "rare", "weapon", { bonus: { atk: 15, crit: 10 } }, "Arme : ATK +15, critique +1 %."), // Wolf
  soul("soul_barrow_willow", "Âme de saule des tertres", "rare", "head_top", { bonus: { int: 2 } }, "Tête : INT +2."), // Elder Willow
  soul("soul_smoke_fox", "Âme de renardeau de fumée", "rare", "accessory", { grantSkill: { skill: "hide", level: 1 } }, "Accessoire : permet Dissimulation niveau 1."), // Smokie
  soul("soul_snow_bjorn", "Âme de björn des neiges", "rare", "shield", { reduceFromRace: { insect: 30 } }, "Bouclier : dégâts reçus des insectes −30 %."), // Bigfoot
  soul("soul_haunted_egg", "Âme d'œuf hanté", "rare", "shoes", { hpRegenPct: 15 }, "Chaussures : régénération naturelle des PV +15 %."), // Eggyra
  soul("soul_bone_draugr", "Âme de draugr d'os", "rare", "weapon", { bonus: { atk: 10 }, inflict: { ailment: "stun", chancePct: 2, on: "attack" } }, "Arme : ATK +10, 2 % d'étourdir la cible en attaquant."), // Skeleton
  soul("soul_fjord_louse", "Âme de cloporte des fjords", "rare", "accessory", { bonus: { agi: 2 } }, "Accessoire : AGI +2."), // Kukre
  soul("soul_fjord_crab", "Âme de crabe des fjords", "rare", "weapon", { damageVsElement: { fire: 20 } }, "Arme : +20 % de dégâts contre les monstres de feu."), // Vadon
  soul("soul_ran_jelly", "Âme de méduse de Rán", "rare", "weapon", { bonus: { atk: 5 }, inflict: { ailment: "freeze", chancePct: 5, on: "attack" } }, "Arme : ATK +5, 5 % de geler la cible en attaquant."), // Marina
  soul("soul_aegir_conch", "Âme de conque d'Ægir", "rare", "armor", { bonus: { def: 2 } }, "Armure : DEF +2."), // Cornutus
  soul("soul_rock_snake", "Âme de couleuvre des rochers", "rare", "weapon", { bonus: { atk: 5 }, inflict: { ailment: "poison", chancePct: 5, on: "attack" } }, "Arme : ATK +5, 5 % d'empoisonner la cible en attaquant."), // Boa
  soul("soul_muspell_wolf", "Âme de loup de Muspell", "rare", "weapon", { bonus: { atk: 5, crit: 10 } }, "Arme : ATK +5, critique +1 %."), // Desert Wolf
  soul("soul_thurs_warrior", "Âme de thurse guerrier", "rare", "shield", { reduceFromRace: { brute: 30 } }, "Bouclier : dégâts reçus des bêtes −30 %."), // Orc Warrior
  soul("soul_thurs_matron", "Âme de thursesse", "rare", "weapon", { damageVsRace: { demihuman: 10 } }, "Arme : +10 % de dégâts contre les humanoïdes."), // Orc Lady
  soul("soul_nisse_raider", "Âme de nisse pillard", "rare", "weapon", { damageVsRace: { brute: 20 } }, "Arme : +20 % de dégâts contre les bêtes."), // Goblin
  soul("soul_nisse_archer", "Âme de nisse archer", "rare", "weapon", { bonus: { crit: 30 } }, "Arme : critique +3 %."), // Goblin Archer
  soul("soul_dead_thurs", "Âme de thurse mort", "rare", "garment", { bonus: { flee: 5 }, reduceFromElement: { undead: 30 } }, "Cape : esquive +5, dégâts de mort-vivant reçus −30 %."), // Orc Zombie
  soul("soul_thurs_bones", "Âme d'ossements de thurse", "rare", "weapon", { damageVsElement: { holy: 20 } }, "Arme : +20 % de dégâts contre les monstres sacrés."), // Orc Skeleton
  soul("soul_black_thurs", "Âme de thurse noir", "rare", "weapon", { bonus: { atk: 10 }, inflict: { ailment: "poison", chancePct: 4, on: "attack" } }, "Arme : ATK +10, 4 % d'empoisonner la cible en attaquant."), // Zenorc
  soul("soul_abyss_bat", "Âme de vampire des abîmes", "rare", "weapon", { damageVsElement: { water: 20 } }, "Arme : +20 % de dégâts contre les monstres d'eau."), // Drainliar
  soul("soul_draugr_warrior", "Âme de draugr guerrier", "rare", "weapon", { bonus: { crit: 90 } }, "Arme : critique +9 %."), // Soldier Skeleton
  soul("soul_draugr_archer", "Âme de draugr archer", "rare", "weapon", { damageVsRace: { formless: 5, undead: 5, brute: 5, plant: 5, insect: 5, fish: 5, demon: 5, demihuman: 5, angel: 5, dragon: 5 } }, "Arme : +5 % de dégâts contre toutes les races."), // Archer Skeleton
  soul("soul_skald_cricket", "Âme de grillon-skald", "rare", "garment", { bonus: { mdef: 3 } }, "Cape : MDEF +3."), // Vocal
  soul("soul_skoll_hare", "Âme de lièvre de Sköll", "rare", "garment", { bonus: { vit: 1 } }, "Cape : VIT +1."), // Eclipse
  soul("soul_ran_toad", "Âme de crapaud de Rán", "rare", "garment", { bonus: { perfectDodge: 10 } }, "Cape : esquive parfaite +1 %."), // Toad
  soul("soul_garmr", "Âme de Garmr errant", "rare", "garment", { bonus: { str: 1 } }, "Cape : FOR +1."), // Vagabond Wolf
  soul("soul_nisse_chief", "Âme du chef des nisses", "rare", "weapon", { damageVsRace: { demihuman: 15 } }, "Arme : +15 % de dégâts contre les humanoïdes."), // Goblin Leader
  // Boss (contrat 2.13) : réservées ici.
  soul("soul_eldklo", "Âme d'Eldklo", "epic", "shoes", { bonus: { maxHpPct: -25 }, slowImmune: true }, "Chaussures : PV max −25 %, insensible aux ralentissements."), // Eddga
  soul("soul_hati", "Âme de Hati", "epic", "armor", { inflict: { ailment: "freeze", chancePct: 50, on: "hit_taken" } }, "Armure : 50 % de geler l'attaquant quand on est frappé."), // Garm
  soul("soul_brokkr", "Âme de Brokkr", "epic", "head_top", { bonus: { vit: 3 }, resist: { ailment: "stun", pct: 100 } }, "Tête : VIT +3, insensible à l'étourdissement."), // Orc Hero
];

function soul(id: string, name: string, rarity: Rarity, location: EquipLocation, effect: SoulEffect, description: string): SoulDef {
  return { id, name, kind: "soul", rarity, location, effect, description, value: 1 };
}

export const ITEMS_BY_ID: ReadonlyMap<ItemDefId, ItemDef> = new Map(ITEMS.map((i) => [i.id, i]));

export function equipmentDef(id: ItemDefId): EquipmentDef | undefined {
  const def = ITEMS_BY_ID.get(id);
  return def?.kind === "equipment" ? def : undefined;
}

/** Équipements d'une zone (1 à 3), pour le butin rare à emplacements. */
export function slottedEquipmentOfZone(zone: number): EquipmentDef[] {
  return ITEMS.filter((d): d is EquipmentDef => d.kind === "equipment" && d.slots > 0 && tierZone(d.tier) === zone);
}

/** Un objet de cette sorte s'empile (même définition = une seule entrée d'inventaire). */
export function isStackable(kind: ItemInstance["kind"]): boolean {
  return kind !== "equipment";
}
