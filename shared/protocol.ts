/**
 * Contrat de protocole client <-> serveur — version 2.8 (`PROTOCOL_VERSION` 10).
 *
 * Nouveautés de la 2.8 : monstres de Ragnarok pre-renewal. Éléments, races et tailles (`Element`,
 * `ELEMENTS`, `ElementLevel`, `Race`, `Size`), table des éléments (`ELEMENT_TABLE`), informations de
 * monstre (`MonsterTypeInfo.level`, `element`, `elementLevel`, `race`, `size`, `aggressive`, `assist`,
 * `immobile`, `boss`), monstres camouflés (`EntityState.hidden`), compétences de monstre vues par
 * l'événement `skill` (`MONSTER_SKILL_NAMES`, identifiants `mob_…`).
 *
 * Nouveautés de la 2.7 : système de stats de Ragnarok pre-renewal. Niveau max 99 (`MAX_LEVEL`),
 * six attributs (`Attribute`, `attributeCost`, `attributePointsAt`, `raise_attribute` qui remplace
 * `assign_points`, refus `attribute_max`), stats dérivées (`DerivedStat`, `DerivedStats`,
 * `SelfState.attributes`, `attributeBonus`, `derived` qui remplacent `stats` et `assigned`),
 * attaque normale au rythme de l'ASPD (`SkillInfo.basic`), incantation (`SkillInfo.castMs`,
 * `SelfState.casting`, `EntityState.casting`, événement `cast`), ratés et critiques (événement `miss`,
 * `damage.crit`), position assise (`sit`, `AutoCombatConfig.restBelowPct`, `EntityState.sitting`).
 * `welcome.pointValues` disparaît.
 *
 * Nouveautés de la 2.6 : quêtes journalières automatisées (`quest_take`, `quest_auto`,
 * `SelfState.questsTaken`, `SelfState.questAuto`, refus `quests_not_taken`).
 *
 * Nouveautés de la 2.5 : builds, deux par rôle (`Build`, `BUILD_ROLE`, `set_build` qui remplace
 * `set_role`), préréglage complet par build (points, ordre des compétences, équipement), objets portés
 * par d'autres builds (`SelfState.wornElsewhere`), compétences de tronc commun ou de build
 * (`SkillInfo.build`), compétences de zone (`SkillInfo.area`), effets sur la durée (`EFFECT_TICK_MS`,
 * `SelfState.hots`), affaiblissements des monstres (`EntityState.debuffs`), vol de vie.
 *
 * Nouveautés de la 2.4 : portes dédiées (`EntityKind` `"gate"`, `gateTo`), rôle des PNJ (`npcRole`,
 * portée `NPC`), coffre (`storage_deposit`, `storage_withdraw`, `welcome.storage`, message `storage`),
 * quêtes journalières (`SelfState.quests`, `quest_claim`, `quest_reward`), refus `too_far`,
 * `storage_full` et `quest_not_done`.
 *
 * Nouveautés de la 2.3 : groupes de joueurs (`party_invite`, `party_answer`, `party_leave`,
 * `party_kick`, état `party`, `party_declined`, canal de chat `party`, constantes `PARTY`),
 * partage de l'XP, du butin et des paliers de chasse entre les membres proches.
 *
 * Nouveautés de la 2.2 : potions (`use_item`, recharge des potions, soin de potion),
 * boutique (`buy`, `welcome.shop`, refus `not_enough_currency`), description des consommables,
 * paliers de chasse (`MonsterTypeInfo.hunt`, `SelfState.hunts`, `hunt_reward`).
 *
 * Nouveautés de la 2.1 : changement de rôle (`set_role`), types de monstres de la zone,
 * cible de l'auto-combat, monstres inattaquables qui rentrent (`evading`), recharge globale,
 * renforts actifs, description des compétences, détail des attributs, inventaire plein.
 *
 * Ce fichier et `simulation.ts` font foi. Seule la session de pilotage les modifie :
 * un chantier qui a besoin d'un changement le demande au pilotage.
 *
 * Principes :
 * - Transport : WebSocket, messages JSON (un objet par trame texte, 4 Kio au plus).
 * - Le serveur fait autorité : le client n'envoie que des intentions, jamais un résultat.
 * - Positions en unités de monde (1 tuile = 1 unité), origine en haut à gauche (voir `simulation.ts`).
 * - Temps : millisecondes Unix (`Date.now()`) sauf mention contraire.
 * - Validation stricte : un champ absent, en trop ou de mauvais type donne `error` `bad_message`,
 *   sans fermer la connexion.
 */

export const PROTOCOL_VERSION = 10;

// ---------------------------------------------------------------------------
// Attributs et stats (Ragnarok pre-renewal)
// ---------------------------------------------------------------------------

/** Niveau maximum. */
export const MAX_LEVEL = 99;

/** Les six attributs de Ragnarok, affichés FOR, AGI, VIT, INT, DEX, CHA. */
export type Attribute = "str" | "agi" | "vit" | "int" | "dex" | "luk";
export const ATTRIBUTES: readonly Attribute[] = ["str", "agi", "vit", "int", "dex", "luk"];

/** Valeur de départ et maximum d'un attribut, hors équipement et renforts. */
export const ATTRIBUTE_MIN = 1;
export const ATTRIBUTE_MAX = 99;

/** Points pour passer un attribut de `value` à `value + 1` : 2 de 1 à 10, 3 de 11 à 20, … 11 de 91 à 98. */
export function attributeCost(value: number): number {
  return Math.floor((value - 1) / 10) + 2;
}

/**
 * Points d'attributs cumulés à un niveau : 48 au niveau 1, puis `floor((niveau − 1) / 5) + 3`
 * par niveau gagné (1 273 au niveau 99). Les points dépensés se déduisent des attributs.
 */
export function attributePointsAt(level: number): number {
  let total = 48;
  for (let l = 2; l <= level; l++) total += Math.floor((l - 1) / 5) + 3;
  return total;
}

