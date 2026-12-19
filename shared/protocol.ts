/**
 * Contrat de protocole client <-> serveur — version 2.25 (`PROTOCOL_VERSION` 27).
 *
 * Nouveautés de la 2.25 : les six compétences retirées de Ragnarok reviennent, sans PM (choix de Gauthier,
 * 18/12/2026). Turn Undead (Priest), Spell Breaker et Magic Rod (Sage), Safety Wall et Fire Wall (Mage), Land
 * Protector (Sage). Safety Wall, Fire Wall et Land Protector posent de vraies zones au sol (`EntityKind` `"ground"`,
 * `EntityState.ground`, `GroundType`). Spell Breaker interrompt l'incantation d'un monstre (événement
 * `cast_cancel`). Magic Rod annule la prochaine compétence à incantation d'un monstre qui vise le lanceur et rend en
 * PV 20 % par niveau des dégâts évités (événement `blocked`).
 * Le Thief et le Rogue (Vargr) perdent l'arc, le Rogue aussi Tir du hors-la-loi (Double Strafe) : son build archer
 * est retiré (19/12/2026).
 *
 * Nouveautés de la 2.24 : propositions tirées de Ragnarok 3 (choix de Gauthier, 19/12/2026).
 * - Heure de bonus (façon Battle Manual + Bubble Gum) : `BONUS_HOUR.durationMs` par jour, remis à zéro à
 *   `BONUS_HOUR.resetHour` h (heure de Paris), allumée et mise en pause par le joueur (`bonus_toggle`), consommée
 *   seulement allumée et connecté (`SelfState.bonus`). Allumée : XP de base et de métier des monstres, chances de
 *   chute des composants de forge et des âmes × `BONUS_HOUR.multiplier`. Ni l'équipement, ni les quêtes.
 * - Failles (`RIFT`) : toutes les `RIFT.intervalMs`, une faille s'ouvre à un endroit au hasard d'une zone de chasse
 *   tirée au hasard, annoncée à tous (`rift`). `RIFT.waves` vagues de `RIFT.perWave` monstres de la zone
 *   (`EntityState.rift`), `RIFT.durationMs` au plus. Fermée à temps : chaque participant (un coup porté sur un
 *   monstre de la faille) reçoit `rift_reward`. Réglage d'auto-combat `AutoCombatConfig.joinRifts`.
 * - Boss (`BOSS_BONUS`) : récompense de participation, de premier coup (une fois par jour et par joueur) et de
 *   dernier coup (`boss_bonus`), en plus de la récompense MVP qui ne change pas.
 * - Build conseillé : barres types par évolution (`welcome.referenceBuilds`), appliquées par
 *   `apply_reference_build` (points libres seulement, barres remplies).
 * - Automatismes : riposte (`AutoCombatConfig.retaliate`) et Plume de Huginn (Fly Wing) automatique
 *   (`AutoCombatConfig.flyWingAfterSec`, `FLY_WING_AUTO`), objet `FLY_WING_ITEM` vendu en boutique (`use_item`
 *   le téléporte au hasard dans la zone, hors ville, sinon refus `conditions`).
 *
 * Nouveautés de la 2.23 : armes de Ragnarok pour toutes les classes (choix de Gauthier, 18/12/2026). Trois types
 * d'armes en plus (`sword_2h` épée à deux mains, `spear_2h` lance à deux mains, `knuckle` gantelets de combat) ;
 * `JOB_WEAPONS` reprend les listes de Ragnarok pre-renewal (fouet et danseuse écartés pour le moment). La Valkyrie
 * se bat aux poings, à la masse et au bâton comme le Moine. La Lame d'ombre manie une vraie arme en main gauche
 * (`DUAL_WIELD`) : `equip.offhand` la place dans l'emplacement `shield`, chaque main frappe à l'attaque normale
 * (pertes réduites par les maîtrises de main droite et de main gauche), et `DerivedStats.offhandAtk` donne l'ATK
 * de l'arme de la main gauche.
 *
 * Nouveautés de la 2.22 : vrais pièges au sol du Chasseur, comme dans Ragnarok (choix de Gauthier, 18/12/2026).
 * Une compétence de piège (`SkillInfo.trap`) ne frappe plus sa cible : elle pose un piège au sol entre le lanceur et
 * le monstre visé (sur le chemin qu'il prend pour venir), visible de tous (`EntityKind` `"trap"`, `owner`,
 * `trapSkill`). Le premier monstre qui passe dessus le déclenche : l'effet de la compétence part alors du piège
 * (sur ce monstre, ou en zone autour du piège). Gratuits (seule la recharge compte), `TRAPS.maxPerPlayer` au plus
 * au sol par joueur (un nouveau remplace le plus ancien), disparus après `TRAPS.lifetimeMs`. En auto-combat, le
 * piège est posé sur le chemin du monstre qui arrive sur le joueur.
 *
 * Nouveautés de la 2.21 : homoncule de l'Alchimiste, complet comme dans Ragnarok (choix de Gauthier, 18/12/2026).
 * Quatre espèces (`HomunSpecies`), choisies par `homun_create` (en changer = repartir du niveau 1) ; appelé et
 * renvoyé par la compétence Appel de l'homoncule, ramené à la vie par Résurrection de l'homoncule (l'auto-combat
 * la lance seul). Il a ses PV, son niveau et son XP (`HOMUNCULUS.xpSharePct` % de l'XP de base de son maître en
 * plus), sa faim (il mange seul l'aliment de son espèce, acheté en boutique ; affamé, il perd de l'intimité, sans
 * jamais s'enfuir) et son intimité (perte à chaque mort). Points de compétence répartis à la main (`homun_learn`),
 * compétences lancées seules par l'homoncule (`welcome.homunSkills`). Évolution (`homun_evolve`) à l'intimité
 * `HOMUNCULUS.evolveIntimacy` avec une Pierre d'éveil (recette : un composant de chaque boss). Visible comme
 * compagnon (`companionType` `"homunculus"`, `EntityState.homun`), les monstres peuvent le frapper ;
 * état complet dans `SelfState.homun`. Le golem d'argile disparaît.
 *
 * Nouveautés de la 2.20 : un personnage, une classe (choix de Gauthier, 18/12/2026). La classe de départ est
 * choisie à la création ; l'évolution, prise au métier `MAX_JOB_LEVEL` (`evolve`), est définitive : plus de
 * retour à la classe de départ ni de passage à l'autre évolution. `set_job` disparaît. À la place, chaque
 * personnage a `BUILD_SLOTS` builds enregistrés (`SelfState.build`, `set_build`) : attributs, compétences,
 * barre d'auto-combat, liste de soutien et équipement propres. Un build se refait à volonté : remise à zéro des
 * attributs (`reset_attributes`, nouvelle) et des compétences (`reset_skills`), gratuites, partout, hors combat.
 * `SelfState.wornElsewhere` désigne les autres builds (`builds`) au lieu des autres classes (`jobs`).
 * Les personnages d'avant sont effacés (migration serveur 12), les comptes restent.
 *
 * Nouveautés de la 2.19 : potions de renfort de l'alchimiste (choix de Gauthier, 18/12/2026). Certaines recettes
 * donnent un consommable et exigent une compétence de la classe active (`Recipe.requires`, compétence
 * Préparation de l'Alchimiste ; refus `not_unlocked`) ; leur chance ne dépend que du personnage (ni éclats ni
 * élément). Potions de vitesse d'attaque et huiles d'arme (élément de l'arme) : renforts longs venus d'un objet
 * (`ActiveBuff.item`, `skill` alors absent), une seule potion de vitesse et une seule huile à la fois (la nouvelle
 * remplace l'ancienne), cumulables avec les renforts des compétences, sans recharge de potion, perdues à la mort.
 * Avec Lancer de potion, on les lance sur un autre joueur à `POTION_THROW_RANGE` tuiles (`use_item.target`). En auto,
 * `AutoCombatConfig.buffPotions` reboit la meilleure potion de vitesse du sac quand la sienne a expiré.
 *
 * Nouveautés de la 2.17 : échoppe de joueur façon Vending de Ragnarok, ouverte à tous (choix de Gauthier,
 * 18/12/2026). On la monte partout hors combat (`vend_open`, `VENDING`, refus `too_close`), assis, sans rien
 * faire d'autre (refus `vending`) ; les autres la voient (`EntityState.vending`), l'ouvrent à côté du vendeur
 * (`vend_browse` → `vend_shop`) et achètent (`vend_buy`), sans taxe. Elle reste ouverte hors ligne
 * (`EntityState.offline`), le vendeur reste attaquable et sa mort la ferme (`vend_closed`). Ventes vues par
 * le vendeur (`vend_sold`, `SelfState.vending`). Pas de liste des échoppes ni d'achat à distance.
 *
 * Nouveautés de la 2.16 : marchand personnalisé (choix de Gauthier, 18/12/2026). Chariot : deuxième sac du
 * marchand et de ses évolutions, ouvert par la compétence Chariot (`SelfState.cartSize`, 0 = pas de chariot),
 * contenu dans `welcome.cart` puis le message `cart`, rangé et sorti par `cart_put` et `cart_take` (hors combat,
 * refus `cart_full`), dessiné derrière le joueur (`EntityState.cart`). Marchand, Forgeron et Alchimiste ne portent
 * plus que haches et masses (`JOB_WEAPONS`). Classement des forgerons (`FORGE_RANKING`, `forge_ranking`) : les
 * armes forgées portent toujours le nom de leur forgeron (`WeaponInfo.crafter`) et gagnent de l'ATK tant qu'il
 * est parmi les meilleurs. Le Forgeron raffine plus sûrement (`SMITH_SAFE_REFINE_BONUS`).
 *
 * Nouveautés de la 2.15 : les potions de PV soignent sur la durée (une minute, un `event` `heal` avec `item`
 * tous les `EFFECT_TICK_MS`) au lieu d'un coup, +2 % par point de VIT comme dans Ragnarok. Le soin en cours apparaît dans `SelfState.hots` :
 * `ActiveHot.item` (potion à l'origine), `ActiveHot.skill` devient facultatif. Une seule potion de PV à la
 * fois : `use_item` d'une potion de PV est refusé (`cooldown`) tant que ce soin agit, et la potion automatique
 * attend sa fin. Les potions d'état restent immédiates, soumises à la seule recharge commune.
 *
 * Nouveautés de la 2.14 : comptes Google obligatoires. Le compte se gère par l'API HTTP `/api` du serveur
 * (hors de ce contrat, voir `server/src/accounts.ts`), qui délivre un jeton de jeu par personnage.
 * `hello.token` doit être ce jeton ; sans jeton valide, le serveur répond `error` `unauthorized` puis
 * ferme avec `CLOSE_CODES.unauthorized` (4007) : revenir à l'écran de connexion. `hello.name` et
 * `hello.job` sont ignorés (le personnage est créé par l'API). Le mode invité d'avant (jeton inconnu =
 * nouveau personnage) n'existe plus que sur un serveur de test.
 *
 * Nouveautés de la 2.13 : un boss par zone façon MVP de Ragnarok (`MonsterTypeInfo.mvp`), ses serviteurs
 * (`MonsterTypeInfo.escort`, `EntityState.escortOf`), état des boss et tombe (`BossStatus`, `ZoneInfo.bosses`,
 * message `boss_status`), récompense collaborative (`mvp` à toute la zone, `mvp_reward` au MVP), réglage boss
 * de l'auto-combat (`AutoCombatConfig.bosses`), équipement en panne (`SelfState.broken`), nouvelles
 * compétences de monstre (`MONSTER_SKILL_NAMES`).
 *
 * Nouveautés de la 2.12 : effets d'état de Ragnarok pre-renewal (`StatusAilment`, `STATUS_AILMENTS`,
 * `AILMENT_BASE_MS`, `CURABLE_AILMENTS`), états actifs des joueurs et des monstres (`EntityState.ailments`,
 * `ActiveAilment`), événement `ailment` (début et fin), dégâts d'un état (`damage.ailment`), soin automatique
 * des états par potion (`AutoCombatConfig.cureAilments`), refus `incapacitated` et `silenced`. Les compétences
 * de monstres et les âmes qui infligent ou protègent d'un état passent par ces identifiants.
 *
 * Nouveautés de la 2.11 : classes et arbres de compétences façon Ragnarok 3. Six classes de départ
 * (`BaseClass`), deux évolutions chacune (`Evolution`, `EVOLUTION_BASE`), `Job` qui remplace `Role` et
 * `Build` (`set_job` remplace `set_build`, `evolve`, `hello.job`, refus `wrong_job` qui remplace
 * `wrong_build`). Niveau de métier 1 à `MAX_JOB_LEVEL` gagné par l'XP de métier (`jobXpToNext`,
 * `SelfState.jobLevel`, `jobXp`, `jobs`, événement `job_level_up`), 1 point de compétence par niveau.
 * Compétences à niveaux et prérequis (`SkillInfo.tree`, `maxLevel`, `requires`, `levels`, cible `passive`),
 * apprentissage (`learn_skill`, `reset_skills`, `SelfState.skills`, refus `invalid_skill`, `skill_max`,
 * `requirements`). Barre de `AUTO_SKILL_SLOTS` compétences, la seule d'où l'on lance une compétence, à la
 * main comme en auto (refus `not_on_bar`), liste de soutien (`AutoCombatConfig.supportOrder`,
 * `SUPPORT_SKILL_SLOTS`, `SkillInfo.support`, `use_support`) relancée seule par l'auto-combat quand un renfort
 * expire, zone de chasse (`AutoCombatConfig.hunt`). Compagnons (`EntityKind` `"companion"`, `owner`, `companionType`), plumes
 * (`EntityState.spheres`), coups bloqués (événement `blocked`), affaiblissement de vitesse des monstres.
 * Nouveaux types d'armes (`dagger`, `katar`, `instrument`, `book`, `axe_1h`), `JOB_WEAPONS` remplace
 * `BUILD_WEAPONS`, `EquipInfo.jobs` remplace `builds`. `GLOBAL_COOLDOWN_MS` laisse la place au délai
 * après lancer de chaque compétence (`SkillLevelInfo.afterCastMs`).
 *
 * Nouveautés de la 2.10 : nature des obstacles dans la grille de zone (`ZoneInfo.tiles`, `TILE`),
 * pour que le client place arbres, rochers et eau. Rétrocompatible : toute valeur ≠ 0 reste un obstacle.
 *
 * Nouveautés de la 2.9 : itémisation de Ragnarok pre-renewal. Dix emplacements (`EquipSlot`,
 * `EquipLocation`), objets fixes réservés par build avec niveau requis (`EquipInfo`, refus `wrong_build`),
 * types et niveaux d'armes (`WeaponType`, `BUILD_WEAPONS`, `TWO_HANDED`, taille `SIZE_MODIFIER`, élément de
 * forge `WeaponInfo.element` et `FORGE_ELEMENT_STONES`), raffinage +1 à +10 avec casse
 * (`refine`, `REFINE`, `refine_result`, annonces `announce`), âmes enchâssées (`insert_soul`, `SoulInfo`),
 * fabrication par le menu (`craft`, `Recipe`, `welcome.recipes`, `craft_result`), affixes de forge
 * (`forge_affix`, `EquipInfo.affixes`, `affix_result`), recyclage (`salvage`, `ItemInstance.value`,
 * `salvage_result`), refus `not_enough_materials`. Les monstres ne lâchent plus que des composants,
 * des âmes et, très rarement, des équipements à emplacements d'âme.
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

export const PROTOCOL_VERSION = 27;

/**
 * Heure de bonus (2.24) : `durationMs` par jour, remise à zéro chaque jour à `resetHour` h, heure de Paris (le temps
 * non consommé est perdu). `multiplier` : XP de base et de métier des monstres, chances de chute des composants
 * de forge et des âmes.
 */
