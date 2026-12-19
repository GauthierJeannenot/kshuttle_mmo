/**
 * Libellés français des valeurs du contrat (raisons de refus, statistiques, emplacements…).
 * Gardés hors de l'interface pour être testables et réutilisés partout.
 */
import type { StatusAilment, ActiveAilment, Attribute, BaseClass, EquipLocation, EquipSlot, Evolution, ItemInstance, Job, WeaponType, MonsterDebuff, Rarity, RejectReason, StatKey } from "../../../shared/protocol";

export const REJECT_TEXT: Record<RejectReason, string> = {
  incapacitated: "Impossible : vous êtes hors d'état d'agir",
  silenced: "Impossible : vous êtes réduit au silence",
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
  cart_full: "Chariot plein",
  quest_not_done: "Quête pas encore terminée",
  quests_not_taken: "Prenez d'abord les quêtes auprès de la messagère, en ville",
  not_enough_materials: "Composants manquants",
  wrong_job: "Cette classe ne peut pas porter cet objet",
  invalid_skill: "Compétence hors des arbres de la classe",
  skill_max: "Compétence déjà au niveau maximal",
  requirements: "Prérequis manquants",
  wrong_weapon: "Cette compétence exige une autre arme",
  conditions: "Conditions non remplies",
  not_on_bar: "Pas sur la barre de compétences",
  vending: "Impossible : votre échoppe est ouverte (fermez-la d'abord)",
  not_vending: "Aucune échoppe ouverte",
  too_close: "Trop près d'un PNJ, d'une porte ou d'une autre échoppe : éloignez-vous un peu",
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
  vit: "Vitalité : PV max, DEF et MDEF douces, régénération, soins reçus, potions (+2 % par point).",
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
  delayPct: "Délai après lancer",
  moveSpeedPct: "Vitesse de marche",
  damageReductionPct: "Dégâts subis",
  rangedReductionPct: "Dégâts à distance subis",
  reflectPct: "Dégâts renvoyés",
  blockPct: "Blocage",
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
  "delayPct",
  "moveSpeedPct",
  "damageReductionPct",
  "rangedReductionPct",
  "reflectPct",
  "blockPct",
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
  // Réductions (incantation, délai, dégâts subis) : on les affiche en négatif, plus parlant.
  const reduction = key === "castPct" || key === "delayPct" || key === "damageReductionPct" || key === "rangedReductionPct";
  const shown = reduction ? -amount : unit === "tenth" ? amount / 10 : amount;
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
  axe_1h: "Hache à une main",
  dagger: "Dague",
  katar: "Katar",
  instrument: "Instrument",
  book: "Livre",
  sword_2h: "Épée à deux mains",
  spear_2h: "Lance à deux mains",
  knuckle: "Gantelets",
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

export const JOB_LABELS: Record<Job, string> = {
  guardian: "Gardien",
  bulwark: "Rempart",
  thunder: "Fils du tonnerre",
  archer: "Archer",
  hunter: "Chasseur d'Ullr",
  skald: "Skald",
  mage: "Mage",
  runecaster: "Runiste",
  vitki: "Vitki",
  support: "Acolyte",
  volva: "Völva",
  valkyrie: "Valkyrie",
  thief: "Voleur",
  shadowblade: "Ombrelame",
  vargr: "Vargr",
  merchant: "Marchand",
  smith: "Forgeron",
  alchemist: "Alchimiste",
};

/** Résumé d'une ligne de chaque classe, pour le panneau personnage et la création. */
export const JOB_HINTS: Record<Job, string> = {
  guardian: "Mêlée robuste : épée, lance, masse ou hache, coups de bouclier, provocation.",
  bulwark: "Tank pur : bouclier, défense, soins, se dévoue pour ses alliés.",
  thunder: "Mêlée lourde : hache ou masse à deux mains, frappes de zone, vitesse d'attaque.",
  archer: "Arc : tirs à distance, précision, double flèche.",
  hunter: "Arc et pièges : faucon (corbeau), pièges qui immobilisent, tirs puissants.",
  skald: "Arc ou instrument : chants et danses qui renforcent le groupe.",
  mage: "Runes : sorts élémentaires de feu, glace, foudre et terre.",
  runecaster: "Sorts de zone : tempêtes, brûlures, bourbiers qui ralentissent.",
  vitki: "Livre ou bâton : runes gravées sur les armes alliées, sorts doubles, dissipation.",
  support: "Soins, renforts du groupe, lumière sacrée.",
  volva: "Soigneuse de groupe : grands soins, barrières, résurrection, jugement sacré.",
  valkyrie: "Mêlée sacrée : plumes de cygne, combos à mains nues ou à l'arme, frappe ultime.",
  thief: "Dague : esquive, poison, vol, se dissimule.",
  shadowblade: "Katar ou deux dagues : coups critiques, poison mortel, frappes dans l'ombre.",
  vargr: "Dague, épée ou arc : brise armes et armures, pillage, copie des coups.",
  merchant: "Hache ou masse et chariot : roue de feu, charge, coups payés en pièces.",
  smith: "Hache ou masse : renforts de groupe, forge et raffinage plus sûrs, classement.",
  alchemist: "Hache ou masse : bombes, lancer de potion, golem d'argile, plante carnivore.",
};

/** Classes de départ, dans l'ordre d'affichage (création, panneau personnage). */
export const BASE_CLASS_ORDER: BaseClass[] = ["guardian", "archer", "mage", "support", "thief", "merchant"];

/** Les deux évolutions de chaque classe de départ. */
export const CLASS_EVOLUTIONS: Record<BaseClass, [Evolution, Evolution]> = {
  guardian: ["bulwark", "thunder"],
  archer: ["hunter", "skald"],
  mage: ["runecaster", "vitki"],
  support: ["volva", "valkyrie"],
  thief: ["shadowblade", "vargr"],
  merchant: ["smith", "alchemist"],
};

/** Style de jeu de chaque classe de départ, affiché sur l'écran de création. */
export const CLASS_STYLES: Record<BaseClass, string> = {
  guardian: "Mêlée · tank",
  archer: "Distance",
  mage: "Magie",
  support: "Soins · renforts",
  thief: "Mêlée · esquive",
  merchant: "Mêlée · chariot",
};

/**
 * Arme donnée à la création, par classe de départ. Copie d'affichage : la règle est côté serveur
 * (`STARTER_WEAPON` dans server/src/character.ts, noms dans server/src/content/items.ts).
 */
export const STARTER_WEAPON_LABELS: Record<BaseClass, string> = {
  guardian: "Lame de frêne",
  archer: "Arc d'if",
  mage: "Baguette de seiðr",
  support: "Gourdin de chêne",
  thief: "Couteau de bouleau",
  merchant: "Hache de main",
};

/** « Rempart (Gardien) » pour une évolution, « Gardien » pour une classe de départ. */
export function jobTitle(job: Job): string {
  for (const [base, evos] of Object.entries(CLASS_EVOLUTIONS) as Array<[BaseClass, Evolution[]]>) {
    if (evos.includes(job as Evolution)) return `${JOB_LABELS[job]} (${JOB_LABELS[base]})`;
  }
  return JOB_LABELS[job];
}

/** Affaiblissements d'un monstre, en texte court : « −30 % attaque ». Vide s'il n'y en a pas. */
export function debuffText(debuffs: readonly MonsterDebuff[] | undefined): string {
  const names: Record<MonsterDebuff["stat"], string> = { attack: "attaque", defense: "défense", speed: "vitesse" };
  return (debuffs ?? []).map((d) => `${d.pct < 0 ? "+" : "−"}${Math.abs(d.pct)} % ${names[d.stat]}`).join(" · ");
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
  root_grub: "Larve des racines",
  mani_hare: "Lièvre de Máni",
  rime_boar: "Grisgivre",
  iron_wolf: "Louve de Járnviðr",
  myrljos: "Mýrljós",
  cairn_haugbui: "Haugbúi du cairn",
  hrimkind: "Hrímkind",
  fallen_dvergr: "Dvergr déchu",
  cave_troll: "Troll des cavernes",
  abyss_wyrmling: "Wyrmeau des abîmes",
  // Monde 1-30 calqué sur Ragnarok
  sap_cocoon: "Cocon de sève",
  ember_drop: "Goutte de braise",
  iron_gnat: "Moucheron de fer",
  ash_chick: "Poussin des cendres",
  heath_egg: "Œuf de coureur",
  crag_vulture: "Vautour des crêtes",
  bragi_cricket: "Grillon de Bragi",
  saga_moth: "Phalène de Sága",
  venom_wight: "Vættelin vénéneux",
  crawler_egg: "Œuf de grouillard",
  crawler: "Grouillard",
  foundation_rat: "Rat des fondations",
  hel_bat: "Chauve-souris de Hel",
  murk_jelly: "Gelée des eaux noires",
  hexed_willow: "Saule ensorcelé",
  peat_spore: "Spore de tourbe",
  peak_beetle: "Hanneton des cimes",
  stone_stag: "Lucane des pierres",
  ratatoskr_kin: "Fils de Ratatoskr",
  pass_hedgehog: "Hérisson des cols",
  heath_wolf: "Loup des landes",
  barrow_willow: "Saule des tertres",
  smoke_fox: "Renardeau de fumée",
  snow_bjorn: "Björn des neiges",
  haunted_egg: "Œuf hanté",
  bone_draugr: "Draugr d'os",
  fjord_louse: "Cloporte des fjords",
  fjord_crab: "Crabe des fjords",
  ran_jelly: "Méduse de Rán",
  aegir_conch: "Conque d'Ægir",
  rock_snake: "Couleuvre des rochers",
  muspell_wolf: "Loup de Muspell",
  thurs_warrior: "Thurse guerrier",
  thurs_matron: "Thursesse",
  nisse_raider: "Nisse pillard",
  nisse_archer: "Nisse archer",
  dead_thurs: "Thurse mort",
  thurs_bones: "Ossements de thurse",
  black_thurs: "Thurse noir",
  abyss_bat: "Vampire des abîmes",
  draugr_warrior: "Draugr guerrier",
  draugr_archer: "Draugr archer",
  skald_cricket: "Grillon-skald",
  skoll_hare: "Lièvre de Sköll",
  ran_toad: "Crapaud de Rán",
  garmr: "Garmr errant",
  nisse_chief: "Chef des nisses",
};

/** Niveaux des monstres connus : ordre des quêtes suivies (du plus faible au plus fort, comme le serveur). */
export const MONSTER_LEVELS: Record<string, number> = {
  moss_wight: 2,
  root_grub: 3,
  mani_hare: 4,
  rime_boar: 5,
  iron_wolf: 8,
  myrljos: 12,
  cairn_haugbui: 15,
  hrimkind: 18,
  fallen_dvergr: 22,
  cave_troll: 25,
  abyss_wyrmling: 28,
  sap_cocoon: 2,
  ember_drop: 3,
  iron_gnat: 4,
  ash_chick: 3,
  heath_egg: 3,
  crag_vulture: 5,
  bragi_cricket: 9,
  saga_moth: 16,
  venom_wight: 14,
  crawler_egg: 4,
  crawler: 6,
  foundation_rat: 11,
  hel_bat: 8,
  murk_jelly: 10,
  hexed_willow: 4,
  peat_spore: 16,
  peak_beetle: 16,
  stone_stag: 18,
  ratatoskr_kin: 17,
  pass_hedgehog: 23,
  heath_wolf: 25,
  barrow_willow: 20,
  smoke_fox: 18,
  snow_bjorn: 25,
  haunted_egg: 24,
  bone_draugr: 10,
  fjord_louse: 11,
  fjord_crab: 19,
  ran_jelly: 21,
  aegir_conch: 23,
  rock_snake: 15,
  muspell_wolf: 27,
  thurs_warrior: 24,
  thurs_matron: 31,
  nisse_raider: 25,
  nisse_archer: 28,
  dead_thurs: 24,
  thurs_bones: 28,
  black_thurs: 31,
  abyss_bat: 24,
  draugr_warrior: 29,
  draugr_archer: 31,
  skald_cricket: 18,
  skoll_hare: 6,
  ran_toad: 10,
  garmr: 24,
  nisse_chief: 64,
};

/** Noms courts des zones connues, pour situer un coéquipier qui est ailleurs. */
export const ZONE_SHORT_NAMES: Record<string, string> = {
  town: "Askheimr",
  jarnvidr: "Járnviðr, Lisière",
  hrimheidr: "Hrímheiðr, Tourbières",
  nidafjoll: "Niðafjöll, Éboulis",
  jarnvidr_west: "Járnviðr, Clairières",
  jarnvidr_south: "Járnviðr, Prés",
  jarnvidr_deep: "Járnviðr, Bois chantant",
  sewers_1: "Égouts 1",
  sewers_2: "Égouts 2",
  hrimheidr_peaks: "Hrímheiðr, Cimes",
  hrimheidr_east: "Hrímheiðr, Tertres",
  cairn_cave_1: "Grotte des tertres 1",
  cairn_cave_2: "Grotte des tertres 2",
  ran_grotto_1: "Grottes de Rán 1",
  ran_grotto_2: "Grottes de Rán 2",
  nidafjoll_thurs: "Niðafjöll, Thurses",
  nidafjoll_nisse: "Niðafjöll, Nisses",
  thurs_mine_1: "Mine des thurses 1",
  thurs_mine_2: "Mine des thurses 2",
};

/** Noms des effets d'état (contrat 2.12). */
export const AILMENT_TEXT: Record<StatusAilment, string> = {
  poison: "Empoisonné",
  stun: "Étourdi",
  freeze: "Gelé",
  stone: "Pétrifié",
  sleep: "Endormi",
  curse: "Maudit",
  silence: "Muet",
  blind: "Aveuglé",
  confusion: "Confus",
  bleeding: "Saigne",
  root: "Entravé",
};

/** Noms courts des états pour les réglages (soin automatique). */
export const AILMENT_NAME: Record<StatusAilment, string> = {
  poison: "poison",
  stun: "étourdissement",
  freeze: "gel",
  stone: "pétrification",
  sleep: "sommeil",
  curse: "malédiction",
  silence: "silence",
  blind: "cécité",
  confusion: "confusion",
  bleeding: "saignement",
  root: "entraves",
};

/** États en cours, tels qu'affichés sous le nom d'une entité. */
export function ailmentText(ailments: readonly ActiveAilment[] | undefined): string {
  return (ailments ?? []).map((a) => AILMENT_TEXT[a.ailment]).join(" · ");
}