/**
 * Stats dérivées qu'un objet, une âme ou un renfort peut augmenter (montant négatif = affaiblissement).
 * `*Pct` : en pourcentage. `perfectDodge` et `crit` : en dixièmes de pourcent (10 = 1 %).
 * `def` et `mdef` : dures, en % de réduction ; `defSoft` et `mdefSoft` : soustraites.
 * `castPct` : réduction de la durée d'incantation, en %. `healPct` : soins donnés, en %.
 */
export type DerivedStat =
  | "maxHp"
  | "maxHpPct"
  | "atk"
  | "atkPct"
  | "matk"
  | "matkPct"
  | "def"
  | "mdef"
  | "defSoft"
  | "mdefSoft"
  | "hit"
  | "flee"
  | "perfectDodge"
  | "crit"
  | "aspd"
  | "aspdPct"
  | "castPct"
  | "healPct";

/** Ce qu'un bonus (objet, renfort) peut augmenter. */
export type StatKey = Attribute | DerivedStat;

/** Stats dérivées d'un personnage, bonus et renforts compris. */
export interface DerivedStats {
  maxHp: number;
  /** ATK de statut (FOR, DEX, CHA, bonus) et ATK d'arme, affichées « atk + weaponAtk ». */
  atk: number;
  weaponAtk: number;
  matkMin: number;
  matkMax: number;
  /** DEF dure (% de réduction) et DEF douce (soustraite, valeur minimale de la part aléatoire). */
  def: number;
  defSoft: number;
  mdef: number;
  mdefSoft: number;
  hit: number;
  flee: number;
  /** En dixièmes de % (10 = 1 %). */
  perfectDodge: number;
  crit: number;
  /** ASPD de Ragnarok (190 au plus) et délai entre deux attaques normales qui en découle, en ms. */
  aspd: number;
  attackDelayMs: number;
  /** Durée d'incantation en % de la durée de base (0 = instantanée). */
  castPct: number;
}

/**
 * Régénération naturelle (Ragnarok) : toutes les `intervalMs` debout (`sittingIntervalMs` assis),
 * `VIT / 5 + PV max / 200` PV, au moins 1, même en combat, sauf mort.
 */
export const REGEN = { intervalMs: 6000, sittingIntervalMs: 3000 } as const;

/** Intervalle des effets sur la durée (dégâts et soins), en ms. Le premier effet tombe un intervalle après le lancer. */
export const EFFECT_TICK_MS = 1000;

/** Recharge globale : délai minimal entre deux compétences d'un même joueur. */
export const GLOBAL_COOLDOWN_MS = 500;

/** Fréquence de simulation du serveur (boucle à pas fixe qui rattrape le temps réel). */
export const SERVER_TICK_HZ = 20;
/** Fréquence d'envoi des instantanés de zone aux clients. */
export const SNAPSHOT_HZ = 10;

// ---------------------------------------------------------------------------
// Éléments, races, tailles (contrat 2.8, repris de Ragnarok pre-renewal)
// ---------------------------------------------------------------------------

/** Les dix éléments. Un joueur se défend en `neutral` niveau 1 ; ses attaques sont `neutral` sauf mention. */
export type Element = "neutral" | "water" | "earth" | "fire" | "wind" | "poison" | "holy" | "dark" | "ghost" | "undead";
export const ELEMENTS: readonly Element[] = ["neutral", "water", "earth", "fire", "wind", "poison", "holy", "dark", "ghost", "undead"];
/** Niveau d'élément d'un défenseur, 1 à 4. */
export type ElementLevel = 1 | 2 | 3 | 4;
export type Race = "formless" | "undead" | "brute" | "plant" | "insect" | "fish" | "demon" | "demihuman" | "angel" | "dragon";
export type Size = "small" | "medium" | "large";

/**
 * Table des éléments : `ELEMENT_TABLE[niveau du défenseur − 1][élément de l'attaque][élément du défenseur]`,
 * en % des dégâts (négatif = la frappe soigne la cible, 0 = aucun dégât). Appliquée avant les défenses.
 */
