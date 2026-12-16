/**
 * Libellés français des valeurs du contrat (raisons de refus, statistiques, emplacements…).
 * Gardés hors de l'interface pour être testables et réutilisés partout.
 */
import type { Attribute, Build, EquipLocation, EquipSlot, ItemInstance, WeaponType, MonsterDebuff, Rarity, RejectReason, Role, StatKey } from "../../../shared/protocol";

export const REJECT_TEXT: Record<RejectReason, string> = {
  out_of_range: "Hors de portée",
  cooldown: "En recharge",
  invalid_target: "Cible invalide",
  not_unlocked: "Pas encore débloquée",
  dead: "Impossible : vous êtes K.O.",
  unreachable: "Destination inaccessible",
  invalid_item: "Objet invalide",
  not_enough_points: "Pas assez de points",
  attribute_max: "Attribut déjà au maximum",
  inventory_full: "Inventaire plein",
  in_combat: "Impossible en combat",
  not_enough_currency: "Pas assez de monnaie",
  player_not_found: "Joueur introuvable (hors ligne ?)",
  already_in_party: "Déjà dans un groupe",
  party_full: "Groupe complet",
  not_party_leader: "Réservé au chef du groupe",
  no_invite: "Invitation expirée",
  no_party: "Vous n'êtes pas dans un groupe",
  too_far: "Trop loin : approchez-vous du PNJ",
  storage_full: "Coffre plein",
  quest_not_done: "Quête pas encore terminée",
  quests_not_taken: "Prenez d'abord les quêtes auprès de la messagère, en ville",
  not_enough_materials: "Composants manquants",
  wrong_build: "Ce build ne peut pas porter cet objet",
};

/** Abréviations des six attributs, à la façon de Ragnarok (CHA = chance). */
export const ATTRIBUTE_LABELS: Record<Attribute, string> = {
  str: "FOR",
  agi: "AGI",
  vit: "VIT",
  int: "INT",
  dex: "DEX",
  luk: "CHA",
};

/** Ce que chaque attribut apporte, en une ligne (info-bulle du panneau personnage). */
export const ATTRIBUTE_HINTS: Record<Attribute, string> = {
  str: "Force : ATK en mêlée (et un peu à l'arc).",
  agi: "Agilité : esquive (FLEE) et vitesse d'attaque (ASPD).",
  vit: "Vitalité : PV max, DEF et MDEF douces, régénération, soins reçus.",
  int: "Intelligence : MATK, MDEF douce, soins donnés.",
  dex: "Dextérité : précision (HIT), ATK à l'arc, dégâts minimums, ASPD, incantation plus rapide.",
  luk: "Chance : coups critiques, esquive parfaite, un peu d'ATK.",
};

export const STAT_LABELS: Record<StatKey, string> = {
  ...ATTRIBUTE_LABELS,
  maxHp: "PV max",
  maxHpPct: "PV max",
  atk: "ATK",
  atkPct: "ATK",
  matk: "MATK",
  matkPct: "MATK",
  def: "DEF",
  mdef: "MDEF",
  defSoft: "DEF douce",
  mdefSoft: "MDEF douce",
  hit: "Précision",
  flee: "Esquive",
  perfectDodge: "Esquive parfaite",
  crit: "Critique",
  aspd: "ASPD",
  aspdPct: "Vitesse d'attaque",
  castPct: "Incantation",
  healPct: "Soins",
};

/** Ordre d'affichage des statistiques d'un objet ou d'un renfort. */
export const STAT_ORDER: StatKey[] = [
  "str",
  "agi",
  "vit",
  "int",
  "dex",
  "luk",
  "atk",
  "atkPct",
  "matk",
  "matkPct",
  "def",
  "defSoft",
  "mdef",
  "mdefSoft",
  "maxHp",
  "maxHpPct",
  "hit",
  "flee",
  "perfectDodge",
  "crit",
  "aspd",
  "aspdPct",
  "castPct",
  "healPct",
];

/** Unité d'affichage d'une statistique : en %, en dixièmes de % (critique, esquive parfaite) ou brute. */
function statUnit(key: StatKey): "pct" | "tenth" | "raw" {
  if (key === "crit" || key === "perfectDodge") return "tenth";
  if (key.endsWith("Pct") || key === "def" || key === "mdef") return "pct";
  return "raw";
}

/** « ATK +15 », « PV max +20 % », « Critique +1 % », « Incantation −10 % » (réduction). */
export function formatStat(key: StatKey, amount: number): string {
  const unit = statUnit(key);
  // castPct est une réduction de la durée : on l'affiche en négatif, plus parlant.
  const shown = key === "castPct" ? -amount : unit === "tenth" ? amount / 10 : amount;
  const sign = shown > 0 ? "+" : shown < 0 ? "−" : "";
  return `${STAT_LABELS[key]} ${sign}${Math.abs(shown)}${unit === "raw" ? "" : " %"}`;
}

export const SLOT_LABELS: Record<EquipSlot, string> = {
  head_top: "Tête (haut)",
  head_mid: "Tête (milieu)",
  head_low: "Tête (bas)",
  armor: "Armure",
  weapon: "Arme",
  shield: "Bouclier",
  garment: "Cape",
  shoes: "Chaussures",
  accessory_1: "Accessoire 1",
  accessory_2: "Accessoire 2",
};