export const BONUS_HOUR = { durationMs: 3_600_000, resetHour: 3, multiplier: 2 } as const;

/**
 * Failles (2.24) : une toutes les `intervalMs` (la première `firstDelayMs` après le démarrage du serveur), dans une
 * zone de chasse tirée au hasard. `waves` vagues de `perWave` monstres de la zone, apparus à `radius` tuiles au plus
 * de la faille ; une vague arrive quand la précédente est vaincue. Fermée à temps (avant `durationMs`) : chaque
 * participant reçoit `rewardComponents` composants de forge de la zone et l'XP de `rewardKillsXp` victoires de
 * monstres de la zone (moyenne des types de la zone, facteur de niveau compris). Temps écoulé : rien, les monstres
 * restants disparaissent.
 */
export const RIFT = {
  intervalMs: 2 * 3_600_000,
  firstDelayMs: 10 * 60_000,
  durationMs: 10 * 60_000,
  waves: 3,
  perWave: 10,
  radius: 4,
  rewardComponents: 3,
  rewardKillsXp: 20,
} as const;

/**
 * Récompenses de boss en plus du MVP (2.24). Participation : tout joueur qui a infligé au moins
 * `participationPct` % des PV max du boss reçoit `participationComponents` composants de forge de la zone.
 * Premier coup (une fois par jour et par joueur, remise à zéro avec l'heure de bonus) et dernier coup :
 * `firstHitXpPct` / `lastHitXpPct` % de l'XP MVP du boss (facteur de niveau compris).
 */
export const BOSS_BONUS = { participationPct: 1, participationComponents: 2, firstHitXpPct: 10, lastHitXpPct: 10 } as const;

/** Plume de Huginn (2.24, Fly Wing de Ragnarok) : téléporte au hasard dans la zone actuelle (pas en ville). */
export const FLY_WING_ITEM: ItemDefId = "huginn_feather";

/**
 * Plume de Huginn automatique (2.24) : bornes du réglage `AutoCombatConfig.flyWingAfterSec` (`min` à `max`, `default`
 * proposé par le client) ; « aucun monstre » = aucune cible de l'auto-combat à `sightTiles` tuiles ou moins.
 */
export const FLY_WING_AUTO = { min: 5, max: 60, default: 10, sightTiles: 10 } as const;


/**
 * Pièges au sol (2.22) : au plus `maxPerPlayer` par joueur, durée de vie `lifetimeMs`, déclenchés par un monstre à
 * moins de `triggerRadius` tuiles ; posés à `distanceFromTarget` tuiles du monstre visé, vers le lanceur (sans
 * dépasser la portée de la compétence).
 */
export const TRAPS = { maxPerPlayer: 3, lifetimeMs: 60_000, triggerRadius: 0.7, distanceFromTarget: 1.5 } as const;

/** Espèces d'homoncule (2.21) : soigneur (Lif), tank (Amistr), attaque rapide (Filir), mage (Vanilmirth). */
export const HOMUN_SPECIES = ["eir", "mokkur", "hrafn", "glod"] as const;
export type HomunSpecies = (typeof HOMUN_SPECIES)[number];

/** Règles de l'homoncule (2.21). Intimité de 0 à `intimacyMax`, faim de 0 à `hungerMax`. */
export const HOMUNCULUS = {
  /** Noms de l'espèce : forme de base, forme évoluée. */
  names: {
    eir: ["Eirling", "Eirvættr"],
    mokkur: ["Mökkurkálfi", "Leirjötunn"],
    hrafn: ["Hrafnling", "Hrafnstormr"],
    glod: ["Glóðling", "Surtling"],
  } as Record<HomunSpecies, readonly [string, string]>,
  /** Aliment de chaque espèce (boutique). */
  food: { eir: "honeycomb", mokkur: "clay_loaf", hrafn: "rowan_berries", glod: "peat_ember" } as Record<HomunSpecies, ItemDefId>,
  maxLevel: 99,
  /** Part de l'XP de base gagnée par le maître que l'homoncule reçoit en plus, en %. */
  xpSharePct: 10,
  hungerMax: 100,
  /** Faim perdue par minute de jeu (Ragnarok : 1 par minute). */
  hungerPerMinute: 1,
  /** Il mange seul (un aliment du sac) quand sa faim tombe à ce seuil ou en dessous. */
  feedBelow: 25,
  /** Faim rendue par un aliment. */
  feedAmount: 50,
  intimacyMax: 1000,
  /** Intimité d'un homoncule nouveau-né. */
  intimacyStart: 250,
  /** Intimité gagnée à chaque repas. */
  intimacyPerFeed: 20,
  /** Intimité perdue par minute à faim 0 (sans aliment dans le sac). */
  intimacyStarvingPerMinute: 5,
  /** Intimité perdue à chaque mort. */
  intimacyPerDeath: 50,
  /** Intimité exigée pour évoluer (et pour l'ultime). */
  evolveIntimacy: 910,
  /** Objet consommé par l'évolution. */
  evolveItem: "awakening_stone" as ItemDefId,
  /** Un point de compétence tous les `skillPointEvery` niveaux (Ragnarok). */
  skillPointEvery: 3,
  /** Distance au-delà de laquelle il rejoint son maître d'un bond, en tuiles. */
  leash: 12,
} as const;

/** Portée du lancer d'une potion de renfort sur un autre joueur (2.19, Lancer de potion), en tuiles. */
export const POTION_THROW_RANGE = 6;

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
 * Contrat 2.11 : `delayPct` réduction du délai après lancer, en % ; `moveSpeedPct` vitesse des déplacements
 * automatiques (auto-combat, `move_to`), en % ; `damageReductionPct` dégâts reçus en moins, en % ;
 * `rangedReductionPct` dégâts reçus des attaques à distance en moins, en % ; `reflectPct` part des dégâts de
 * mêlée renvoyée à l'attaquant, en % ; `blockPct` chance de bloquer une attaque (bouclier porté), en %.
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
  | "healPct"
  | "delayPct"
  | "moveSpeedPct"
  | "damageReductionPct"
  | "rangedReductionPct"
  | "reflectPct"
  | "blockPct";

/** Ce qu'un bonus (objet, renfort) peut augmenter. */
export type StatKey = Attribute | DerivedStat;

/** Stats dérivées d'un personnage, bonus et renforts compris. */
export interface DerivedStats {
  maxHp: number;
  /** ATK de statut (FOR, DEX, CHA, bonus) et ATK d'arme, affichées « atk + weaponAtk ». */
  atk: number;
  weaponAtk: number;
  /** ATK de l'arme portée en main gauche (2.23, `DUAL_WIELD`), absente sans arme en main gauche. */
  offhandAtk?: number;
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
  /** Contrat 2.11 : voir `DerivedStat` (0 par défaut). */
  delayPct: number;
  moveSpeedPct: number;
  damageReductionPct: number;
  rangedReductionPct: number;
  reflectPct: number;
  blockPct: number;
}