export const ELEMENT_TABLE: ReadonlyArray<Readonly<Record<Element, Readonly<Record<Element, number>>>>> = [
  // Niveau 1 du défenseur
  {
    neutral: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 100, dark: 100, ghost: 25, undead: 100 },
    water: { neutral: 100, water: 25, earth: 100, fire: 150, wind: 50, poison: 100, holy: 75, dark: 100, ghost: 100, undead: 100 },
    earth: { neutral: 100, water: 100, earth: 100, fire: 50, wind: 150, poison: 100, holy: 75, dark: 100, ghost: 100, undead: 100 },
    fire: { neutral: 100, water: 50, earth: 150, fire: 25, wind: 100, poison: 100, holy: 75, dark: 100, ghost: 100, undead: 125 },
    wind: { neutral: 100, water: 175, earth: 50, fire: 100, wind: 25, poison: 100, holy: 75, dark: 100, ghost: 100, undead: 100 },
    poison: { neutral: 100, water: 100, earth: 125, fire: 125, wind: 125, poison: 0, holy: 75, dark: 50, ghost: 100, undead: -25 },
    holy: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 0, dark: 125, ghost: 100, undead: 150 },
    dark: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 50, holy: 125, dark: 0, ghost: 100, undead: -25 },
    ghost: { neutral: 25, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 75, dark: 75, ghost: 125, undead: 100 },
    undead: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 50, holy: 100, dark: 0, ghost: 100, undead: 0 },
  },
  // Niveau 2 du défenseur
  {
    neutral: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 100, dark: 100, ghost: 25, undead: 100 },
    water: { neutral: 100, water: 0, earth: 100, fire: 175, wind: 25, poison: 100, holy: 50, dark: 75, ghost: 100, undead: 100 },
    earth: { neutral: 100, water: 100, earth: 50, fire: 25, wind: 175, poison: 100, holy: 50, dark: 75, ghost: 100, undead: 100 },
    fire: { neutral: 100, water: 25, earth: 175, fire: 0, wind: 100, poison: 100, holy: 50, dark: 75, ghost: 100, undead: 150 },
    wind: { neutral: 100, water: 175, earth: 25, fire: 100, wind: 0, poison: 100, holy: 50, dark: 75, ghost: 100, undead: 100 },
    poison: { neutral: 100, water: 75, earth: 125, fire: 125, wind: 125, poison: 0, holy: 50, dark: 25, ghost: 75, undead: -50 },
    holy: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: -25, dark: 150, ghost: 100, undead: 175 },
    dark: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 25, holy: 150, dark: -25, ghost: 100, undead: -50 },
    ghost: { neutral: 0, water: 75, earth: 75, fire: 75, wind: 75, poison: 75, holy: 50, dark: 50, ghost: 150, undead: 125 },
    undead: { neutral: 100, water: 75, earth: 75, fire: 75, wind: 75, poison: 25, holy: 125, dark: 0, ghost: 100, undead: 0 },
  },
  // Niveau 3 du défenseur
  {
    neutral: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 100, dark: 100, ghost: 0, undead: 100 },
    water: { neutral: 100, water: -25, earth: 100, fire: 200, wind: 0, poison: 100, holy: 25, dark: 50, ghost: 100, undead: 125 },
    earth: { neutral: 100, water: 100, earth: 0, fire: 0, wind: 200, poison: 100, holy: 25, dark: 50, ghost: 100, undead: 75 },
    fire: { neutral: 100, water: 0, earth: 200, fire: -25, wind: 100, poison: 100, holy: 25, dark: 50, ghost: 100, undead: 175 },
    wind: { neutral: 100, water: 200, earth: 0, fire: 100, wind: -25, poison: 100, holy: 25, dark: 50, ghost: 100, undead: 100 },
    poison: { neutral: 100, water: 50, earth: 100, fire: 100, wind: 100, poison: 0, holy: 25, dark: 0, ghost: 50, undead: -75 },
    holy: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 125, holy: -50, dark: 175, ghost: 100, undead: 200 },
    dark: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 0, holy: 175, dark: -50, ghost: 100, undead: -75 },
    ghost: { neutral: 0, water: 50, earth: 50, fire: 50, wind: 50, poison: 50, holy: 25, dark: 25, ghost: 175, undead: 150 },
    undead: { neutral: 100, water: 50, earth: 50, fire: 50, wind: 50, poison: 0, holy: 150, dark: 0, ghost: 100, undead: 0 },
  },
  // Niveau 4 du défenseur
  {
    neutral: { neutral: 100, water: 100, earth: 100, fire: 100, wind: 100, poison: 100, holy: 100, dark: 100, ghost: 0, undead: 100 },
    water: { neutral: 100, water: -50, earth: 100, fire: 200, wind: 0, poison: 75, holy: 0, dark: 25, ghost: 100, undead: 150 },
    earth: { neutral: 100, water: 100, earth: -25, fire: 0, wind: 200, poison: 75, holy: 0, dark: 25, ghost: 100, undead: 50 },
    fire: { neutral: 100, water: 0, earth: 200, fire: -50, wind: 100, poison: 75, holy: 0, dark: 25, ghost: 100, undead: 200 },
    wind: { neutral: 100, water: 200, earth: 0, fire: 100, wind: -50, poison: 75, holy: 0, dark: 25, ghost: 100, undead: 100 },
    poison: { neutral: 100, water: 25, earth: 75, fire: 75, wind: 75, poison: 0, holy: 0, dark: -25, ghost: 25, undead: -100 },
    holy: { neutral: 100, water: 75, earth: 75, fire: 75, wind: 75, poison: 125, holy: -100, dark: 200, ghost: 100, undead: 200 },
    dark: { neutral: 100, water: 75, earth: 75, fire: 75, wind: 75, poison: -25, holy: 200, dark: -100, ghost: 100, undead: -100 },
    ghost: { neutral: 0, water: 25, earth: 25, fire: 25, wind: 25, poison: 25, holy: 0, dark: 0, ghost: 200, undead: 175 },
    undead: { neutral: 100, water: 25, earth: 25, fire: 25, wind: 25, poison: -25, holy: 175, dark: 0, ghost: 100, undead: 0 },
  },
];

/** Noms affichés des compétences de monstre (`SkillId` préfixés `mob_`, vus dans l'événement `skill`). */
export const MONSTER_SKILL_NAMES: Readonly<Record<string, string>> = {
  mob_water_attack: "Frappe d'eau",
  mob_earth_attack: "Frappe de terre",
  mob_fire_attack: "Frappe de feu",
  mob_wind_attack: "Frappe de vent",
  mob_undead_attack: "Frappe des morts",
  mob_poison_attack: "Frappe de poison",
  mob_envenom: "Morsure venimeuse",
  mob_silence_attack: "Frappe muette",
  mob_stun_attack: "Frappe assommante",
  mob_combo_attack: "Rafale",
  mob_cloak: "Camouflage",
  mob_guard: "Garde",
  mob_haste: "Accélération",
};

// ---------------------------------------------------------------------------
// Limites publiées
// ---------------------------------------------------------------------------

/**
 * Les longueurs de texte se comptent en unités UTF-16 (`String.length`), des deux côtés.
 */
export const LIMITS = {
  /** Nom de personnage, après suppression des espaces aux bords, sans caractère de contrôle. */
  nameMin: 2,
  nameMax: 16,
  /** Message de chat, après suppression des espaces aux bords, sans caractère de contrôle. */
  chatMax: 200,
  /** Débit global par connexion : seau à jetons. */
  messagesPerSecond: 30,
  messagesBurst: 60,
  /** Débit du chat. */
  chatPerSecond: 1,
  chatBurst: 5,
  /** Nombre maximal de `move` en attente côté serveur ; au-delà, les plus anciens sont jetés. */
  moveQueueMax: 10,
  /** Délai pour envoyer `hello` après l'ouverture. */
  helloTimeoutMs: 10_000,
  /** Quantité maximale d'un même article par achat (`buy`). */
  buyMax: 99,
} as const;

/** PNJ : portée d'interaction, en tuiles (même zone). Au-delà : `rejected` `too_far`. */
export const NPC = { range: 3 } as const;

/**
 * Quêtes journalières : `perDay` quêtes, données d'office chaque jour (remise à zéro à minuit,
 * heure de Paris). Le nombre de victoires demandées (`DailyQuest.target`) dépend du monstre et du
 * niveau du joueur : environ `minutes` d'auto-combat seul par quête. Les victoires comptent partout,
 * comme les paliers de chasse (seul le joueur qui a attribué le monstre, et les membres proches de son groupe).
 */
