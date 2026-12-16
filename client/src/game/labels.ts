/**
 * Libellés français des valeurs du contrat (raisons de refus, statistiques, emplacements…).
 * Gardés hors de l'interface pour être testables et réutilisés partout.
 */
import type { Build, EquipSlot, ItemInstance, MonsterDebuff, Rarity, RejectReason, Role, StatName } from "../../../shared/protocol";

export const REJECT_TEXT: Record<RejectReason, string> = {
  out_of_range: "Hors de portée",
  cooldown: "En recharge",
  invalid_target: "Cible invalide",
  not_unlocked: "Pas encore débloquée",
  dead: "Impossible : vous êtes K.O.",
  unreachable: "Destination inaccessible",
  invalid_item: "Objet invalide",
  not_enough_points: "Pas assez de points",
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
};

export const STAT_LABELS: Record<StatName, string> = {
  maxHp: "PV max",
  attack: "Attaque",
  defense: "Défense",
  power: "Puissance",
  heal: "Soin",
};

/** Ordre d'affichage des statistiques. */
export const STAT_ORDER: StatName[] = ["maxHp", "attack", "defense", "power", "heal"];

export const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: "Arme",
  head: "Tête",
  body: "Torse",
  hands: "Mains",
  feet: "Pieds",
  accessory: "Accessoire",
};

/** Ordre d'affichage des emplacements d'équipement. */
export const SLOT_ORDER: EquipSlot[] = ["weapon", "head", "body", "hands", "feet", "accessory"];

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