/**
 * Régénération naturelle (Ragnarok) : toutes les `intervalMs` debout (`sittingIntervalMs` assis),
 * `VIT / 5 + PV max / 200` PV, au moins 1, même en combat, sauf mort.
 */
export const REGEN = { intervalMs: 6000, sittingIntervalMs: 3000 } as const;

/** Intervalle des effets sur la durée (dégâts et soins), en ms. Le premier effet tombe un intervalle après le lancer. */
export const EFFECT_TICK_MS = 1000;

/**
 * Délai après lancer par défaut d'une compétence (hors attaque normale), en ms : aucune autre compétence
 * du lanceur avant sa fin. Chaque niveau de compétence peut en fixer un autre (`SkillLevelInfo.afterCastMs`).
 */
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
  // Boss et serviteurs (contrat 2.13)
  mob_summon: "Appel des serviteurs",
  mob_call: "Ralliement",
  mob_teleport: "Téléportation",
  mob_heal: "Soin",
  mob_power_up: "Puissance",
  mob_agi_up: "Célérité",
  mob_two_hand_quicken: "Frénésie",
  mob_auto_guard: "Garde automatique",
  mob_decrease_agi: "Lenteur",
  mob_weapon_break: "Brise-arme",
  mob_armor_break: "Brise-armure",
  mob_fireball: "Boule de feu",
  mob_magnum_break: "Explosion de braise",
  mob_demonstration: "Feu grégeois",
  mob_bleeding: "Griffure sanglante",
  mob_storm_gust: "Tempête de givre",
  mob_wide_freeze: "Souffle glacé",
  mob_thunderstorm: "Orage",
  mob_spiral_pierce: "Lance spirale",
  mob_ground_attack: "Choc tellurique",
  mob_guided_attack: "Frappe sûre",
  mob_smoking: "Fumée",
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

/**
 * Échoppe de joueur (2.17). Jusqu'à `slots` lignes (objets distincts de l'inventaire, quantité de 1 à la
 * taille de la pile, prix unitaire de 1 à `priceMax` en monnaie courante), titre de 1 à `titleMax` caractères
 * (mêmes règles que le chat). Achat à `range` tuiles au plus du vendeur, même zone. Ouverture refusée
 * (`too_close`) à moins de `clearance` tuiles d'un PNJ, d'une porte ou d'une autre échoppe.
 */