export const DAILY_QUESTS = { perDay: 3, minutes: 10 } as const;

/**
 * Groupes de joueurs.
 * - Un groupe compte au plus `maxSize` membres. Son créateur est chef : lui seul invite et exclut.
 *   Si le chef part, le membre arrivé juste après lui devient chef. Un groupe réduit à un membre
 *   est dissous. Se déconnecter fait quitter le groupe ; les groupes ne sont pas sauvegardés.
 * - Une invitation vaut `inviteTtlMs` ; une nouvelle invitation du même inviteur la remplace.
 * - Membres « proches » d'un monstre tué par le groupe : même zone, vivants, à `shareRange` tuiles
 *   au plus du monstre ; celui qui l'a attribué compte toujours. Entre eux :
 *   - XP : `xp du monstre × (1 + xpBonusPerMember × (n − 1)) / n`, puis le facteur de niveau de chacun ;
 *   - butin : chaque objet tombé va à un membre proche tiré au sort (`loot` habituel) ;
 *   - paliers de chasse : chaque membre proche compte la victoire.
 */
export const PARTY = {
  maxSize: 3,
  inviteTtlMs: 30_000,
  /** Portée du partage, en tuiles, entre centres. */
  shareRange: 20,
  /** Bonus d'XP par membre proche au-delà du premier (0,25 = +25 %). */
  xpBonusPerMember: 0.25,
} as const;

/** Codes de fermeture WebSocket (plage applicative). */
export const CLOSE_CODES = {
  /** Version de protocole incompatible : ne pas se reconnecter, proposer de recharger. */
  protocolMismatch: 4001,
  /** Serveur plein : réessayer plus tard. */
  serverFull: 4002,
  /** Le même personnage s'est connecté ailleurs : ne pas se reconnecter automatiquement. */
  connectedElsewhere: 4003,
  /** Débit excessif persistant. */
  rateExceeded: 4004,
  /** `hello` non reçu à temps. */
  helloTimeout: 4005,
  /** Arrêt ou redémarrage du serveur : se reconnecter. */
  serverShutdown: 4006,
} as const;

// ---------------------------------------------------------------------------
// Types de base
// ---------------------------------------------------------------------------

export type EntityId = string;
export type ZoneId = string;
/** Identifiant de type de monstre (stable, défini par le contenu du serveur). */
export type MonsterTypeId = string;
export type SkillId = string;
export type ItemDefId = string;
/** Identifiant unique d'une instance d'objet. */
export type ItemUid = string;

export interface Vec2 {
  x: number;
  y: number;
}

/** `gate` : porte vers une autre zone (y entrer fait changer de zone). */
export type EntityKind = "player" | "monster" | "npc" | "gate";

/** Rôle d'un PNJ : `storage` = gardien du coffre ; `quests` = donneur des quêtes journalières. */
export type NpcRole = "storage" | "quests";

/** Rôle du personnage, porté par son build actif (`BUILD_ROLE`). */
export type Role = "guardian" | "striker" | "support";

/**
 * Build : spécialisation d'un rôle, deux par rôle. `bulwark` = Rempart, `thunder` = Fils du tonnerre,
 * `hunter` = Chasseur d'Ullr, `runecaster` = Runiste, `volva` = Völva, `valkyrie` = Valkyrie.
 * Chaque build est un préréglage complet : ses points d'attributs, son ordre de compétences, son équipement.
 * Tous les builds partagent le niveau, l'XP, l'inventaire, les monnaies, les cibles d'auto-combat
 * et le seuil de potion.
 */
export type Build = "bulwark" | "thunder" | "hunter" | "runecaster" | "volva" | "valkyrie";

/** Rôle de chaque build. */
export const BUILD_ROLE: Record<Build, Role> = {
  bulwark: "guardian",
  thunder: "guardian",
  hunter: "striker",
  runecaster: "striker",
  volva: "support",
  valkyrie: "support",
};

/** Affaiblissement d'un monstre : `stat` réduite de `pct` % jusqu'à `until` (temps serveur). */
export interface MonsterDebuff {
  skill: SkillId;
  stat: "attack" | "defense";
  pct: number;
  until: number;
}

export interface EntityState {
  id: EntityId;
  kind: EntityKind;
  name: string;
  pos: Vec2;
  /** Direction de regard, en radians (voir `simulation.ts`). */
  facing: number;
  /** Une entité morte reste dans les instantanés avec `hp = 0` jusqu'à l'événement `respawn`. */
  hp: number;
  maxHp: number;
  level: number;
  /** Monstres seulement : type du monstre. */
  monsterType?: MonsterTypeId;
  /**
   * Monstres seulement : joueur qui l'a frappé en premier. Lui et les membres proches de son groupe
   * se partagent XP et butin (voir `PARTY`) ; les autres peuvent quand même frapper sans rien gagner.
   * Le monstre reste libre pour tout le groupe de ce joueur. `null` = libre.
   */
  taggedBy?: EntityId | null;
  /** Joueurs seulement : rôle du build actif. */
  role?: Role;
  /** Joueurs seulement : build actif. */
  build?: Build;
  /**
   * Monstres seulement : affaiblissements en cours (absent = aucun). Une compétence relancée sur
   * le même monstre remplace son affaiblissement précédent.
   */
  debuffs?: MonsterDebuff[];
  /**
   * Monstres seulement : vrai pendant qu'il rentre à son point d'apparition.
   * Il est alors inattaquable (`rejected` `invalid_target`) et ne compte pas comme cible de l'auto-combat.
   */
  evading?: boolean;
  /**
   * Monstres seulement : camouflé, jusqu'à sa prochaine attaque. Inattaquable (`rejected` `invalid_target`),
   * ignoré par l'auto-combat ; le client le dessine presque transparent.
   */
  hidden?: true;
  /** Joueurs seulement : incantation en cours (`until` = fin, temps serveur). */
  casting?: { skill: SkillId; until: number };
  /** Joueurs seulement : assis (régénération doublée). */
  sitting?: true;
  /** Portes seulement : zone de destination. */
  gateTo?: ZoneId;
  /** PNJ seulement : ce que fait le PNJ. */
  npcRole?: NpcRole;
}