/** Ordre d'affichage des emplacements d'équipement (comme la fenêtre d'équipement de Ragnarok). */
export const SLOT_ORDER: EquipSlot[] = ["head_top", "head_mid", "head_low", "armor", "weapon", "shield", "garment", "shoes", "accessory_1", "accessory_2"];

export const LOCATION_LABELS: Record<EquipLocation, string> = {
  head_top: "Tête (haut)",
  head_mid: "Tête (milieu)",
  head_low: "Tête (bas)",
  armor: "Armure",
  weapon: "Arme",
  shield: "Bouclier",
  garment: "Cape",
  shoes: "Chaussures",
  accessory: "Accessoire",
};

export const WEAPON_TYPE_LABELS: Record<WeaponType, string> = {
  sword_1h: "Épée à une main",
  spear_1h: "Lance à une main",
  mace: "Masse",
  axe_2h: "Hache à deux mains",
  staff: "Bâton",
  bow: "Arc",
};

export const RARITY_LABELS: Record<Rarity, string> = {
  common: "Commun",
  uncommon: "Peu commun",
  rare: "Rare",
  epic: "Épique",
  legendary: "Légendaire",
};

/** Couleurs provisoires des raretés (texte et bordures). */
export const RARITY_COLORS: Record<Rarity, string> = {
  common: "#c9d1e0",
  uncommon: "#6fd48a",
  rare: "#5aa9f0",
  epic: "#c27cf2",
  legendary: "#f5a742",
};

export const RARITY_RANK: Record<Rarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

export const ROLE_LABELS: Record<Role, string> = {
  guardian: "Gardien",
  striker: "Frappeur",
  support: "Soutien",
};

export const BUILD_LABELS: Record<Build, string> = {
  bulwark: "Rempart",
  thunder: "Fils du tonnerre",
  hunter: "Chasseur d'Ullr",
  runecaster: "Runiste",
  volva: "Völva",
  valkyrie: "Valkyrie",
};

/** Résumé d'une ligne de chaque build, pour le panneau personnage. */
export const BUILD_HINTS: Record<Build, string> = {
  bulwark: "Tank pur : défense, soins sur soi, affaiblit l'attaque des monstres.",
  thunder: "Tank de zone : foudre autour de soi, vol de vie, tient plusieurs monstres.",
  hunter: "Arc et attaque physique : tirs précis, saignements, très gros tirs.",
  runecaster: "Runes et puissance : zones, brûlures, affaiblit la défense.",
  volva: "Soigneuse : soins sur la durée et en zone, chants qui renforcent le groupe.",
  valkyrie: "Mêlée, arme et bouclier : se renforce, se soigne, frappes sacrées en zone.",
};

/** Les deux builds de chaque rôle, dans l'ordre d'affichage. */
export const ROLE_BUILDS: Record<Role, [Build, Build]> = {
  guardian: ["bulwark", "thunder"],
  striker: ["hunter", "runecaster"],
  support: ["volva", "valkyrie"],
};

/** Affaiblissements d'un monstre, en texte court : « −30 % attaque ». Vide s'il n'y en a pas. */
export function debuffText(debuffs: readonly MonsterDebuff[] | undefined): string {
  return (debuffs ?? []).map((d) => `−${d.pct} % ${d.stat === "attack" ? "attaque" : "défense"}`).join(" · ");
}

export const ITEM_KIND_LABELS: Record<ItemInstance["kind"], string> = {
  equipment: "Équipement",
  material: "Matériau",
  soul: "Âme",
  consumable: "Consommable",
};

/**
 * Noms des types de monstres connus, pour les quêtes journalières affichées hors de leur zone
 * (le client ne connaît que les types de la zone courante). Repli : l'identifiant.
 */
export const MONSTER_NAMES: Record<string, string> = {
  moss_wight: "Vættelin des mousses",
  rime_boar: "Grisgivre",
  iron_wolf: "Louve de Járnviðr",
  myrljos: "Mýrljós",
  cairn_haugbui: "Haugbúi du cairn",
  hrimkind: "Hrímkind",
  fallen_dvergr: "Dvergr déchu",
  cave_troll: "Troll des cavernes",
  abyss_wyrmling: "Wyrmeau des abîmes",
};

/** Niveaux des monstres connus : ordre des quêtes suivies (du plus faible au plus fort, comme le serveur). */
export const MONSTER_LEVELS: Record<string, number> = {
  moss_wight: 2,
  rime_boar: 5,
  iron_wolf: 8,
  myrljos: 12,
  cairn_haugbui: 15,
  hrimkind: 18,
  fallen_dvergr: 22,
  cave_troll: 25,
  abyss_wyrmling: 28,
};

/** Noms courts des zones connues, pour situer un coéquipier qui est ailleurs. */
export const ZONE_SHORT_NAMES: Record<string, string> = {
  town: "Askheimr",
  jarnvidr: "Járnviðr",
  hrimheidr: "Hrímheiðr",
  nidafjoll: "Niðafjöll",
};