export const VENDING = {
  slots: 12,
  titleMax: 30,
  priceMax: 1_000_000_000,
  range: 5,
  clearance: 3,
  /** Nombre de ventes gardées dans `VendingState.sales`. */
  salesMax: 50,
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
  /** Jeton de jeu absent, inconnu ou expiré (contrat 2.14) : ne pas se reconnecter, revenir à la connexion au compte. */
  unauthorized: 4007,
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
/** `companion` : créature invoquée par un joueur (`owner`), qui le suit et combat avec lui. */
/** `trap` (2.22) : piège posé au sol par un joueur. `ground` (2.25) : zone au sol (Safety Wall, Fire Wall, Land Protector). */
export type EntityKind = "player" | "monster" | "npc" | "gate" | "companion" | "trap" | "ground";

/**
 * Zones au sol (2.25, comme dans Ragnarok) : `safety_wall` bloque les coups de mêlée des monstres sur les joueurs
 * qui s'y tiennent (un nombre de coups), `fire_wall` (une case d'un mur de trois) frappe en feu et repousse les
 * monstres qui la traversent (un nombre de coups), `land_protector` empêche les monstres de lancer leurs
 * compétences dans la zone, efface les pièges et les autres zones au sol qu'elle couvre et empêche d'en poser.
 */
export type GroundType = "safety_wall" | "fire_wall" | "land_protector";

/** Rôle d'un PNJ : `storage` = gardien du coffre ; `quests` = donneur des quêtes journalières. */
export type NpcRole = "storage" | "quests";

/**
 * Classes de départ (Ragnarok 3), affichées Gardien, Archer, Mage, Soutien, Voleur, Marchand.
 * Choisie à la création (`hello.job`) ; chacune évolue vers deux classes (`EVOLUTION_BASE`).
 */
export type BaseClass = "guardian" | "archer" | "mage" | "support" | "thief" | "merchant";
export const BASE_CLASSES: readonly BaseClass[] = ["guardian", "archer", "mage", "support", "thief", "merchant"];

/**
 * Évolutions : `bulwark` Rempart, `thunder` Fils du tonnerre (gardien) ; `hunter` Chasseur d'Ullr, `skald` Skald
 * (archer) ; `runecaster` Runiste, `vitki` Vitki (mage) ; `volva` Völva, `valkyrie` Valkyrie (soutien) ;
 * `shadowblade` Ombrelame, `vargr` Vargr (voleur) ; `smith` Forgeron, `alchemist` Alchimiste (marchand).
 */
export type Evolution =
  | "bulwark"
  | "thunder"
  | "hunter"
  | "skald"
  | "runecaster"
  | "vitki"
  | "volva"
  | "valkyrie"
  | "shadowblade"
  | "vargr"
  | "smith"
  | "alchemist";

/** Classe de départ de chaque évolution. */
export const EVOLUTION_BASE: Record<Evolution, BaseClass> = {
  bulwark: "guardian",
  thunder: "guardian",
  hunter: "archer",
  skald: "archer",
  runecaster: "mage",
  vitki: "mage",
  volva: "support",
  valkyrie: "support",
  shadowblade: "thief",
  vargr: "thief",
  smith: "merchant",
  alchemist: "merchant",
};
export const EVOLUTIONS: readonly Evolution[] = Object.keys(EVOLUTION_BASE) as Evolution[];

/**
 * Classe jouable : une classe de départ, ou une évolution (qui garde l'arbre de sa classe de départ).
 * 2.20 : un personnage n'a qu'une classe, celle de départ choisie à la création, puis l'évolution qu'il prend
 * (définitive). Ses `BUILD_SLOTS` builds sont des préréglages complets de cette classe : attributs, compétences
 * apprises, ordre d'auto-combat, équipement. Tous partagent le niveau de base et de métier, les XP,
 * l'inventaire, les monnaies, les cibles d'auto-combat, la zone de chasse et les seuils de potion et de repos.
 */
export type Job = BaseClass | Evolution;
export const JOBS: readonly Job[] = [...BASE_CLASSES, ...EVOLUTIONS];

/** Classe de départ d'une classe (elle-même pour une classe de départ). */
export function baseClassOf(job: Job): BaseClass {
  return (EVOLUTION_BASE as Record<string, BaseClass>)[job] ?? (job as BaseClass);
}

/** Vrai pour une évolution. */
export function isEvolution(job: Job): job is Evolution {
  return job in EVOLUTION_BASE;
}

/**
 * Niveau de métier maximal de chaque classe. Chaque niveau gagné donne 1 point de compétence (40 au total
 * par arbre). Une classe de départ au métier `MAX_JOB_LEVEL` débloque ses deux évolutions (`evolve`), à partir du
 * niveau de base `EVOLUTION_MIN_LEVEL`.
 */
export const MAX_JOB_LEVEL = 41;

/**
 * Nombre de builds enregistrés par personnage (2.20), numérotés de 0 à `BUILD_SLOTS - 1` (affichés 1 à 3).
 * Un nouveau personnage, comme une évolution, garde dans chaque build ses attributs, son équipement encore
 * portable et l'arbre de départ ; l'arbre de l'évolution part vide.
 */
export const BUILD_SLOTS = 3;

/** Niveau de base minimal pour évoluer, en plus du métier `MAX_JOB_LEVEL` de la classe de départ (choix de Gauthier, 18/12/2026). */
export const EVOLUTION_MIN_LEVEL = 20;

/** XP de métier des classes de départ, du métier 1 au 40 (table de 1re classe de Ragnarok). */
const JOB_EXP_BASE: readonly number[] = [
  30, 43, 58, 76, 116, 180, 220, 272, 336, 520, 604, 699, 802, 948, 1125, 1668, 1937, 2226, 3040, 3988,
  5564, 6272, 7021, 9114, 11473, 15290, 16891, 18570, 23229, 28359, 36478, 39716, 43088, 52417, 62495, 78160,
  84175, 90404, 107611, 125915,
];
/** XP de métier des évolutions, du métier 1 au 40 (table de 2e classe de Ragnarok). */
const JOB_EXP_EVOLUTION: readonly number[] = [
  144, 184, 284, 348, 603, 887, 1096, 1598, 2540, 3676, 4290, 4946, 6679, 9492, 12770, 14344, 16005, 20642,
  27434, 35108, 38577, 42206, 52708, 66971, 82688, 89544, 96669, 117821, 144921, 174201, 186677, 199584,
  238617, 286366, 337147, 358435, 380376, 447685, 526989, 610246,
];

/** XP de métier pour passer du métier `jobLevel` au suivant (0 au métier maximal). */
export function jobXpToNext(job: Job, jobLevel: number): number {
  if (jobLevel < 1 || jobLevel >= MAX_JOB_LEVEL) return 0;
  return (isEvolution(job) ? JOB_EXP_EVOLUTION : JOB_EXP_BASE)[jobLevel - 1]!;
}

/**
 * Emplacements de la barre de compétences (`AutoCombatConfig.skillOrder`) : la seule barre d'où l'on lance une
 * compétence, à la main comme en automatique (comme Ragnarok 3). Les renforts n'y vont pas : ils vont dans la
 * liste de soutien.
 */
export const AUTO_SKILL_SLOTS = 5;

/** Renforts au plus dans la liste de soutien (`AutoCombatConfig.supportOrder`), lancée par `use_support`. */
export const SUPPORT_SKILL_SLOTS = 5;

/**
 * Attaque normale : compétence connue de toutes les classes, sans point (`SkillInfo.basic`), lancée par
 * l'auto-combat quand aucune compétence de l'ordre n'est prête. Elle n'occupe pas d'emplacement.
 */
export const BASIC_ATTACK: SkillId = "attack";

/** Types de compagnon (`EntityState.companionType`) : golem d'argile et plante carnivore de l'Alchimiste. */
export type CompanionType = "carnivorous_sprout" | "homunculus";

/**
 * Effets d'état (contrat 2.12), repris de Ragnarok pre-renewal. Chances et durées réduites par les attributs de la
 * cible (formules dans le serveur) ; les monstres boss sont insensibles à tous, les morts-vivants (race ou élément)
 * au gel et à la pétrification. Un état déjà actif ne se recharge pas.
 * - `poison` : perd 1,5 % des PV max + 2 par seconde (monstre : 0,5 %), jusqu'à 25 % des PV ; pas de régénération ;
 *   DEF douce −25 % (monstre : DEF dure aussi).
 * - `stun` : ni déplacement, ni attaque, ni compétence, ni potion ; touché à coup sûr.
 * - `freeze` : comme `stun` ; DEF dure ÷ 2, MDEF + 25 %, élément Eau 1 ; cesse au premier dégât.
 * - `stone` : comme `freeze`, élément Terre 1 ; perd 1 % des PV toutes les 5 s jusqu'à 25 %.
 * - `sleep` : comme `stun` ; chance de critique contre lui doublée ; cesse au premier dégât.
 * - `curse` : CHA à 0, ATK − 25 %, déplacement à demi-vitesse au plus.
 * - `silence` : aucune compétence (attaque normale et potions permises).
 * - `blind` : HIT et FLEE − 25 %.
 * - `confusion` : chaque seconde, une chance sur deux que les déplacements (manuels comme automatiques) partent
 *   dans une direction au hasard pendant la seconde suivante ; attaques et compétences permises.
 * - `bleeding` : perd 200 à 799 PV toutes les 10 s, sans jamais descendre sous 1 PV ; pas de régénération.
 * - `root` : immobilisé (Piège à entraves), peut attaquer et lancer des compétences.
 */
export type StatusAilment =
  | "poison"
  | "stun"
  | "freeze"
  | "stone"
  | "sleep"
  | "curse"
  | "silence"
  | "blind"
  | "confusion"
  | "bleeding"
  | "root";

export const STATUS_AILMENTS: readonly StatusAilment[] = [
  "poison", "stun", "freeze", "stone", "sleep", "curse", "silence", "blind", "confusion", "bleeding", "root",
];

/** Durée de base de chaque état infligé par un monstre ou une âme (Ragnarok), en ms, avant réduction. */
export const AILMENT_BASE_MS: Record<StatusAilment, number> = {
  poison: 60_000,
  stun: 5000,
  freeze: 12_000,
  stone: 20_000,
  sleep: 30_000,
  curse: 30_000,
  silence: 30_000,
  blind: 30_000,
  confusion: 30_000,
  bleeding: 120_000,
  root: 5000,
};

/** États qu'une potion peut soigner (les autres passent seuls ou cessent sous les coups). */
export const CURABLE_AILMENTS: readonly StatusAilment[] = ["poison", "silence", "blind", "confusion", "curse"];

/** État actif sur une entité : fin (temps serveur) et responsable (absent = inconnu ou parti). */
export interface ActiveAilment {
  ailment: StatusAilment;
  until: number;
  source?: EntityId;
}

/**
 * Affaiblissement d'un monstre : `stat` réduite de `pct` % jusqu'à `until` (temps serveur). `speed` : vitesse de
 * déplacement et d'attaque (les immunités au ralentissement, 2.9, ne valent que pour les joueurs).
 */
export interface MonsterDebuff {
  skill: SkillId;
  stat: "attack" | "defense" | "speed";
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
  /** Joueurs seulement : classe active. */
  job?: Job;
  /** Joueurs seulement : plumes de cygne de la Valkyrie (absent = aucune). */
  spheres?: number;
  /** Compagnons et pièges (2.22) : joueur qui l'a invoqué ou posé ; type du compagnon. */
  owner?: EntityId;
  companionType?: CompanionType;
  /** Homoncule seulement (2.21) : espèce et forme. */
  homun?: { species: HomunSpecies; evolved: boolean };
  /** Pièges seulement (2.22) : compétence qui l'a posé (`owner` = le joueur). */
  trapSkill?: SkillId;
  /** Zones au sol seulement (2.25) : type, compétence et rayon en tuiles (`owner` = le joueur). */
  ground?: { type: GroundType; skill: SkillId; radius: number };
  /**
   * Monstres seulement : affaiblissements en cours (absent = aucun). Une compétence relancée sur
   * le même monstre remplace son affaiblissement précédent.
   */
  debuffs?: MonsterDebuff[];
  /** Joueurs et monstres : effets d'état en cours (absent = aucun). */
  ailments?: ActiveAilment[];
  /**
   * Monstres seulement : vrai pendant qu'il rentre à son point d'apparition.
   * Il est alors inattaquable (`rejected` `invalid_target`) et ne compte pas comme cible de l'auto-combat.
   */
  evading?: boolean;
  /**
   * Monstres : camouflé, jusqu'à sa prochaine attaque. Inattaquable (`rejected` `invalid_target`),
   * ignoré par l'auto-combat ; le client le dessine presque transparent.
   * Joueurs (2.11) : caché (Fondu dans l'ombre, Pas d'ombre) ; les monstres l'ignorent.
   */
  hidden?: true;
  /** Serviteurs seulement (2.13) : boss qu'il escorte. */
  escortOf?: EntityId;
  /** Joueurs seulement : incantation en cours (`until` = fin, temps serveur). */
  casting?: { skill: SkillId; until: number };
  /** Joueurs seulement : assis (régénération doublée). */
  sitting?: true;
  /** Portes seulement : zone de destination. */
  gateTo?: ZoneId;
  /** PNJ seulement : ce que fait le PNJ. */
  npcRole?: NpcRole;
  /** Joueurs seulement (2.16) : tire un chariot (`SelfState.cartSize` > 0). */
  cart?: true;
  /** Joueurs seulement (2.17) : échoppe ouverte, titre de l'enseigne. */
  vending?: string;
  /** Joueurs seulement (2.17) : vendeur hors ligne, échoppe tenue sans son joueur. */
  offline?: true;
  /** Monstres seulement (2.24) : sorti d'une faille. */
  rift?: true;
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
  /**
   * Boss de zone façon MVP (2.13) : un seul par zone, réapparition lente (`BossStatus`), récompense au groupe
   * qui a fait le plus de dégâts et au meilleur dégât de ce groupe (`mvp`, `mvp_reward`).
   */
  mvp: boolean;
  /** Serviteur (2.13) : n'apparaît qu'en escorte d'un boss, ne rapporte rien (ni XP, ni butin, ni victoire). */
  escort: boolean;
  /** Paliers de chasse de ce monstre. */
  hunt: HuntInfo;
}

/** État d'un boss de zone (2.13). Envoyé avec la zone (`ZoneInfo.bosses`), puis par `boss_status` à chaque changement. */
export interface BossStatus {
  monsterType: MonsterTypeId;
  alive: boolean;
  /** Réapparition entre `respawnMinMs` et `respawnMaxMs` après la mort (délais de Ragnarok). */
  respawnMinMs: number;
  respawnMaxMs: number;
  /**
   * Tombe, tant que le boss est mort : lieu, heure de la mort (temps serveur), noms des membres du groupe
   * vainqueur (celui qui a fait le plus de dégâts) et du MVP (meilleur dégât de ce groupe).
   */
  tomb?: { pos: Vec2; diedAt: number; party: string[]; mvp: string };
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

/** Valeurs de `ZoneInfo.tiles`. */
export const TILE = {
  floor: 0,
  /** Rocher, falaise ou mur (en ville : murs des maisons et enceinte). */
  rock: 1,
  tree: 2,
  water: 3,
} as const;

export interface ZoneInfo {
  id: ZoneId;
  name: string;
  width: number;
  height: number;
  /**
   * Grille de tuiles, ligne par ligne : 0 = sol, toute autre valeur = obstacle infranchissable.
   * La valeur dit la nature de l'obstacle (`TILE`) ; une valeur inconnue se dessine comme un rocher.
   */
  tiles: number[][];
  /** Tous les types de monstres de la zone, vivants ou non (boss et serviteurs compris). */
  monsterTypes: MonsterTypeInfo[];
  /** Boss de la zone (2.13) ; vide si la zone n'en a pas. */
  bosses: BossStatus[];
}

/** Valeurs d'une compétence à un niveau donné. */
export interface SkillLevelInfo {
  /** Texte d'aide de ce niveau, effets chiffrés compris (ex. « Inflige 220 % de l'ATK »). */
  description: string;
  /** Portée en tuiles, entre centres. */
  range: number;
  cooldownMs: number;
  /**
   * Durée d'incantation de base, en ms (0 = instantanée), multipliée par `DerivedStats.castPct` / 100.
   * Le lanceur ne bouge pas pendant l'incantation ; être frappé ne l'interrompt pas, se déplacer l'annule.
   * La compétence part en recharge à la fin de l'incantation.
   */
  castMs: number;
  /** Délai après lancer : aucune autre compétence du lanceur (hors attaque normale) avant sa fin. */
  afterCastMs: number;
  /**
   * Compétence de zone : effet sur tout ce qui est à `radius` tuiles au plus du centre (entre centres),
   * centre = soi (`self`) ou la cible (`target`). Dégâts et affaiblissements : tous les monstres vivants
   * libres pour le lanceur (non attribués, ou attribués à lui ou à son groupe), même s'ils n'étaient
   * pas engagés. Soins et renforts : tous les joueurs vivants. Absent = une seule cible.
   */
  area?: { radius: number; center: "self" | "target" };
}

export interface SkillInfo {
  id: SkillId;
  name: string;
  /**
   * Arbre de la compétence : une classe de départ (arbre partagé par la classe et ses deux évolutions, chacune
   * avec sa propre répartition) ou une évolution. `null` : hors arbre (attaque normale).
   */
  tree: Job | null;
  /**
   * `self` : sur soi ; `enemy` : sur un monstre ; `ally` : sur un joueur ; `passive` : toujours active une fois
   * apprise, ni lancée ni dans `skillOrder` (maîtrises, triple coup…).
   * Pour `ally`, `target: null` ou son propre identifiant désignent soi-même.
   * Pour `enemy`, `target: null` désigne la cible actuelle de l'auto-combat, à défaut le monstre
   * autorisé le plus proche à portée ; s'il n'y en a aucun : `rejected` `invalid_target`.
   */
  target: "self" | "enemy" | "ally" | "passive";
  maxLevel: number;
  /** Prérequis : niveau atteint dans d'autres compétences (même arbre, ou arbre de la classe de départ). */
  requires: Array<{ skill: SkillId; level: number }>;
  /** Élément des dégâts ; absent = celui de l'arme (physique) ou neutre (magique). */
  element?: Element;
  /** `physical` : ATK, DEF, peut rater ; `magic` : MATK, MDEF, touche toujours. Absent = sans dégâts directs. */
  damage?: "physical" | "magic";
  /** Une entrée par niveau : `levels[0]` = niveau 1. */
  levels: SkillLevelInfo[];
  /**
   * Attaque normale : sa recharge est le délai d'ASPD du lanceur (`DerivedStats.attackDelayMs`)
   * au lieu de `cooldownMs`, et elle n'est pas bloquée par le délai après lancer. Peut rater et être critique.
   */
  basic?: true;
  /**
   * Renfort (soutien) : compétence sur soi ou un allié qui pose un effet durable (renfort de stat, élément d'arme,
   * barrière, dévouement), sans soin. Va dans la liste de soutien (`supportOrder`), jamais dans la barre.
   */
  support?: true;
  /**
   * Piège (2.22) : lancé sur un monstre, il pose un piège au sol sur son chemin (voir `TRAPS`) ; ses effets
   * partent quand un monstre le déclenche, la zone (`area`) étant centrée sur le piège.
   */
  trap?: true;
}

/**
 * Les dix emplacements de Ragnarok. Un couvre-chef peut occuper plusieurs emplacements de tête :
 * il apparaît alors sous chacun dans `SelfState.equipment` (même `uid`).
 */
export type EquipSlot =
  | "head_top"
  | "head_mid"
  | "head_low"
  | "armor"
  | "weapon"
  | "shield"
  | "garment"
  | "shoes"
  | "accessory_1"
  | "accessory_2";

export const EQUIP_SLOTS: readonly EquipSlot[] = [
  "head_top",
  "head_mid",
  "head_low",
  "armor",
  "weapon",
  "shield",
  "garment",
  "shoes",
  "accessory_1",
  "accessory_2",
];

/** Où se porte un objet ; un accessoire va dans l'un ou l'autre emplacement d'accessoire. */
export type EquipLocation = Exclude<EquipSlot, "accessory_1" | "accessory_2"> | "accessory";

/** Types d'armes (tables de taille de Ragnarok, `SIZE_MODIFIER`). */
export type WeaponType =
  | "sword_1h"
  | "spear_1h"
  | "mace"
  | "axe_1h"
  | "axe_2h"
  | "staff"
  | "bow"
  | "dagger"
  | "katar"
  | "instrument"
  | "book"
  | "sword_2h"
  | "spear_2h"
  | "knuckle";

/** Armes à deux mains : les porter retire le bouclier, et un bouclier ne s'équipe pas avec. */
export const TWO_HANDED: readonly WeaponType[] = ["axe_2h", "bow", "katar", "sword_2h", "spear_2h"];

/**
 * Deux armes (2.23, Assassin de Ragnarok) : ces classes peuvent porter en main gauche (emplacement `shield`)
 * une arme de ces types, avec en main droite une arme à une main (pas de katar). Chaque attaque normale frappe
 * avec les deux mains ; les compétences ne frappent qu'avec la main droite.
 */
export const DUAL_WIELD: { jobs: readonly Job[]; weapons: readonly WeaponType[] } = {
  jobs: ["shadowblade"],
  weapons: ["dagger", "sword_1h", "axe_1h"],
};

/** Types d'armes que chaque classe peut porter (les objets précisent en plus leurs classes, `EquipInfo.jobs`). */
export const JOB_WEAPONS: Record<Job, readonly WeaponType[]> = {
  // Listes de Ragnarok pre-renewal (2.23) ; fouet de la danseuse écarté pour le moment.
  guardian: ["dagger", "sword_1h", "sword_2h", "spear_1h", "spear_2h", "axe_1h", "axe_2h", "mace"],
  bulwark: ["dagger", "sword_1h", "sword_2h", "spear_1h", "spear_2h", "axe_1h", "axe_2h", "mace"],
  thunder: ["dagger", "sword_1h", "sword_2h", "spear_1h", "spear_2h", "axe_1h", "axe_2h", "mace"],
  archer: ["dagger", "bow"],
  hunter: ["dagger", "bow"],
  skald: ["dagger", "bow", "instrument"],
  mage: ["dagger", "staff"],
  runecaster: ["dagger", "staff"],
  vitki: ["dagger", "staff", "book"],
  support: ["mace", "staff"],
  volva: ["mace", "staff", "book"],
  valkyrie: ["knuckle", "mace", "staff"],
  thief: ["dagger", "sword_1h", "axe_1h"],
  shadowblade: ["dagger", "sword_1h", "axe_1h", "katar"],
  // Thief et Rogue sans arc (choix de Gauthier du 19/12/2026) : le build archer du Rogue est retiré du jeu.
  vargr: ["dagger", "sword_1h"],
  merchant: ["dagger", "sword_1h", "axe_1h", "axe_2h", "mace"],
  smith: ["dagger", "sword_1h", "axe_1h", "axe_2h", "mace"],
  alchemist: ["dagger", "sword_1h", "axe_1h", "axe_2h", "mace"],
};

/**
 * Raffinage (Ragnarok pre-renewal) : +1 à +10. Jusqu'au palier sûr (`safe`) la tentative réussit toujours ;
 * au-delà, `rates[n − 1]` % de réussite pour passer à +n, et un échec DÉTRUIT l'objet (âmes comprises).
 * Arme : +`atkPerLevel` ATK d'arme par niveau, plus un bonus tiré de 0 à `overBonusMax` à chaque coup
 * par niveau au-delà du sûr. Armure (tout sauf arme) : +`defPerLevel` DEF dure par niveau (arrondi par pièce).
 * Coût d'une tentative : 1 métal (`material`) et `currency`.
 */
export const REFINE = {
  maxLevel: 10,
  armor: {
    safe: 4,
    defPerLevel: 0.7,
    rates: [100, 100, 100, 100, 60, 40, 40, 20, 20, 10],
    material: "armor_reinforcement",
    currency: 100,
  },
  weapon: {
    1: { safe: 7, atkPerLevel: 2, overBonusMax: 3, rates: [100, 100, 100, 100, 100, 100, 100, 60, 40, 20], material: "alloy", currency: 3 },
    2: { safe: 6, atkPerLevel: 3, overBonusMax: 5, rates: [100, 100, 100, 100, 100, 100, 60, 40, 20, 20], material: "alloy", currency: 10 },
    3: { safe: 5, atkPerLevel: 5, overBonusMax: 8, rates: [100, 100, 100, 100, 100, 60, 50, 20, 20, 20], material: "alloy", currency: 250 },
    4: { safe: 4, atkPerLevel: 7, overBonusMax: 13, rates: [100, 100, 100, 100, 60, 40, 40, 20, 20, 10], material: "alloy", currency: 1000 },
  },
  /** Annonce à tout le serveur (`announce`) : +10 réussi, ou casse en tentant ce niveau ou plus. */
  announceBreakFrom: 8,
} as const;

/** Paliers sûrs de raffinage en plus quand la classe active est le Forgeron (2.16). */
export const SMITH_SAFE_REFINE_BONUS = 1;

/**
 * Classement des forgerons (2.16). Seule une réussite avec le Forgeron pour classe active rapporte des points :
 * objet fabriqué de niveau 1, 2 ou 3 (niveau d'arme, ou palier d'armure borné à 3) → `craftPoints[niveau − 1]`,
 * raffinage +10 réussi → `refineMaxPoints`. Les `size` premiers (au moins 1 point) donnent `atkBonus` ATK d'arme
 * en plus aux armes qui portent leur nom (`WeaponInfo.crafter`), tant qu'ils restent classés : ce bonus compte
 * dans les stats (`SelfState.derived`), pas dans `EquipInfo.total`.
 */
export const FORGE_RANKING = {
  size: 10,
  atkBonus: 10,
  craftPoints: [1, 3, 10],
  refineMaxPoints: 25,
} as const;

/** Forge : ATK d'arme ajoutée par 0, 1, 2 ou 3 éclats d'étoile (« solide », « très solide », « indestructible »). */
export const FORGE_STAR_ATK = [0, 5, 10, 40] as const;

/** Pierres élémentaires de la forge : une pierre donne son élément à l'arme forgée (−25 % de réussite). */
export const FORGE_ELEMENT_STONES: Partial<Record<Element, ItemDefId>> = {
  fire: "ember_stone",
  water: "rime_stone",
  earth: "bedrock_stone",
  wind: "gale_stone",
};

/** Modificateur de dégâts physiques selon la taille du monstre, en %, par type d'arme (Ragnarok pre-renewal). */
export const SIZE_MODIFIER: Record<WeaponType | "fist", Record<Size, number>> = {
  fist: { small: 100, medium: 100, large: 100 },
  sword_1h: { small: 75, medium: 100, large: 75 },
  spear_1h: { small: 75, medium: 75, large: 100 },
  mace: { small: 75, medium: 100, large: 100 },
  axe_2h: { small: 50, medium: 75, large: 100 },
  staff: { small: 100, medium: 100, large: 100 },
  bow: { small: 100, medium: 100, large: 75 },
  axe_1h: { small: 50, medium: 75, large: 100 },
  dagger: { small: 100, medium: 75, large: 50 },
  katar: { small: 75, medium: 100, large: 75 },
  instrument: { small: 75, medium: 100, large: 75 },
  book: { small: 100, medium: 100, large: 50 },
  sword_2h: { small: 75, medium: 75, large: 100 },
  spear_2h: { small: 75, medium: 75, large: 100 },
  knuckle: { small: 100, medium: 75, large: 50 },
};

/**
 * Affixes de forge : un seul passage par objet (tout équipement), qui tire de 1 à `max` affixes d'un coup
 * (chances en % de 1, 2 et 3 affixes : `countWeights`), puis l'objet est verrouillé ; chances de rareté de base, en %.
 */
export const AFFIXES = {
  max: 3,
  countWeights: [60, 30, 10],
  rarityWeights: { common: 60, uncommon: 25, rare: 10, epic: 4, legendary: 1 },
} as const;

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";

/** Affixe de forge : bonus de `value` sur `stat`, de rareté `rarity`. */
export interface Affix {
  stat: StatKey;
  value: number;
  rarity: Rarity;
}

/** Arme : type, niveau d'arme (1 à 4), ATK d'arme de base (sans raffinage). */
export interface WeaponInfo {
  type: WeaponType;
  level: 1 | 2 | 3 | 4;
  atk: number;
  /**
   * Arme forgée sans emplacement : élément (pierre élémentaire), éclats d'étoile (0 à 3) et nom du forgeron.
   * 2.16 : toute arme fabriquée sans emplacement d'âme porte le nom de son forgeron (voir `FORGE_RANKING`).
   */
  element?: Element;
  stars?: number;
  crafter?: string;
}

/** Description d'un équipement. */
export interface EquipInfo {
  /** Emplacements occupés (plusieurs pour un couvre-chef couvrant) ; `["accessory"]` = l'un des deux. */
  locations: EquipLocation[];
  /** Classes qui peuvent le porter. */
  jobs: Job[];
  minLevel: number;
  /** Palier de l'objet (1 à 4 : zone et difficulté de forge). */
  tier: number;
  /** Bonus fixes de l'objet (sans raffinage, affixes ni âmes). */
  bonus: Partial<Record<StatKey, number>>;
  weapon?: WeaponInfo;
  /** DEF dure de la pièce (armures), sans raffinage. */
  def?: number;
  refine: number;
  /** Affixes de forge, dans l'ordre d'obtention (`AFFIXES.max` au plus). */
  affixes: Affix[];
  /** Emplacements d'âme : une entrée par emplacement, `null` = libre. Version sans emplacement : `[]`. */
  souls: Array<{ def: ItemDefId; name: string } | null>;
  /** Bonus total de l'objet, raffinage, affixes et âmes compris ; sur une arme, `atk` = ATK d'arme. */
  total: Partial<Record<StatKey, number>>;
  /** Coût de « Forger les affixes » sur cet objet (possible seulement tant que `affixes` est vide). */
  affixCost: { currency: number; materials: Array<{ item: ItemDefId; name: string; quantity: number }> };
}

/** Âme (carte) : où elle s'enchâsse et son effet, chiffré. */
export interface SoulInfo {
  location: EquipLocation;
  description: string;
}

export interface ItemInstance {
  uid: ItemUid;
  def: ItemDefId;
  name: string;
  kind: "equipment" | "material" | "soul" | "consumable";
  /** Équipement : rareté de son meilleur affixe (commun sans affixe). Autres : rareté de la définition. */
  rarity: Rarity;
  quantity: number;
  /** Valeur de référence, par unité ; le recyclage rend la moitié (arrondie à l'inférieur). */
  value: number;
  /** Texte d'aide chiffré (consommables : même texte que l'offre de la boutique). */
  description?: string;
  /** Équipement seulement. */
  equip?: EquipInfo;
  /** Âme seulement. */
  soul?: SoulInfo;
  /** Potion de renfort ou huile (2.19) : peut se lancer sur un autre joueur (`use_item.target`, Lancer de potion). */
  throwable?: true;
}

/** Ligne d'une échoppe (2.17). */
export interface VendingEntry {
  /** Objet tel qu'il sera reçu ; `quantity` = quantité encore en vente. */
  item: ItemInstance;
  /** Prix unitaire, en monnaie courante. */
  price: number;
}

/** Vente faite par sa propre échoppe (2.17). `at` = temps serveur. */
export interface VendingSale {
  buyer: string;
  name: string;
  quantity: number;
  /** Prix unitaire. */
  price: number;
  at: number;
}

/** Sa propre échoppe, ouverte (2.17). */
export interface VendingState {
  title: string;
  /** Lignes encore en vente (une ligne vendue entièrement disparaît). */
  entries: VendingEntry[];
  /** Ventes depuis l'ouverture, plus récentes en dernier (`VENDING.salesMax` au plus), même hors ligne. */
  sales: VendingSale[];
  /** Total encaissé depuis l'ouverture. */
  earned: number;
}

/** Recette de fabrication (bouton Fabrication du menu, partout). */
export interface Recipe {
  id: string;
  /** Aperçu de l'objet obtenu (sans affixe, élément ni éclats). */
  item: ItemInstance;
  materials: Array<{ item: ItemDefId; name: string; quantity: number }>;
  currency: number;
  minLevel: number;
  /** Recette à composants de boss : donne la version à emplacements d'âme (ni élément ni éclats). */
  slotted: boolean;
  /**
   * Compétence de la classe active exigée (2.19, potions de l'Alchimiste : Préparation). Ces recettes donnent un
   * consommable, sans éclats ni élément ; chance : `20 + 3 × Préparation + Science des potions + 0,1 × (DEX + CHA)
   * + 0,2 × niveau − difficulté`, plus un dé de 1 à 10 au tirage.
   */
  requires?: { skill: SkillId; level: number };
  /**
   * Chance de réussite, en %, avant élément et éclats : arme `25 + 0,2 × niveau + 0,1 × (DEX + CHA)
   * + d(1..10) + {40, 20, 10}[niveau d'arme]`, puis −25 avec un élément, −15 par éclat ; armure : même formule
   * avec `{40, 20, 10, 0}[palier]`. Ici sans le dé, pour le personnage qui reçoit la recette.
   */
  baseChance: number;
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
  /**
   * Barre de compétences, dans l'ordre de priorité (la première disponible est utilisée) : au plus
   * `AUTO_SKILL_SLOTS` compétences actives apprises, sans renfort (`SkillInfo.support`). Propre à chaque classe.
   */
  skillOrder: SkillId[];
  /**
   * Liste de soutien : au plus `SUPPORT_SKILL_SLOTS` renforts (`SkillInfo.support`), lancés à la suite par
   * `use_support`. En automatique, chaque renfort de la liste est relancé seul dès qu'il manque (sur soi, ou sur
   * un membre du groupe à portée pour un renfort d'allié), en combat comme hors combat. Propre à chaque classe.
   */
  supportOrder: SkillId[];
  /** Monstres autorisés : tous ceux de la zone, ou une sélection de types. */
  targets: "all" | MonsterTypeId[];
  /**
   * Potion automatique sous ce pourcentage de PV (0 à 100, 0 = jamais) ; `null` = désactivée.
   * Le serveur boit alors, si la recharge des potions le permet et qu'aucun soin de potion n'est en cours
   * (`SelfState.hots`), la potion la plus forte que le joueur possède et peut utiliser. Indépendante de l'auto-combat : vaut aussi en jeu manuel,
   * en combat comme hors combat.
   */
  potionBelowPct: number | null;
  /**
   * Repos (1 à 99) : sans monstre engagé et sous ce pourcentage de PV, l'auto-combat s'assoit
   * jusqu'à retrouver tous ses PV, puis reprend la chasse ; `null` = jamais. Commun à toutes les classes.
   */
  restBelowPct: number | null;
  /**
   * Zone de chasse, commune à toutes les classes : `zone` = toute la zone ; `radius` = monstres à `tiles` tuiles
   * (1 à 30) au plus du point où l'auto-combat a été allumé (`auto_toggle`) ; `in_place` = ne bouge pas et
   * n'attaque que ce qui est à portée. Les quêtes automatisées chassent toujours sur toute la zone.
   */
  hunt: HuntArea;
  /**
   * Soin automatique des états (contrat 2.12), parmi `CURABLE_AILMENTS` : quand un de ces états frappe le
   * joueur (auto-combat ou jeu manuel, en combat comme hors combat), le serveur boit, si la recharge des potions le
   * permet, la potion la moins chère qu'il possède qui le soigne. Commun à toutes les classes ; tous par défaut.
   */
  cureAilments: StatusAilment[];
  /**
   * Boss (2.13) : `avoid` (par défaut) = l'auto-combat n'attaque jamais un boss ni ses serviteurs ; `focus` = quand
   * un boss vivant est dans la zone de chasse et à `BOSS_FOCUS_RANGE` tuiles au plus, l'auto-combat n'attaque que lui,
   * sauf légitime défense : un monstre ordinaire qui attaque le joueur passe d'abord, puis il revient au boss.
   * L'auto-combat ne se déplace jamais de lui-même vers un boss plus lointain. Un `focus` manuel reste toujours permis.
   */
  bosses: "avoid" | "focus";
  /**
   * Potions de renfort (2.19) : quand aucune potion de vitesse d'attaque n'agit, le serveur boit la plus forte que
   * le joueur possède et peut boire (auto-combat ou jeu manuel, en combat comme hors combat). Les huiles restent
   * à la main. Absent = non.
   */
  buffPotions?: boolean;
  /**
   * Riposte (2.24) : quand un monstre frappe le joueur, en jeu manuel sans ordre en cours (ni déplacement, ni
   * `move_to`, ni compétence) ou en auto-combat `in_place`, le joueur attaque l'agresseur (il le rejoint s'il est
   * hors de portée ; en `in_place`, il revient ensuite à son point d'ancrage). Absent = oui.
   */
  retaliate?: boolean;
  /**
   * Plume de Huginn automatique (2.24), en auto-combat avec `hunt.mode` `"zone"` seulement : après ce nombre de
   * secondes (`FLY_WING_AUTO`) sans cible à `FLY_WING_AUTO.sightTiles` tuiles ou moins, le serveur utilise une
   * `FLY_WING_ITEM` de l'inventaire. `null` ou absent = jamais.
   */
  flyWingAfterSec?: number | null;
  /**
   * Failles (2.24) : quand une faille est ouverte dans sa zone, l'auto-combat y va et n'attaque que ses monstres
   * (légitime défense à part), en ignorant sa zone de chasse, puis reprend sa chasse. Absent = oui.
   */
  joinRifts?: boolean;
}

/**
 * Barre type d'une évolution (2.24, build conseillé), pour `apply_reference_build`. `attributes` : poids de la
 * répartition visée ; `plan` : compétences dans l'ordre où les monter, [compétence, niveau visé].
 */
export interface ReferenceBuildInfo {
  id: string;
  job: Evolution;
  label: string;
  attributes: Partial<Record<Attribute, number>>;
  plan: Array<[SkillId, number]>;
  skillOrder: SkillId[];
  supportOrder: SkillId[];
}

/** Faille ouverte (2.24). `wave` : vague en cours, de 1 à `RIFT.waves` ; `remaining` : monstres vivants de la vague. */
export interface RiftState {
  zone: ZoneId;
  pos: Vec2;
  wave: number;
  remaining: number;
  /** Fermeture forcée (temps serveur). */
  until: number;
}

/** Durée d'une panne d'équipement (Brise-arme, Brise-armure d'un boss), en ms (2.13). */
export const BREAK_MS = 60_000;

/** Distance (tuiles) à laquelle un boss est « à portée » pour le réglage `bosses: "focus"`. */
export const BOSS_FOCUS_RANGE = 15;

export type HuntArea = { mode: "zone" } | { mode: "radius"; tiles: number } | { mode: "in_place" };

/** Arbre de compétences : celui de la classe de départ, ou celui de l'évolution. */
export type SkillTree = "base" | "evolution";

/** Compétences apprises d'un arbre et points restants. */
export interface TreeState {
  /** Niveau appris par compétence (absent = 0). */
  levels: Record<SkillId, number>;
  /** Points restants : niveau de métier de la classe de l'arbre − 1 − somme des niveaux. */
  points: number;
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
  /** `jobXp` (2.11) : XP de métier, pour la classe active au moment du rendu. */
  reward: { currency: number; xp: number; jobXp: number; item: { item: ItemDefId; name: string; rarity: Rarity; quantity: number } };
}

/** État propre au joueur, envoyé à lui seul quand il change. */
export interface SelfState {
  level: number;
  xp: number;
  /** XP nécessaire pour passer au niveau suivant (0 au niveau maximum). */
  xpToNext: number;
  currency: number;
  huntCurrency: number;
  /** Taille de l'inventaire (2.16 : Dos de mule n'existe plus, c'est celle du jeu). */
  inventorySize: number;
  /**
   * Taille du chariot, en emplacements (2.16) : 10 par niveau de Chariot de la classe active, 0 sans chariot.
   * Sous le contenu (compétence oubliée, autre classe), on peut seulement sortir des objets.
   */
  cartSize: number;
  /** Classe du personnage (sa classe de départ, ou son évolution une fois prise). */
  job: Job;
  /**
   * Build actif (2.20), de 0 à `BUILD_SLOTS - 1`. `attributes`, `unspentPoints`, `skills`, `equipment`,
   * `autoCombat.config.skillOrder` et `supportOrder` sont les siens.
   */
  build: number;
  /** Niveau et XP de métier de la classe ; `jobXpToNext` = 0 au métier maximal. */
  jobLevel: number;
  jobXp: number;
  jobXpToNext: number;
  /**
   * Niveaux de métier : la classe de départ, et l'évolution une fois prise (la classe de départ y reste au
   * métier max). La classe de départ au métier max et au niveau `EVOLUTION_MIN_LEVEL` peut évoluer.
   */
  jobs: Partial<Record<Job, number>>;
  /**
   * Arbres du build actif : celui de la classe de départ, et celui de l'évolution (`null` avant l'évolution).
   * Après l'évolution, l'arbre de départ a les points du métier max.
   */
  skills: { base: TreeState; evolution: TreeState | null };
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
   * Équipement en panne (2.13, Brise-arme ou Brise-armure d'un boss) : l'objet ne compte plus dans les stats
   * jusqu'à `until` (temps serveur, `BREAK_MS` après la casse), puis revient seul. Absent = rien en panne.
   */
  broken?: Array<{ slot: EquipSlot; until: number }>;
  /**
   * Objets portés par au moins un autre build mais pas par le build actif, avec ces builds (2.20 : `builds`
   * remplace `jobs`). Ils ne sont pas dans l'inventaire et s'équipent directement (`equip`).
   */
  wornElsewhere: Array<{ item: ItemInstance; builds: number[] }>;
  /** Fin de recharge par compétence (temps serveur). */
  cooldownsUntil: Record<SkillId, number>;
  /** Fin du délai après lancer de la dernière compétence, temps serveur. */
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
  /** Vrai tant que le joueur a frappé ou été frappé il y a moins de 5 s (bloque `set_build`, `evolve` et les remises à zéro). */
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
  /**
   * Échoppe ouverte (2.17), absent = fermée. Tant qu'elle est ouverte : assis, auto-combat, quêtes
   * automatiques et potions automatiques coupés ; seuls chat, groupe, `vend_close` et `ping` sont acceptés
   * (le reste : refus `vending`, `move` ignoré). Les objets en vente restent dans l'inventaire.
   */
  vending?: VendingState;
  /** Homoncule de l'Alchimiste (2.21), absent tant qu'aucun n'a été créé ; gardé en changeant de classe. */
  homun?: HomunState;
  /**
   * Heure de bonus (2.24) : temps restant aujourd'hui (ms), allumée ou non, prochaine remise à zéro (ms Unix).
   * `remainingMs` décompte côté serveur tant qu'elle est allumée ; à 0 elle s'éteint seule.
   */
  bonus: { remainingMs: number; active: boolean; resetAt: number };
}

/** Compétence d'homoncule (2.21, `welcome.homunSkills`) : lancée seule par l'homoncule qui l'a apprise. */
export interface HomunSkillInfo {
  id: string;
  name: string;
  species: HomunSpecies;
  maxLevel: number;
  /** Compétence exigée avant (même espèce). */
  requires?: { skill: string; level: number };
  /** Ultime : forme évoluée et `HOMUNCULUS.evolveIntimacy` exigées. */
  ultimate?: true;
  /** Texte chiffré, un par niveau. */
  levels: string[];
}

/** État de son homoncule (2.21). */
export interface HomunState {
  species: HomunSpecies;
  /** Nom de la forme actuelle (`HOMUNCULUS.names`). */
  name: string;
  evolved: boolean;
  level: number;
  xp: number;
  /** XP pour le niveau suivant (0 au niveau maximal). */
  xpToNext: number;
  hp: number;
  maxHp: number;
  /** Mort : attend Résurrection de l'homoncule. */
  dead: boolean;
  /** Présent dans le monde (appelé). */
  summoned: boolean;
  hunger: number;
  intimacy: number;
  /** Points de compétence non dépensés. */
  skillPoints: number;
  skills: Record<string, number>;
  /** Stats de l'homoncule (méthodes de Ragnarok pour les homoncules, croissance moyenne). */
  stats: { str: number; agi: number; vit: number; int: number; dex: number; luk: number; atk: number; matk: number; def: number; mdef: number; hit: number; flee: number; attackDelayMs: number };
}

export interface ActiveBuff {
  /** Compétence à l'origine du renfort ; absente pour une potion de renfort (2.19, voir `item`). */
  skill?: SkillId;
  /** Potion de renfort ou huile à l'origine du renfort (2.19). */
  item?: ItemDefId;
  /**
   * Montant négatif = affaiblissement. Absent (2.11) : effet sans stat, décrit par la compétence (élément d'arme
   * `element`, ATK d'arme maximale, sans malus de taille, riposte, lien de protection, barrière…).
   */
  stat?: StatKey;
  amount: number;
  /** Élément donné à l'arme (2.11). */
  element?: Element;
  /** Fin du renfort, temps serveur. */
  until: number;
}

/** Soin sur la durée actif : lancé par `source` avec `skill`, jusqu'à `until` (temps serveur). */
export interface ActiveHot {
  /** Compétence à l'origine du soin (absente pour une potion). */
  skill?: SkillId;
  /** Potion à l'origine du soin (absente pour une compétence). */
  item?: ItemDefId;
  source: EntityId;
  until: number;
}

/** Membre d'un groupe. */
export interface PartyMember {
  id: EntityId;
  name: string;
  level: number;
  job: Job;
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
  /**
   * `token` : jeton de jeu délivré par l'API des comptes (contrat 2.14), obligatoire hors serveur de test.
   * `name` et `job` ne servent qu'au mode invité d'un serveur de test (nouveau personnage) ; ignorés sinon.
   */
  | { t: "hello"; protocol: number; name: string; token?: string; job?: BaseClass }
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
  /**
   * Utiliser une compétence. Action manuelle : prend le dessus sur l'automatique pour cette action.
   * Seulement l'attaque normale, une compétence de la barre (`skillOrder`) ou un renfort de la liste de soutien
   * (`supportOrder`) ; sinon `rejected` `not_on_bar`.
   */
  | { t: "use_skill"; skill: SkillId; target: EntityId | null }
  /**
   * Bouton de soutien : lance à la suite les renforts de la liste de soutien, dans l'ordre, chacun dès qu'il est
   * prêt (sur soi, ou sur un membre du groupe à portée qui ne l'a pas, à défaut soi). Ceux qui ne peuvent pas
   * partir (recharge longue, condition) sont sautés. Un nouveau `use_support` recommence la liste.
   */
  | { t: "use_support" }
  /** Cible prioritaire du combat automatique (monstre survolé ou cliqué) ; `null` = aucune. */
  | { t: "focus"; target: EntityId | null }
  | { t: "auto_toggle"; enabled: boolean }
  /**
   * Configuration de l'auto-combat : `skillOrder` et `supportOrder` sont enregistrés pour le build actif ; le
   * reste est commun à tous les builds. `skillOrder` : au plus `AUTO_SKILL_SLOTS` compétences, `supportOrder`
   * au plus `SUPPORT_SKILL_SLOTS`, sans doublon (`bad_message` au-delà). Le serveur retire celles qui ne sont pas
   * apprises, les renforts de la barre et ce qui n'est pas un renfort de la liste de soutien.
   */
  | { t: "auto_config"; config: AutoCombatConfig }
  /**
   * Équiper, dans le build actif, un objet de l'inventaire ou porté par un autre build
   * (`SelfState.wornElsewhere`) ; un même objet peut être porté par plusieurs builds.
   * Les objets que le build actif portait aux emplacements visés retournent dans l'inventaire s'ils ne sont
   * plus portés par aucun build (`inventory_full` si l'inventaire est plein). Un accessoire va dans le premier
   * emplacement d'accessoire libre, sinon remplace `accessory_1`. Une arme à deux mains (`TWO_HANDED`) retire le
   * bouclier ; un bouclier ne s'équipe pas avec elle (`invalid_item`).
   * `offhand` (2.23) : arme portée en main gauche (emplacement `shield`), pour les classes et types de `DUAL_WIELD`
   * seulement, avec en main droite une arme qui n'est pas à deux mains (sinon `invalid_item`). Équiper une arme à
   * deux mains en main droite retire l'arme de la main gauche, comme le bouclier.
   * Refus : `invalid_item`, `wrong_job` (classe ou type d'arme), `not_unlocked` (niveau requis).
   */
  | { t: "equip"; item: ItemUid; offhand?: true }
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
   * Passer à un autre build enregistré (2.20), `build` entier de 0 à `BUILD_SLOTS - 1` (`bad_message` sinon).
   * Gratuit, partout, refusé en combat (`in_combat`). Vide les renforts, soins sur la durée et compagnons ; les
   * PV sont ramenés au nouveau maximum s'ils le dépassent.
   */
  | { t: "set_build"; build: number }
  /**
   * Remettre à zéro les attributs du build actif (2.20) : tous à `ATTRIBUTE_MIN`, points rendus. Gratuit,
   * partout. Refus : `in_combat`.
   */
  | { t: "reset_attributes" }
  /**
   * Évoluer, une fois pour toutes (2.20) : passe à une évolution de sa classe de départ (au métier
   * `MAX_JOB_LEVEL`, niveau `EVOLUTION_MIN_LEVEL`), au métier 1. Chaque build garde ses attributs, son arbre de
   * départ et l'équipement que l'évolution peut porter (le reste va à l'inventaire, sinon au coffre) ; l'arbre
   * de l'évolution part vide. Ensuite comme `set_build`. Refus : `not_unlocked` (pas sa classe de départ, déjà
   * évolué, métier ou niveau insuffisant), `in_combat`.
   */
  | { t: "evolve"; job: Evolution }
  /**
   * Monter d'un niveau une compétence d'un arbre du build actif (arbre déduit de la compétence).
   * Refus : `invalid_skill` (hors des arbres de la classe, ou attaque normale), `not_enough_points`,
   * `skill_max` (niveau maximal atteint), `requirements` (prérequis manquant).
   */
  | { t: "learn_skill"; skill: SkillId }
  /**
   * Remettre à zéro un arbre du build actif (gratuit) ; ses compétences sortent de `skillOrder`.
   * Refus : `in_combat`, `invalid_skill` (`evolution` sur une classe de départ).
   */
  | { t: "reset_skills"; tree: SkillTree }
  /**
   * Utiliser un consommable de l'inventaire (une unité de la pile).
   * Refus : `invalid_item` (absent ou pas un consommable), `not_unlocked` (niveau requis),
   * `cooldown` (recharge des potions), `dead`.
   */
  /**
   * Boire un consommable. `target` (2.19) : lancer une potion de renfort sur un autre joueur à `POTION_THROW_RANGE`
   * tuiles au plus, avec la compétence Lancer de potion apprise (sinon `not_unlocked` ; trop loin `out_of_range`).
   */
  | { t: "use_item"; item: ItemUid; target?: EntityId }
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
   * Ranger `quantity` unités d'un objet de l'inventaire dans le chariot (2.16), partout hors combat.
   * Refus : `not_unlocked` (pas de chariot), `cart_full`, `invalid_item`, `in_combat`, `dead`.
   */
  | { t: "cart_put"; item: ItemUid; quantity: number }
  /** Sortir `quantity` unités d'un objet du chariot (2.16), même sans chariot actif. Refus : `invalid_item`, `inventory_full`, `in_combat`, `dead`. */
  | { t: "cart_take"; item: ItemUid; quantity: number }
  /** Demander le classement des forgerons (2.16) : réponse `forge_ranking`. */
  | { t: "forge_ranking" }
  /**
   * Homoncule (2.21), Alchimiste avec Appel de l'homoncule seulement (sinon `not_unlocked`) : `homun_create` crée
   * (ou remplace, en repartant du niveau 1) son homoncule de cette espèce, hors combat ; `homun_learn` dépense un
   * point de compétence ; `homun_evolve` le fait évoluer (intimité, Pierre d'éveil consommée, sinon `conditions`).
   */
  | { t: "homun_create"; species: HomunSpecies }
  | { t: "homun_learn"; skill: string }
  | { t: "homun_evolve" }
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
  /**
   * Fabriquer un objet (partout). `stars` (0 à 3 éclats d'étoile) et `element` (une pierre de
   * `FORGE_ELEMENT_STONES` consommée) : armes forgées sans emplacement seulement.
   * Un échec consomme composants et monnaie. L'objet fabriqué n'a pas d'affixe (voir `forge_affix`).
   * Refus : `invalid_item` (recette inconnue, éclats ou élément sur une recette qui n'en prend pas), `not_unlocked` (niveau),
   * `not_enough_materials`, `not_enough_currency`, `inventory_full`, `dead`.
   */
  | { t: "craft"; recipe: string; stars: number; element?: Element }
  /**
   * Raffiner un objet de l'inventaire ou porté (voir `REFINE`). Refus : `invalid_item` (pas un équipement, déjà +10),
   * `not_enough_materials`, `not_enough_currency`, `dead`.
   */
  | { t: "refine"; item: ItemUid }
  /**
   * Forger les affixes d'un objet de l'inventaire ou porté : tire de 1 à `AFFIXES.max` affixes d'un coup (`AFFIXES.countWeights`), une seule
   * fois par objet (un objet qui a déjà des affixes est refusé). Toujours réussi. Refus : `invalid_item`, `not_enough_materials`,
   * `not_enough_currency`, `dead`.
   */
  | { t: "forge_affix"; item: ItemUid }
  /**
   * Enchâsser une âme de l'inventaire dans le premier emplacement libre d'un objet (inventaire ou porté),
   * pour toujours. Refus : `invalid_item` (pas une âme, mauvais type d'objet, aucun emplacement libre), `dead`.
   */
  | { t: "insert_soul"; soul: ItemUid; item: ItemUid }
  /**
   * Ouvrir son échoppe (2.17), partout. `entries` : 1 à `VENDING.slots` lignes, objets distincts de
   * l'inventaire (ni portés, ni dans la garde-robe). Prix et quantités ne changent plus : fermer et rouvrir.
   * Refus : `in_combat`, `dead`, `invalid_item` (objet absent, doublon, quantité, prix ou titre hors bornes),
   * `too_close` (PNJ, porte ou échoppe à moins de `VENDING.clearance`), `vending` (déjà ouverte).
   */
  | { t: "vend_open"; title: string; entries: Array<{ item: ItemUid; quantity: number; price: number }> }
  /** Fermer son échoppe (2.17). Refus : `not_vending`. */
  | { t: "vend_close" }
  /** Voir une échoppe (2.17) : réponse `vend_shop`. Refus : `invalid_target` (pas d'échoppe), `too_far`. */
  | { t: "vend_browse"; vendor: EntityId }
  /**
   * Acheter `quantity` unités d'une ligne (2.17). `price` = prix unitaire vu (garde-fou si l'échoppe a été
   * rouverte). Le vendeur touche `price × quantity`, sans taxe ; acheteur et vendeur sont sauvegardés ensemble.
   * Refus : `invalid_target` (pas d'échoppe, la sienne), `too_far`, `invalid_item` (ligne absente, quantité en
   * trop, prix différent), `not_enough_currency`, `inventory_full`, `dead`, `vending` (on tient une échoppe).
   */
  | { t: "vend_buy"; vendor: EntityId; item: ItemUid; quantity: number; price: number }
  /**
   * Recycler `quantity` unités (1 à la taille de la pile) d'un objet de l'inventaire contre la moitié de sa
   * valeur (`ItemInstance.value`), partout. Un objet porté se retire d'abord. Refus : `invalid_item`, `dead`.
   */
  | { t: "salvage"; item: ItemUid; quantity: number }
  /** Allumer ou mettre en pause l'heure de bonus (2.24). Refus : `conditions` (plus de temps aujourd'hui), `dead`. */
  | { t: "bonus_toggle"; enabled: boolean }
  /**
   * Appliquer un build conseillé (2.24, `welcome.referenceBuilds`) au build actif : dépense les points d'attributs
   * libres selon les poids, apprend les compétences du plan avec les points libres (prérequis d'abord), puis remplit
   * `skillOrder` et `supportOrder` avec ce qui est appris. Ne remet rien à zéro, ne touche pas l'équipement.
   * Le build d'une évolution vaut aussi pour sa classe de départ (seul l'arbre de départ s'applique alors).
   * Refus : `invalid_item` (build inconnu ou d'une autre classe), `in_combat`, `dead`.
   */
  | { t: "apply_reference_build"; id: string }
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
  /** Chariot plein, ou plus petit que son contenu (2.16). */
  | "cart_full"
  | "quest_not_done"
  | "quests_not_taken"
  | "not_enough_materials"
  | "wrong_job"
  | "invalid_skill"
  | "skill_max"
  | "requirements"
  /** Compétence qui exige un type d'arme (ou un bouclier) que la classe active ne porte pas. */
  | "wrong_weapon"
  /** Condition de la compétence non remplie (plumes, caché, PV de la cible, potion, renfort requis…). */
  | "conditions"
  /** Compétence ni sur la barre, ni dans la liste de soutien. */
  | "not_on_bar"
  /** Étourdi, gelé, pétrifié ou endormi : ni compétence ni potion (contrat 2.12). */
  | "incapacitated"
  /** Réduit au silence : pas de compétence, hors attaque normale (contrat 2.12). */
  | "silenced"
  /** Action impossible tant que sa propre échoppe est ouverte (2.17). */
  | "vending"
  /** `vend_close` sans échoppe ouverte (2.17). */
  | "not_vending"
  /** Échoppe trop près d'un PNJ, d'une porte ou d'une autre échoppe (2.17). */
  | "too_close";

export type ServerMessage =
  | {
      t: "welcome";
      protocol: number;
      you: EntityId;
      /** Jeton à renvoyer dans `hello` pour retrouver son personnage (le jeton de jeu reçu, contrat 2.14). */
      token: string;
      zone: ZoneInfo;
      skills: SkillInfo[];
      self: SelfState;
      inventory: ItemInstance[];
      /** Taille de l'inventaire, en emplacements (voir `SelfState.inventorySize`). */
      inventorySize: number;
      /** Contenu du chariot (2.16), même sans chariot actif ; sa taille est `SelfState.cartSize`. */
      cart: ItemInstance[];
      /** Articles de la boutique. */
      shop: ShopOffer[];
      /** Contenu du coffre et sa taille, en emplacements. */
      storage: ItemInstance[];
      storageSize: number;
      /** Recettes de fabrication. */
      recipes: Recipe[];
      /** Compétences des homoncules, toutes espèces (2.21). */
      homunSkills: HomunSkillInfo[];
      /** Builds conseillés (2.24), toutes évolutions. */
      referenceBuilds: ReferenceBuildInfo[];
      /** Faille ouverte sur le serveur (2.24), `null` = aucune. */
      rift: RiftState | null;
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
  /** Chariot complet, à chaque changement (2.16). */
  | { t: "cart"; items: ItemInstance[] }
  /**
   * Classement des forgerons (2.16), en réponse à `forge_ranking` : les `FORGE_RANKING.size` premiers, du
   * meilleur au moins bon (égalité : le premier arrivé), et ses propres points.
   */
  | { t: "forge_ranking"; entries: Array<{ name: string; points: number }>; points: number }
  /** Quête rendue : récompense déjà appliquée (inventaire, `self`). */
  | { t: "quest_reward"; quest: string; currency: number; xp: number; jobXp: number; items: ItemInstance[] }
  /** Butin reçu (déjà ajouté à l'inventaire). `lost` = ce qui n'a pas tenu, inventaire plein. */
  | { t: "loot"; items: ItemInstance[]; from: EntityId; lost?: ItemInstance[] }
  /** Fabrication tentée (`craft`) : `chance` = chance réelle tirée, en %. Réussite : `item` déjà dans l'inventaire. */
  | { t: "craft_result"; recipe: string; success: boolean; chance: number; item?: ItemInstance }
  /** Raffinage tenté : niveau obtenu, ou objet détruit (retiré de toutes les classes). */
  | { t: "refine_result"; item: ItemUid; name: string; success: boolean; refine: number; destroyed: boolean }
  /** Affixes forgés : l'objet à jour (aussi dans `inventory` ou `self`). */
  | { t: "affix_result"; item: ItemInstance }
  /** Recyclage : monnaie reçue. */
  | { t: "salvage_result"; currency: number }
  /** Contenu d'une échoppe (2.17) : réponse à `vend_browse`, renvoyé à l'acheteur après chacun de ses achats. */
  | { t: "vend_shop"; vendor: EntityId; title: string; entries: VendingEntry[] }
  /** Au vendeur connecté (2.17) : vente faite, déjà appliquée (inventaire, `self`). */
  | { t: "vend_sold"; sale: VendingSale }
  /**
   * Échoppe fermée (2.17) : au vendeur, et à l'acheteur qui l'avait ouverte. `closed` = fermée par son
   * vendeur, `sold_out` = tout vendu, `died` = vendeur vaincu.
   */
  | { t: "vend_closed"; vendor: EntityId; reason: "closed" | "sold_out" | "died" }
  /** Annonce à tous les joueurs connectés : +10 réussi ou objet brisé au raffinage (à `REFINE.announceBreakFrom` ou plus). */
  | { t: "announce"; kind: "refine_success" | "refine_break"; player: string; item: string; refine: number }
  /** État d'un boss de la zone (2.13), à toute la zone à chaque changement (apparition, mort). */
  | { t: "boss_status"; status: BossStatus }
  /**
   * Boss vaincu (2.13), à toute la zone : membres du groupe vainqueur (le plus de dégâts) et MVP (meilleur dégât
   * de ce groupe). Le butin du boss arrive par `loot`, partagé dans le groupe vainqueur ; l'XP au prorata des dégâts.
   */
  | { t: "mvp"; monsterType: MonsterTypeId; party: string[]; mvp: string }
  /**
   * Faille (2.24), à tous les joueurs connectés : ouverte (`open`), vague suivante (`wave`), fermée à temps
   * (`closed`) ou temps écoulé (`expired`). `rift` = état après le changement.
   */
  | { t: "rift"; status: "open" | "wave" | "closed" | "expired"; rift: RiftState }
  /** Récompense de faille fermée (2.24), à chaque participant, déjà appliquée (`lost` : inventaire plein). */
  | { t: "rift_reward"; xp: number; items: ItemInstance[]; lost?: ItemInstance[] }
  /**
   * Récompense de boss en plus du MVP (2.24, `BOSS_BONUS`), déjà appliquée : `participation` (objets),
   * `first_hit` et `last_hit` (XP).
   */
  | { t: "boss_bonus"; monsterType: MonsterTypeId; kind: "participation" | "first_hit" | "last_hit"; xp: number; items: ItemInstance[]; lost?: ItemInstance[] }
  /** Au MVP seulement (2.13) : XP MVP et objets de la table MVP, déjà appliqués (`lost` : inventaire plein). */
  | { t: "mvp_reward"; monsterType: MonsterTypeId; xp: number; items: ItemInstance[]; lost?: ItemInstance[] }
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
   * État complet de son groupe, à chaque changement (membres, chef, niveau, classe, zone, PV),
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
      /** Dégâts d'un état (poison, pétrification, saignement), contrat 2.12. */
      ailment?: StatusAilment;
    }
  /** Attaque ratée (HIT contre FLEE) ou esquive parfaite (`perfect`). */
  | { t: "event"; kind: "miss"; target: EntityId; source: EntityId; skill?: SkillId; perfect?: true }
  /** Début d'une incantation, qui finit à `until` (temps serveur). */
  | { t: "event"; kind: "cast"; source: EntityId; target: EntityId | null; skill: SkillId; until: number }
  /** Incantation d'un monstre interrompue (2.25, Spell Breaker ou Land Protector) par le joueur `by`. */
  | { t: "event"; kind: "cast_cancel"; source: EntityId; by: EntityId; skill: SkillId }
  | { t: "event"; kind: "skill"; source: EntityId; target: EntityId | null; skill: SkillId }
  | { t: "event"; kind: "death"; target: EntityId; source?: EntityId }
  | { t: "event"; kind: "respawn"; target: EntityId }
  | { t: "event"; kind: "level_up"; target: EntityId; level: number }
  /** Niveau de métier atteint par la classe active de `target`. */
  | { t: "event"; kind: "job_level_up"; target: EntityId; job: Job; level: number }
  /** Coup bloqué (Rempart de chêne), renvoyé (Bouclier de Svalinn) ou encaissé à la place d'un allié. */
  | { t: "event"; kind: "blocked"; target: EntityId; source: EntityId; skill: SkillId }
  /**
   * Un état commence (`on`) ou cesse (`on: false` : expiré, soigné, cassé par un coup) sur `target`.
   * `source` = responsable, au début seulement. Contrat 2.12.
   */
  | { t: "event"; kind: "ailment"; target: EntityId; ailment: StatusAilment; on: boolean; source?: EntityId }
  | { t: "pong"; clientTime: number; serverTime: number }
  | {
      t: "error";
      code: "protocol_mismatch" | "bad_message" | "rate_limited" | "server_full" | "unauthorized";
      message: string;
      /** Délai conseillé avant de réessayer (`rate_limited`, `server_full`). */
      retryAfterMs?: number;
    };