/** Type de monstre présent dans une zone, pour l'onglet de sélection de l'auto-combat. */
export interface MonsterTypeInfo {
  id: MonsterTypeId;
  name: string;
  minLevel: number;
  maxLevel: number;
  /** Niveau du type (2.8 : un seul niveau par type, `minLevel = maxLevel = level`). */
  level: number;
  element: Element;
  elementLevel: ElementLevel;
  race: Race;
  size: Size;
  /** Attaque à vue (sinon ne riposte que si on le frappe). */
  aggressive: boolean;
  /** Vient aider un congénère du même type frappé près de lui. */
  assist: boolean;
  /** Ne se déplace pas. */
  immobile: boolean;
  /** Boss : immunisé aux effets d'état. */
  boss: boolean;
  /** Paliers de chasse de ce monstre. */
  hunt: HuntInfo;
}

/** Récompense d'un palier de chasse. */
export type HuntReward =
  | { kind: "item"; item: ItemDefId; name: string; rarity: Rarity; quantity: number }
  | { kind: "currency"; amount: number }
  | { kind: "huntCurrency"; amount: number };

/**
 * Paliers de chasse d'un type de monstre. Seul le joueur qui a attribué le monstre compte la victoire.
 * Le cycle numéro `n` (0 = le premier) dure `Math.round(cycle × cycleGrowth ** n)` victoires ;
 * un palier tombe à `Math.round(longueur du cycle × at)` victoires. Au dernier palier (`at = 1`),
 * le compteur repart à zéro pour le cycle suivant. Les récompenses sont les mêmes à chaque cycle.
 */
export interface HuntInfo {
  /** Longueur du premier cycle, en victoires. */
  cycle: number;
  /** Allongement de chaque nouveau cycle (ex. 1,25 = +25 %). */
  cycleGrowth: number;
  /** Paliers dans l'ordre, `at` croissant, de 0 (exclu) à 1. */
  tiers: Array<{ at: number; reward: HuntReward }>;
}

/** Progression de chasse sur un type de monstre. */
export interface HuntProgress {
  /** Victoires dans le cycle en cours. */
  kills: number;
  /** Cycles terminés (= numéro du cycle en cours). */
  cycles: number;
}

export interface ZoneInfo {
  id: ZoneId;
  name: string;
  width: number;
  height: number;
  /** Grille de tuiles, ligne par ligne : 0 = sol, 1 = obstacle. */
  tiles: number[][];
  /** Tous les types de monstres de la zone, vivants ou non. */
  monsterTypes: MonsterTypeInfo[];
}

export interface SkillInfo {
  id: SkillId;
  name: string;
  role: Role;
  /** Build qui l'utilise ; `null` = tronc commun, utilisable par les deux builds du rôle. */
  build: Build | null;
  /** Niveau du personnage requis. */
  unlockLevel: number;
  /** Portée en tuiles, entre centres. */
  range: number;
  cooldownMs: number;
  /**
   * Durée d'incantation de base, en ms (0 = instantanée), multipliée par `DerivedStats.castPct` / 100.
   * Le lanceur ne bouge pas pendant l'incantation ; être frappé ne l'interrompt pas, se déplacer l'annule.
   * La compétence part en recharge à la fin de l'incantation.
   */
  castMs: number;
  /**
   * Attaque normale : sa recharge est le délai d'ASPD du lanceur (`DerivedStats.attackDelayMs`)
   * au lieu de `cooldownMs`, et elle ne déclenche pas la recharge globale. Peut rater (HIT/FLEE) et être critique.
   */
  basic?: true;
  /**
   * `self` : sur soi ; `enemy` : sur un monstre ; `ally` : sur un joueur.
   * Pour `ally`, `target: null` ou son propre identifiant désignent soi-même.
   * Pour `enemy`, `target: null` désigne la cible actuelle de l'auto-combat, à défaut le monstre
   * autorisé le plus proche à portée ; s'il n'y en a aucun : `rejected` `invalid_target`.
   */
  target: "self" | "enemy" | "ally";
  /**
   * Compétence de zone : effet sur tout ce qui est à `radius` tuiles au plus du centre (entre centres),
   * centre = soi (`self`) ou la cible (`target`). Dégâts et affaiblissements : tous les monstres vivants
   * libres pour le lanceur (non attribués, ou attribués à lui ou à son groupe), même s'ils n'étaient
   * pas engagés. Soins et renforts : tous les joueurs vivants. Absent = une seule cible.
   */
  area?: { radius: number; center: "self" | "target" };
  /** Texte d'aide affiché au joueur, effets chiffrés compris (ex. « Inflige 140 % de l'attaque »). */
  description: string;
}

export type EquipSlot = "weapon" | "head" | "body" | "hands" | "feet" | "accessory";
export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";

export interface ItemInstance {
  uid: ItemUid;
  def: ItemDefId;
  name: string;
  kind: "equipment" | "material" | "soul" | "consumable";
  rarity: Rarity;
  quantity: number;
  /** Équipement seulement. */
  slot?: EquipSlot;
  /** Équipement seulement : statistiques de base fixes puis bonus aléatoire, déjà additionnés par stat. */
  stats?: Partial<Record<StatKey, number>>;
  /** Consommables seulement : texte d'aide chiffré (même texte que l'offre de la boutique). */
  description?: string;
}

/**
 * Article de la boutique, envoyé dans `welcome`. La boutique est ouverte partout, vend
 * des consommables contre de la monnaie courante (`SelfState.currency`) et ne rachète rien.
 */
export interface ShopOffer {
  item: ItemDefId;
  name: string;
  /** Texte d'aide chiffré (ex. « Rend 250 PV. Recharge des potions : 10 s »). */
  description: string;
  /** Prix unitaire, en monnaie courante. */
  price: number;
  /** Niveau requis pour utiliser l'objet (l'achat reste libre). */
  minLevel: number;
}

/** Configuration du combat automatique. Exécuté par le serveur. */
export interface AutoCombatConfig {
  /** Compétences dans l'ordre de priorité ; la première disponible est utilisée. */
  skillOrder: SkillId[];
  /** Monstres autorisés : tous ceux de la zone, ou une sélection de types. */
  targets: "all" | MonsterTypeId[];
  /**
   * Potion automatique sous ce pourcentage de PV (1 à 99) ; `null` = jamais.
   * Le serveur boit alors, si la recharge des potions le permet, la potion la plus forte
   * que le joueur possède et peut utiliser.
   */
  potionBelowPct: number | null;
  /**
   * Repos (1 à 99) : sans monstre engagé et sous ce pourcentage de PV, l'auto-combat s'assoit
   * jusqu'à retrouver tous ses PV, puis reprend la chasse ; `null` = jamais. Commun à tous les builds.
   */
  restBelowPct: number | null;
}

/** Quête journalière du joueur. */
export interface DailyQuest {
  id: string;
  monsterType: MonsterTypeId;
  /** Victoires demandées (environ `DAILY_QUESTS.minutes` d'auto-combat). */
  target: number;
  /** Victoires faites (au plus `target`). */
  kills: number;
  /** Vrai une fois la récompense rendue. */
  claimed: boolean;
  reward: { currency: number; xp: number; item: { item: ItemDefId; name: string; rarity: Rarity; quantity: number } };
}

/** État propre au joueur, envoyé à lui seul quand il change. */
export interface SelfState {
  level: number;
  xp: number;
  /** XP nécessaire pour passer au niveau suivant (0 au niveau maximum). */
  xpToNext: number;
  currency: number;
  huntCurrency: number;
  role: Role;
  /** Build actif. `attributes`, `unspentPoints`, `equipment` et `autoCombat.config.skillOrder` sont les siens. */
  build: Build;
  /** Attributs du build actif sans bonus (de `ATTRIBUTE_MIN` à `ATTRIBUTE_MAX`). */
  attributes: Record<Attribute, number>;
  /** Bonus d'attributs de l'équipement et des renforts (affichés « 50 + 7 »). */
  attributeBonus: Record<Attribute, number>;
  /** Stats dérivées, équipement et renforts compris. */
  derived: DerivedStats;
  /**
   * Points d'attributs non dépensés du build actif : `attributePointsAt(level)` moins le coût des attributs.
   * Chaque build a sa propre répartition.
   */
  unspentPoints: number;
  /** Incantation en cours (`until` = fin, temps serveur), `null` = aucune. */
  casting: { skill: SkillId; target: EntityId | null; until: number } | null;
  /** Assis (régénération doublée). */
  sitting: boolean;
  autoCombat: {
    enabled: boolean;
    config: AutoCombatConfig;
    /** Monstre que l'auto-combat attaque ou rejoint en ce moment ; `null` = aucun. */
    target: EntityId | null;
  };
  /** Équipement du build actif. */
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
  /**
   * Objets portés par au moins un autre build mais pas par le build actif, avec ces builds.
   * Ils ne sont pas dans l'inventaire et s'équipent directement (`equip`).
   */
  wornElsewhere: Array<{ item: ItemInstance; builds: Build[] }>;
  /** Fin de recharge par compétence (temps serveur). */
  cooldownsUntil: Record<SkillId, number>;
  /** Fin de la recharge globale (`GLOBAL_COOLDOWN_MS`), temps serveur. */
  globalCooldownUntil: number;
  /**
   * Fin de la recharge commune des potions, temps serveur (0 = prête).
   * Boire une potion ne déclenche pas la recharge globale des compétences.
   */
  itemCooldownUntil: number;
  /** Renforts actifs, déjà inclus dans `stats`. */
  buffs: ActiveBuff[];
  /** Soins sur la durée reçus en cours (un `event` `heal` tous les `EFFECT_TICK_MS`). */
  hots: ActiveHot[];
  /** Vrai tant que le joueur a frappé ou été frappé il y a moins de 5 s (bloque `set_build`). */
  inCombat: boolean;
  /** Progression des paliers de chasse, par type de monstre (absent = aucune victoire). */
  hunts: Record<MonsterTypeId, HuntProgress>;
  /**
   * Quêtes du jour (`DAILY_QUESTS.perDay` au plus) : les types de monstres dont le niveau est le plus
   * proche de celui du joueur, parmi ceux qu'il peut vaincre seul, fixés au premier passage de la journée.
   * Moins de quêtes (aux tout premiers niveaux) : chacune est plus longue, pour le même temps total. Récompense : monnaie 15 × niveau,
   * XP de 10 victoires du monstre, 3 unités de son matériau commun.
   */
  quests: DailyQuest[];
  /** Prochaine remise à zéro des quêtes (minuit, heure de Paris), en ms Unix. */
  questsResetAt: number;
  /** Quêtes du jour prises auprès de la messagère (`quest_take`) : les victoires ne comptent qu'ensuite. */
  questsTaken: boolean;
  /**
   * Automatisation des quêtes en cours : pour la plus faible pas encore rendue, le personnage rejoint
   * la zone du monstre par les portes, le chasse en auto-combat (ce monstre seul, potions selon
   * `potionBelowPct`), revient en ville la rendre à la messagère, puis passe à la suivante ; toutes
   * rendues, il s'arrête en ville. Coupée par un `move` non nul, `move_to`, `use_skill`, `auto_toggle`,
   * `auto_config` (pas par `focus`), et à la remise à zéro de minuit.
   */
  questAuto: boolean;
}

export interface ActiveBuff {
  skill: SkillId;
  /** Montant négatif = affaiblissement. */
  stat: StatKey;
  amount: number;
  /** Fin du renfort, temps serveur. */
  until: number;
}

/** Soin sur la durée actif : lancé par `source` avec `skill`, jusqu'à `until` (temps serveur). */
export interface ActiveHot {
  skill: SkillId;
  source: EntityId;
  until: number;
}

/** Membre d'un groupe. */
export interface PartyMember {
  id: EntityId;
  name: string;
  level: number;
  role: Role;
  build: Build;
  zone: ZoneId;
  hp: number;
  maxHp: number;
}

export interface PartyState {
  /** Identifiant du chef (un des membres). */
  leader: EntityId;
  /** Membres dans l'ordre d'arrivée, soi compris. */
  members: PartyMember[];
}

/** `party` : aux seuls membres de son groupe (hors groupe : `rejected` `no_party`). */
export type ChatChannel = "zone" | "global" | "party";

// ---------------------------------------------------------------------------
// Client -> serveur
// ---------------------------------------------------------------------------

export type ClientMessage =
  | { t: "hello"; protocol: number; name: string; token?: string }
  /**
   * Déplacement manuel. Un `move` = exactement UN tick de déplacement dans `dir`
   * (normalisé par le serveur ; norme > 1,001 refusée). Pendant le déplacement, le client
   * envoie un `move` par tick ; à l'arrêt, un `move` de direction nulle puis plus rien.
   * Le serveur consomme un `move` par tick et par joueur, dans l'ordre des `seq`
   * (file de `LIMITS.moveQueueMax`), et ignore un `seq` inférieur ou égal au dernier reçu.
   * File vide = le joueur ne bouge pas de lui-même. Un `move` reçu pendant la mort est
   * acquitté (`ackSeq`) sans effet. Tant que des `move` non nuls arrivent, le déplacement
   * manuel prend le dessus sur le combat automatique, qui reprend dès l'arrêt.
   */
  | { t: "move"; seq: number; dir: Vec2 }
  /** Aller jusqu'à un point (clic sur la carte) : chemin calculé par le serveur. Annulé par un `move` non nul. */
  | { t: "move_to"; pos: Vec2 }
  /** Utiliser une compétence. Action manuelle : prend le dessus sur l'automatique pour cette action. */
  | { t: "use_skill"; skill: SkillId; target: EntityId | null }
  /** Cible prioritaire du combat automatique (monstre survolé ou cliqué) ; `null` = aucune. */
  | { t: "focus"; target: EntityId | null }
  | { t: "auto_toggle"; enabled: boolean }
  /**
   * Configuration de l'auto-combat : `skillOrder` est enregistré pour le build actif ; `targets`
   * et `potionBelowPct` sont communs à tous les builds.
   */
  | { t: "auto_config"; config: AutoCombatConfig }
  /**
   * Équiper, dans le build actif, un objet de l'inventaire ou porté par un autre build
   * (`SelfState.wornElsewhere`) ; un même objet peut être porté par plusieurs builds.
   * L'objet que le build actif portait à cet emplacement retourne dans l'inventaire s'il n'est plus
   * porté par aucun build (`inventory_full` si l'inventaire est plein). Refus : `invalid_item`.
   */
  | { t: "equip"; item: ItemUid }
  /**
   * Retirer l'objet d'un emplacement du build actif. Il retourne dans l'inventaire s'il n'est plus
   * porté par aucun build. Refus : `invalid_item` (emplacement vide), `inventory_full`.
   */
  | { t: "unequip"; slot: EquipSlot }
  /**
   * Monter un attribut du build actif de `amount` (entier de 1 à 98), au coût `attributeCost` par cran.
   * Refus : `not_enough_points`, `attribute_max` (dépasserait `ATTRIBUTE_MAX`).
   */
  | { t: "raise_attribute"; attribute: Attribute; amount: number }
  /**
   * S'asseoir (régénération doublée) ou se lever. Se déplacer, attaquer, lancer une compétence ou
   * être frappé relève le joueur. Refus : `in_combat` (pour s'asseoir), `dead`.
   */
  | { t: "sit"; sitting: boolean }
  /**
   * Changer de build (et donc de rôle) : gratuit, partout, refusé en combat (`in_combat`).
   * Vide les renforts et soins sur la durée en cours ; les PV sont ramenés au nouveau maximum s'ils le dépassent.
   */
  | { t: "set_build"; build: Build }
  /**
   * Utiliser un consommable de l'inventaire (une unité de la pile).
   * Refus : `invalid_item` (absent ou pas un consommable), `not_unlocked` (niveau requis),
   * `cooldown` (recharge des potions), `dead`.
   */
  | { t: "use_item"; item: ItemUid }
  /**
   * Acheter `quantity` unités d'un article de la boutique (entier de 1 à `LIMITS.buyMax`).
   * Refus : `invalid_item` (pas en boutique), `not_enough_currency`, `inventory_full`, `dead`.
   */
  | { t: "buy"; item: ItemDefId; quantity: number }
  /**
   * Inviter un personnage en ligne, par son nom (toutes zones, casse ignorée). Crée le groupe
   * si l'on n'en a pas. Refus : `player_not_found`, `invalid_target` (soi-même),
   * `already_in_party` (l'invité a un groupe), `party_full`, `not_party_leader`.
   */
  | { t: "party_invite"; name: string }
  /**
   * Répondre à l'invitation de `from` (nom de l'inviteur). Refus : `no_invite` (aucune invitation
   * valable de `from`), `already_in_party`, `party_full`. Refuser n'est jamais rejeté.
   */
  | { t: "party_answer"; from: string; accept: boolean }
  /** Quitter son groupe. Refus : `no_party`. */
  | { t: "party_leave" }
  /** Exclure un membre, par son nom. Refus : `no_party`, `not_party_leader`, `player_not_found` (pas membre). */
  | { t: "party_kick"; name: string }
  /**
   * Déposer `quantity` unités (1 à la taille de la pile) d'un objet de l'inventaire dans le coffre,
   * à `NPC.range` au plus du gardien. Les piles fusionnent ; un objet équipé ne se dépose pas.
   * Refus : `too_far`, `invalid_item`, `storage_full`, `dead`.
   */
  | { t: "storage_deposit"; item: ItemUid; quantity: number }
  /** Reprendre `quantity` unités d'un objet du coffre. Refus : `too_far`, `invalid_item`, `inventory_full`, `dead`. */
  | { t: "storage_withdraw"; item: ItemUid; quantity: number }
  /**
   * Rendre une quête terminée, à `NPC.range` au plus du donneur de quêtes.
   * Refus : `too_far`, `quest_not_done` (inconnue, pas finie ou déjà rendue), `inventory_full`, `dead`.
   */
  | { t: "quest_claim"; quest: string }
  /**
   * Prendre les quêtes du jour, à `NPC.range` au plus de la messagère ; l'automatisation démarre.
   * Refus : `too_far`, `quest_not_done` (toutes déjà rendues), `dead`.
   */
  | { t: "quest_take" }
  /**
   * Relancer (`true`, de n'importe où) ou couper l'automatisation des quêtes.
   * Refus : `quests_not_taken`, `quest_not_done` (plus rien à faire), `dead`.
   */
  | { t: "quest_auto"; enabled: boolean }
  | { t: "chat"; channel: ChatChannel; text: string }
  | { t: "ping"; clientTime: number };

// ---------------------------------------------------------------------------
// Serveur -> client
// ---------------------------------------------------------------------------

export type RejectReason =
  | "out_of_range"
  | "cooldown"
  | "invalid_target"
  | "not_unlocked"
  | "dead"
  | "unreachable"
  | "invalid_item"
  | "not_enough_points"
  | "attribute_max"
  | "inventory_full"
  | "in_combat"
  | "not_enough_currency"
  | "player_not_found"
  | "already_in_party"
  | "party_full"
  | "not_party_leader"
  | "no_invite"
  | "no_party"
  | "too_far"
  | "storage_full"
  | "quest_not_done"
  | "quests_not_taken";

export type ServerMessage =
  | {
      t: "welcome";
      protocol: number;
      you: EntityId;
      /** Jeton à renvoyer dans `hello` pour retrouver son personnage. Un jeton inconnu crée un nouveau personnage. */
      token: string;
      zone: ZoneInfo;
      skills: SkillInfo[];
      self: SelfState;
      inventory: ItemInstance[];
      /** Taille de l'inventaire, en emplacements. */
      inventorySize: number;
      /** Articles de la boutique. */
      shop: ShopOffer[];
      /** Contenu du coffre et sa taille, en emplacements. */
      storage: ItemInstance[];
      storageSize: number;
    }
  /**
   * Instantané complet de la zone. `ackSeq` = `seq` du dernier `move` APPLIQUÉ par un tick
   * avant cet instantané (0 tant qu'aucun). Positions arrondies à 0,001.
   */
  | { t: "snapshot"; tick: number; serverTime: number; ackSeq: number; entities: EntityState[] }
  | { t: "zone_change"; zone: ZoneInfo }
  /** État propre au joueur, complet, à chaque changement. */
  | { t: "self"; self: SelfState }
  /** Inventaire complet, à chaque changement. */
  | { t: "inventory"; items: ItemInstance[] }
  /** Coffre complet, à chaque changement. */
  | { t: "storage"; items: ItemInstance[] }
  /** Quête rendue : récompense déjà appliquée (inventaire, `self`). */
  | { t: "quest_reward"; quest: string; currency: number; xp: number; items: ItemInstance[] }
  /** Butin reçu (déjà ajouté à l'inventaire). `lost` = ce qui n'a pas tenu, inventaire plein. */
  | { t: "loot"; items: ItemInstance[]; from: EntityId; lost?: ItemInstance[] }
  /**
   * Palier de chasse atteint sur `monsterType`, à `kills` victoires du cycle. Récompense déjà
   * appliquée (inventaire, `self`) : objets reçus (`items`, `lost` si l'inventaire est plein),
   * monnaie courante (`currency`) ou de chasse (`huntCurrency`).
   */
  | {
      t: "hunt_reward";
      monsterType: MonsterTypeId;
      kills: number;
      items: ItemInstance[];
      lost?: ItemInstance[];
      currency?: number;
      huntCurrency?: number;
    }
  /** Invitation reçue de `from` (nom), valable `PARTY.inviteTtlMs`. */
  | { t: "party_invite"; from: string }
  /** Invitation envoyée par soi à `name` : refusée, expirée ou devenue caduque. */
  | { t: "party_declined"; name: string }
  /**
   * État complet de son groupe, à chaque changement (membres, chef, niveau, rôle, zone, PV),
   * au plus 4 fois par seconde. `null` = pas (ou plus) de groupe.
   */
  | { t: "party"; party: PartyState | null }
  /** Une intention a été refusée. */
  | { t: "rejected"; action: ClientMessage["t"]; reason: RejectReason }
  | { t: "chat"; channel: ChatChannel; from: string; text: string }
  /** Diffusés à toute la zone, au tick où ils se produisent. */
  /**
   * `skill` = compétence à l'origine ; `item` = potion à l'origine d'un soin (`source` = celui qui l'a bue).
   * Les effets sur la durée et le vol de vie (soin du lanceur, et des joueurs proches pour certaines
   * compétences, d'une part des dégâts infligés) arrivent aussi ainsi, avec leur `skill`.
   */
  | {
      t: "event";
      kind: "damage" | "heal";
      target: EntityId;
      source: EntityId;
      amount: number;
      skill?: SkillId;
      item?: ItemDefId;
      /** Dégâts critiques (ignorent FLEE et DEF). */
      crit?: true;
    }
  /** Attaque ratée (HIT contre FLEE) ou esquive parfaite (`perfect`). */
  | { t: "event"; kind: "miss"; target: EntityId; source: EntityId; skill?: SkillId; perfect?: true }
  /** Début d'une incantation, qui finit à `until` (temps serveur). */
  | { t: "event"; kind: "cast"; source: EntityId; target: EntityId | null; skill: SkillId; until: number }
  | { t: "event"; kind: "skill"; source: EntityId; target: EntityId | null; skill: SkillId }
  | { t: "event"; kind: "death"; target: EntityId; source?: EntityId }
  | { t: "event"; kind: "respawn"; target: EntityId }
  | { t: "event"; kind: "level_up"; target: EntityId; level: number }
  | { t: "pong"; clientTime: number; serverTime: number }
  | {
      t: "error";
      code: "protocol_mismatch" | "bad_message" | "rate_limited" | "server_full";
      message: string;
      /** Délai conseillé avant de réessayer (`rate_limited`, `server_full`). */
      retryAfterMs?: number;
    };
