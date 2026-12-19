/**
 * Arbres de compétences des 18 classes (contrat 2.11), liste validée par le propriétaire le 16/12/2026
 * (`/mnt/project-files/metiers/arbres-proposition.md`, hors dépôt).
 *
 * Chaque entrée reprend la mécanique et les chiffres d'une compétence de Ragnarok pre-renewal (nommée en
 * commentaire pour la relecture, jamais affichée en jeu). Sans PM (choix du propriétaire) : chaque compétence a
 * une recharge, en plus du délai après lancer de Ragnarok. Adaptations à l'automatisation signalées en commentaire.
 */

import type { Race, WeaponType } from "../../../shared/protocol.ts";
import type { PassiveEffect, SkillSource } from "./skills.ts";

/** Portée de mêlée, en tuiles. */
export const MELEE_RANGE = 1.6;
/** Portée de base de l'arc, en tuiles (Œil de l'aigle l'allonge). Ragnarok : 9 cases, nos tuiles sont plus grandes. */
export const BOW_RANGE = 6;
/** Portée des sorts à distance (Ragnarok : 9 cases). */
const SPELL_RANGE = 6;
/** Rayon des chants et danses (Ragnarok : 9 × 9 cases). */
const SONG_RADIUS = 4;
/** Rayon des renforts de groupe (Ragnarok : tout l'écran). */
const PARTY_RADIUS = 7;

type Effects = SkillSource["effects"];

const BOW: WeaponType[] = ["bow"];
/** Lances à une et deux mains (Spear Mastery, Pierce, Brandish Spear… de Ragnarok). */
const SPEARS: WeaponType[] = ["spear_1h", "spear_2h"];
/** Armes de mêlée (tout sauf l'arc et l'instrument ; bâton et livre frappent au corps à corps comme dans Ragnarok). */
const MELEE_WEAPONS: WeaponType[] = ["sword_1h", "sword_2h", "spear_1h", "spear_2h", "mace", "axe_1h", "axe_2h", "staff", "dagger", "katar", "book", "knuckle"];
const UNDEAD_DEMON: Race[] = ["undead", "demon"];

/** Maîtrise d'arme : +`perLevel` ATK par niveau avec ces armes. */
function mastery(
  id: string,
  name: string,
  tree: SkillSource["tree"],
  perLevel: number,
  ws: WeaponType[],
  requires?: Record<string, number>,
  maxLevel = 10,
): SkillSource {
  return {
    id,
    name,
    tree,
    maxLevel,
    target: "passive",
    requires,
    passives: (lv) => [{ kind: "stat", stat: "atk", amount: perLevel * lv, weapons: ws }],
  };
}

function passive(id: string, name: string, tree: SkillSource["tree"], maxLevel: number, passives: (lv: number) => PassiveEffect[], requires?: Record<string, number>): SkillSource {
  return { id, name, tree, maxLevel, target: "passive", requires, passives };
}

/** Rune de trait (Fire Bolt, Cold Bolt, Lightning Bolt) : `lv` traits à 100 % de MATK. */
function bolt(id: string, name: string, element: "fire" | "water" | "wind" | "earth", requires?: Record<string, number>, maxLevel = 10): SkillSource {
  return {
    id,
    name,
    tree: id === "jord_spike" ? "runecaster" : "mage",
    maxLevel,
    target: "enemy",
    requires,
    element,
    damage: "magic",
    range: SPELL_RANGE,
    castMs: (lv) => 400 * lv,
    afterCastMs: (lv) => 500 + 100 * lv,
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: lv, element }],
  };
}

/** Chant ou danse du Skald : renfort du groupe autour de soi, un seul à la fois. */
function song(id: string, name: string, requires: Record<string, number>, effects: Effects, note?: string): SkillSource {
  return {
    id,
    name,
    tree: "skald",
    maxLevel: 10,
    target: "self",
    requires,
    song: true,
    range: 0,
    area: { radius: SONG_RADIUS, center: "self" },
    // Ragnarok : les chants du Barde exigent un instrument en main (2.23, Ragnarok strict).
    needs: { weapons: ["instrument"] },
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects,
    note,
  };
}

/** Arme élémentaire d'un allié (Endow) : 20 minutes, réussite de 60 % + 8 % par niveau. */
function endow(id: string, name: string, element: "fire" | "water" | "wind" | "earth", requires: Record<string, number>): SkillSource {
  return {
    id,
    name,
    tree: "vitki",
    maxLevel: 5,
    target: "ally",
    requires,
    range: 4,
    castMs: 3000,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "buff", flag: "endow", element, amount: 0, durationMs: 1_200_000, chancePct: Math.min(100, 60 + 8 * lv) }],
  };
}

/** Zone de soutien du Vitki (Volcano, Deluge, Violent Gale) : renfort des alliés autour de la cible. */
function land(id: string, name: string, requires: Record<string, number>, effects: Effects): SkillSource {
  return {
    id,
    name,
    tree: "vitki",
    maxLevel: 5,
    target: "self",
    requires,
    range: 0,
    area: { radius: 3, center: "self" },
    castMs: (lv) => 5000 - 500 * lv,
    cooldownMs: 10_000,
    afterCastMs: 2000,
    effects,
    note: "Zone au sol : agit sur les alliés présents au lancer.",
  };
}

/** Double frappe à l'arc (Double Strafe) : 2 flèches de 100 % + 10 % par niveau. */
function doubleStrafe(id: string, name: string, tree: SkillSource["tree"]): SkillSource {
  return {
    id,
    name,
    tree,
    maxLevel: 10,
    target: "enemy",
    damage: "physical",
    range: BOW_RANGE,
    // Règle des 60 % (18/12/2026) : l'archer, le plus rapide, tire sa Flèche de frêne toutes les 9 s.
    cooldownMs: 9000,
    needs: { weapons: BOW },
    effects: (lv) => [{ kind: "damage", type: "physical", hits: 2, pct: 100 + 10 * lv }],
  };
}

export const SKILL_TREE_SOURCES: SkillSource[] = [
  // ===== Attaque normale (hors arbre) ========================================
  {
    id: "attack",
    name: "Attaque",
    tree: null,
    maxLevel: 1,
    target: "enemy",
    basic: true,
    damage: "physical",
    range: MELEE_RANGE,
    effects: () => [{ kind: "damage", type: "physical", pct: 100 }],
  },

  // ===== Gardien (classe de départ) ===========================================
  // Armes des compétences reprises de Ragnarok à la lettre (choix de Gauthier du 19/12/2026, contrat 2.23).
  mastery("blade_mastery", "Maîtrise de la lame", "guardian", 4, ["dagger", "sword_1h"]), // Sword Mastery
  mastery("twohand_mastery", "Maîtrise à deux mains", "guardian", 4, ["sword_2h"], { blade_mastery: 1 }), // Two-Hand Sword Mastery
  passive("bear_breath", "Souffle de l'ours", "guardian", 10, (lv) => [{ kind: "regen", flat: 5 * lv, maxHpPermil: 2 * lv }]), // Increase HP Recovery
  {
    // Bash
    id: "shield_bash",
    name: "Coup de bouclier",
    tree: "guardian",
    maxLevel: 10,
    target: "enemy",
    damage: "physical",
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 30 * lv, hitPct: 5 * lv }],
  },
  {
    // Provoke, en zone chez nous (choix de Gauthier du 18/12/2026) : le gardien et ses évolutions provoquent le
    // paquet autour de la cible, le Rempart y gagne son rôle de tank de groupe.
    id: "tyr_challenge",
    name: "Défi de Týr",
    tree: "guardian",
    maxLevel: 10,
    target: "enemy",
    range: SPELL_RANGE,
    area: { radius: 3, center: "target" },
    cooldownMs: 8000,
    effects: (lv) => [
      { kind: "debuff", stat: "defense", pct: 5 + 5 * lv, durationMs: 30_000, chancePct: 50 + 3 * lv },
      { kind: "debuff", stat: "attack", pct: -(2 + 3 * lv), durationMs: 30_000, chancePct: 50 + 3 * lv },
      { kind: "taunt" },
    ],
  },
  {
    // Magnum Break
    id: "surt_burst",
    name: "Souffle de Surt",
    tree: "guardian",
    maxLevel: 10,
    target: "enemy",
    requires: { shield_bash: 5 },
    element: "fire",
    damage: "physical",
    range: 2,
    area: { radius: 2, center: "self" },
    cooldownMs: 4000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 20 * lv, hitPct: 10 * lv, element: "fire" }, { kind: "knockback", tiles: 2 }],
  },
  {
    // Endure (sans tressaillement chez nous : reste la MDEF)
    id: "ember_vow",
    name: "Serment de braise",
    tree: "guardian",
    maxLevel: 10,
    target: "self",
    range: 0,
    cooldownMs: 10_000,
    effects: (lv) => [{ kind: "buff", stat: "mdef", amount: lv, durationMs: 7000 + 3000 * lv }],
  },
  passive("berserkr_fury", "Fureur du berserkr", "guardian", 1, () => [{ kind: "lowHp", belowPct: 25, stat: "atkPct", amount: 32 }]), // Auto Berserk

  // ===== Rempart (évolution du gardien, Croisé) ===============================
  passive("heimdall_watch", "Veille de Heimdall", "bulwark", 10, (lv) => [
    { kind: "stat", stat: "maxHp", amount: 200 * lv },
    { kind: "elementResist", element: "holy", pct: 5 * lv },
  ]), // Faith
  mastery("spear_mastery", "Maîtrise de la lance", "bulwark", 4, SPEARS), // Spear Mastery
  {
    // Auto Guard
    id: "oak_wall",
    name: "Rempart de chêne",
    tree: "bulwark",
    maxLevel: 10,
    target: "self",
    range: 0,
    cooldownMs: 1000,
    needs: { shield: true },
    effects: (lv) => [{ kind: "buff", stat: "blockPct", amount: [5, 10, 14, 18, 21, 24, 26, 28, 29, 30][lv - 1]!, durationMs: 300_000 }],
  },
  {
    // Shield Charge
    id: "stunning_blow",
    name: "Heurt assourdissant",
    tree: "bulwark",
    maxLevel: 5,
    target: "enemy",
    requires: { oak_wall: 5 },
    damage: "physical",
    cooldownMs: 3000,
    needs: { shield: true },
    effects: (lv) => [
      { kind: "damage", type: "physical", pct: 100 + 20 * lv },
      { kind: "ailment", ailment: "stun", chancePct: 15 + 5 * lv, durationMs: 5000 },
      { kind: "knockback", tiles: 2 },
    ],
  },
  {
    // Shield Boomerang
    id: "shield_throw",
    name: "Vol du bouclier",
    tree: "bulwark",
    maxLevel: 5,
    target: "enemy",
    requires: { stunning_blow: 3 },
    damage: "physical",
    range: (lv) => 2 + lv,
    cooldownMs: 3000,
    needs: { shield: true },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 30 * lv }],
  },
  {
    // Reflect Shield
    id: "svalinn_shield",
    name: "Bouclier de Svalinn",
    tree: "bulwark",
    maxLevel: 10,
    target: "self",
    requires: { shield_throw: 3 },
    range: 0,
    cooldownMs: 1000,
    needs: { shield: true },
    effects: (lv) => [{ kind: "buff", stat: "reflectPct", amount: 10 + 3 * lv, durationMs: 300_000 }],
  },
  {
    // Heal (du Croisé)
    id: "yggdrasil_bark",
    name: "Écorce d'Yggdrasil",
    tree: "bulwark",
    maxLevel: 10,
    target: "ally",
    range: SPELL_RANGE,
    cooldownMs: 4000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "heal", factor: 4 + 8 * lv }],
  },
  {
    // Holy Cross
    id: "sowilo_strike",
    name: "Frappe de Sowilo",
    tree: "bulwark",
    maxLevel: 10,
    target: "enemy",
    requires: { heimdall_watch: 7 },
    element: "holy",
    damage: "physical",
    cooldownMs: 3000,
    effects: (lv) => [
      { kind: "damage", type: "physical", hits: 2, pct: 100 + 35 * lv, element: "holy" },
      { kind: "ailment", ailment: "blind", chancePct: 3 * lv, durationMs: 10_000 },
    ],
  },
  {
    // Grand Cross
    id: "sol_blaze",
    name: "Embrasement de Sól",
    tree: "bulwark",
    maxLevel: 10,
    target: "enemy",
    requires: { sowilo_strike: 6, heimdall_watch: 10 },
    element: "holy",
    damage: "physical",
    range: 2,
    area: { radius: 2, center: "self" },
    castMs: 3000,
    afterCastMs: 1500,
    cooldownMs: 8000,
    needs: { hpCostPct: 20 },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 40 * lv, addMatk: true, element: "holy", hitPct: 100 }],
  },
  {
    // Devotion
    id: "warden_oath",
    name: "Serment du gardien",
    tree: "bulwark",
    maxLevel: 5,
    target: "ally",
    requires: { svalinn_shield: 5, sol_blaze: 4 },
    range: (lv) => 4 + lv,
    cooldownMs: 3000,
    afterCastMs: 3000,
    effects: (lv) => [{ kind: "devotion", durationMs: 30_000 + 15_000 * lv, range: 4 + lv }],
    note: "Pas sur vous-même.",
  },
  {
    // Defender
    id: "shield_wall",
    name: "Mur de boucliers",
    tree: "bulwark",
    maxLevel: 5,
    target: "self",
    requires: { shield_throw: 1 },
    range: 0,
    cooldownMs: 1000,
    needs: { shield: true },
    effects: (lv) => [
      { kind: "buff", stat: "rangedReductionPct", amount: 5 + 15 * lv, durationMs: 180_000 },
      { kind: "buff", stat: "aspdPct", amount: -(25 - 5 * lv), durationMs: 180_000 },
      { kind: "buff", stat: "moveSpeedPct", amount: -33, durationMs: 180_000 },
    ],
  },
  {
    // Spear Quicken
    id: "gungnir_haste",
    name: "Ardeur de Gungnir",
    tree: "bulwark",
    maxLevel: 10,
    target: "self",
    requires: { spear_mastery: 10 },
    range: 0,
    cooldownMs: 1000,
    needs: { weapons: ["spear_2h"] },
    effects: (lv) => [{ kind: "buff", stat: "aspdPct", amount: 20 + lv, durationMs: 30_000 * lv, weapons: ["spear_2h"] }],
  },

  // ===== Fils du tonnerre (évolution du gardien, Chevalier) ===================
  mastery("hammer_mastery", "Maîtrise de la lance", "thunder", 4, SPEARS), // Spear Mastery
  {
    // Pierce
    id: "thunder_hammer",
    name: "Marteau tonnant",
    tree: "thunder",
    maxLevel: 10,
    target: "enemy",
    requires: { hammer_mastery: 1 },
    needs: { weapons: SPEARS },
    damage: "physical",
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 10 * lv, hitsBySize: { small: 1, medium: 2, large: 3 }, hitPct: 5 * lv }],
  },
  {
    // Spear Stab
    id: "magni_thrust",
    name: "Poussée de Magni",
    tree: "thunder",
    maxLevel: 10,
    target: "enemy",
    requires: { thunder_hammer: 5 },
    needs: { weapons: SPEARS },
    damage: "physical",
    range: 2.5,
    area: { radius: 1, center: "target" },
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 20 * lv }, { kind: "knockback", tiles: 4 }],
  },
  {
    // Spear Boomerang
    id: "storm_sky",
    name: "Ciel d'orage",
    tree: "thunder",
    maxLevel: 5,
    target: "enemy",
    requires: { thunder_hammer: 3 },
    needs: { weapons: SPEARS },
    damage: "physical",
    range: (lv) => 2 + lv,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 50 * lv }],
  },
  {
    // Brandish Spear
    id: "mjolnir_wave",
    name: "Onde de Mjöllnir",
    tree: "thunder",
    maxLevel: 10,
    target: "enemy",
    requires: { magni_thrust: 3 },
    needs: { weapons: SPEARS },
    damage: "physical",
    range: 2,
    area: { radius: 2, center: "self" },
    castMs: 700,
    cooldownMs: 4000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 20 * lv }],
  },
  {
    // Two-Hand Quicken (épée à deux mains seulement, Ragnarok strict du 19/12/2026).
    id: "modi_rage",
    name: "Rage de Módi",
    tree: "thunder",
    maxLevel: 10,
    target: "self",
    requires: { twohand_mastery: 1 },
    range: 0,
    cooldownMs: 1000,
    needs: { weapons: ["sword_2h"] },
    effects: (lv) => [{ kind: "buff", stat: "aspdPct", amount: 30, durationMs: 30_000 * lv, weapons: ["sword_2h"] }],
  },
  {
    // Auto Counter
    id: "thrud_counter",
    name: "Riposte de Thrúd",
    tree: "thunder",
    maxLevel: 5,
    target: "self",
    requires: { twohand_mastery: 1 },
    range: 0,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "buff", flag: "counter", amount: 0, durationMs: 400 * lv + 2000 }],
    note: "Chez nous, la garde dure 2 s de plus qu'en mêlée manuelle, pour l'auto-combat.",
  },
  {
    // Bowling Bash
    id: "asgard_wrath",
    name: "Colère de l'Ásgard",
    tree: "thunder",
    maxLevel: 10,
    target: "enemy",
    requires: { shield_bash: 10, surt_burst: 3, twohand_mastery: 5, modi_rage: 10, thrud_counter: 5 },
    damage: "physical",
    area: { radius: 1.5, center: "target" },
    castMs: 700,
    cooldownMs: 4000,
    effects: (lv) => [{ kind: "damage", type: "physical", hits: 2, pct: 100 + 40 * lv }, { kind: "knockback", tiles: 1 }],
  },
  {
    // Charge Attack
    id: "tanngrisnir_charge",
    name: "Charge de Tanngrisnir",
    tree: "thunder",
    maxLevel: 1,
    target: "enemy",
    damage: "physical",
    range: 9,
    castMs: 500,
    cooldownMs: 5000,
    effects: () => [{ kind: "charge" }, { kind: "damage", type: "physical", formula: "charge" }],
  },
  // ===== Archer (classe de départ) ============================================
  passive("owl_eye", "Œil de la chouette", "archer", 10, (lv) => [{ kind: "stat", stat: "dex", amount: lv }]), // Owl's Eye
  passive(
    "eagle_eye",
    "Œil de l'aigle",
    "archer",
    10,
    (lv) => [
      { kind: "range", tiles: 0.4 * lv, weapons: BOW },
      { kind: "stat", stat: "hit", amount: lv },
    ],
    { owl_eye: 3 },
  ), // Vulture's Eye
  {
    // Improve Concentration
    id: "skadi_focus",
    name: "Concentration de Skaði",
    tree: "archer",
    maxLevel: 10,
    target: "self",
    requires: { eagle_eye: 1 },
    range: 0,
    cooldownMs: 1000,
    effects: (lv) => [
      { kind: "buff", stat: "agi", ofBase: { attr: "agi", pct: 2 + lv }, durationMs: 40_000 + 20_000 * lv },
      { kind: "buff", stat: "dex", ofBase: { attr: "dex", pct: 2 + lv }, durationMs: 40_000 + 20_000 * lv },
    ],
  },
  doubleStrafe("ash_arrow", "Flèche de frêne", "archer"), // Double Strafe
  {
    // Arrow Shower
    id: "frost_volley",
    name: "Salve de givre",
    tree: "archer",
    maxLevel: 10,
    target: "enemy",
    requires: { ash_arrow: 5 },
    damage: "physical",
    range: BOW_RANGE,
    area: { radius: 1, center: "target" },
    cooldownMs: 5000,
    needs: { weapons: BOW },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 75 + 5 * lv }, { kind: "knockback", tiles: 2 }],
  },
  {
    // Arrow Repel
    id: "repel_arrow",
    name: "Flèche repoussante",
    tree: "archer",
    maxLevel: 1,
    target: "enemy",
    damage: "physical",
    range: BOW_RANGE,
    castMs: 1500,
    cooldownMs: 3000,
    needs: { weapons: BOW },
    effects: () => [{ kind: "damage", type: "physical", pct: 150 }, { kind: "knockback", tiles: 6 }],
  },

  // ===== Chasseur d'Ullr (évolution de l'archer, Chasseur) ====================
  passive("beast_bane", "Fléau des bêtes", "hunter", 10, (lv) => [{ kind: "raceAtk", races: ["brute", "insect"], atk: 4 * lv }]), // Beast Bane
  passive("huginn_bond", "Lien de Huginn", "hunter", 1, () => [{ kind: "raven" }], { beast_bane: 1 }), // Falconry Mastery
  {
    // Blitz Beat (et son déclenchement automatique : CHA × 0,3 % à l'arc)
    id: "huginn_strike",
    name: "Assaut de Huginn",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    requires: { huginn_bond: 1 },
    damage: "physical",
    range: (lv) => 4 + lv * 0.4,
    castMs: 1500,
    cooldownMs: 2000,
    afterCastMs: 1000,
    needs: { raven: true },
    effects: (lv) => [{ kind: "damage", type: "fixed", hits: lv, formula: "raven" }],
    passives: () => [{ kind: "proc", chancePct: "luk", weapons: BOW, cast: ["huginn_strike"] }],
    note: "Le corbeau frappe aussi de lui-même ; ses coups ne ratent jamais et ignorent la DEF.",
  },
  passive("steel_talons", "Serres d'acier", "hunter", 10, (lv) => [{ kind: "ravenAtk", flat: 3 * lv }], { huginn_strike: 5 }), // Steel Crow
  {
    // Ankle Snare. Pièges (2.22, choix de Gauthier du 18/12/2026) : posés au sol sur le chemin du monstre visé,
    // déclenchés par le premier monstre qui passe dessus (voir `TRAPS`).
    id: "gleipnir_snare",
    name: "Lien de Gleipnir",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    trap: true,
    range: 3,
    cooldownMs: 4000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "ailment", ailment: "root", chancePct: 100, durationMs: 4000 * lv }],
  },
  {
    // Land Mine
    id: "ember_trap",
    name: "Piège de braise",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    trap: true,
    element: "earth",
    range: 3,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "damage", type: "fixed", formula: "land_trap", element: "earth" },
      { kind: "ailment", ailment: "stun", chancePct: 30 + 5 * lv, durationMs: 5000 },
    ],
  },
  {
    // Freezing Trap
    id: "frost_trap",
    name: "Piège de givre",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    trap: true,
    requires: { gleipnir_snare: 1 },
    element: "water",
    damage: "physical",
    range: 3,
    area: { radius: 1, center: "target" },
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "damage", type: "physical", pct: 25 + 25 * lv, element: "water", hitPct: 100 },
      { kind: "ailment", ailment: "freeze", chancePct: 35 + 3 * lv, durationMs: 3000 * lv },
    ],
  },
  {
    // Sandman
    id: "sleep_trap",
    name: "Piège de Draumr",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    trap: true,
    requires: { gleipnir_snare: 1 },
    range: 3,
    area: { radius: 2, center: "target" },
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "ailment", ailment: "sleep", chancePct: 40 + 10 * lv, durationMs: 12_000 }],
  },
  {
    // Claymore Trap
    id: "shard_trap",
    name: "Piège à éclats",
    tree: "hunter",
    maxLevel: 5,
    target: "enemy",
    trap: true,
    requires: { ember_trap: 1, frost_trap: 1 },
    element: "fire",
    range: 3,
    area: { radius: 2, center: "target" },
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects: () => [{ kind: "damage", type: "fixed", formula: "claymore_trap", element: "fire" }],
  },
  {
    // Beast Strafing (sans lien d'âme)
    id: "ullr_shot",
    name: "Tir d'Ullr",
    tree: "hunter",
    maxLevel: 1,
    target: "enemy",
    requires: { ash_arrow: 10, beast_bane: 10 },
    damage: "physical",
    range: BOW_RANGE,
    cooldownMs: 2500,
    needs: { weapons: BOW },
    effects: () => [{ kind: "damage", type: "physical", hits: 2, pct: 100, strVsRaces: { races: ["brute", "insect"], pctPerStr: 8 } }],
  },
  {
    // Phantasmic Arrow
    id: "mist_piercer",
    name: "Trait perce-brume",
    tree: "hunter",
    maxLevel: 1,
    target: "enemy",
    damage: "physical",
    range: BOW_RANGE,
    cooldownMs: 2000,
    needs: { weapons: BOW },
    effects: () => [{ kind: "damage", type: "physical", pct: 150 }, { kind: "knockback", tiles: 3 }],
  },

  // ===== Mage (classe de départ) ==============================================
  bolt("kenaz_rune", "Rune de Kenaz", "fire"), // Fire Bolt
  bolt("hagalaz_rune", "Rune de Hagalaz", "water"), // Cold Bolt
  bolt("thurisaz_rune", "Rune de Thurisaz", "wind"), // Lightning Bolt
  {
    // Soul Strike
    id: "ansuz_rune",
    name: "Rune d'Ansuz",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    requires: { nauthiz_rune: 4 },
    element: "ghost",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: 500,
    afterCastMs: (lv) => 1200 + 100 * lv,
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: Math.floor((lv + 1) / 2), element: "ghost" }],
  },
  {
    // Napalm Beat
    id: "nauthiz_rune",
    name: "Rune de Nauthiz",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    element: "ghost",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 1, center: "target" },
    castMs: 1000,
    afterCastMs: (lv) => 1000 - 50 * lv,
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "magic", pct: 80 + 10 * lv, element: "ghost", split: true }],
  },
  {
    // Frost Diver
    id: "isa_rune",
    name: "Rune d'Isa",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    requires: { hagalaz_rune: 5 },
    element: "water",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: 800,
    afterCastMs: 1500,
    cooldownMs: 2000,
    effects: (lv) => [
      { kind: "damage", type: "magic", pct: 110 + 10 * lv, element: "water" },
      { kind: "ailment", ailment: "freeze", chancePct: 35 + 3 * lv, durationMs: 3000 * lv },
    ],
  },
  {
    // Fire Ball
    id: "ember_ball",
    name: "Boule de braise",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    requires: { kenaz_rune: 4 },
    element: "fire",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 2, center: "target" },
    castMs: (lv) => (lv <= 5 ? 1500 : 1000),
    afterCastMs: (lv) => (lv <= 5 ? 1500 : 1000),
    cooldownMs: 1500,
    effects: (lv) => [{ kind: "damage", type: "magic", pct: 70 + 10 * lv, element: "fire" }],
  },
  {
    // Safety Wall (remise le 19/12/2026, choix de Gauthier : vraie zone au sol, sans pierre bleue ni PM)
    id: "aegis_rune",
    name: "Rune d'Algiz",
    tree: "mage",
    maxLevel: 10,
    target: "ally",
    requires: { nauthiz_rune: 7, ansuz_rune: 5 },
    range: SPELL_RANGE,
    castMs: (lv) => [4000, 3500, 3000, 2500, 2000, 1500, 1000, 1000, 1000, 1000][lv - 1]!,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "ground", ground: "safety_wall", radius: 0.7, hits: lv + 1, durationMs: 5000 * lv }],
  },
  {
    // Fire Wall (remise le 19/12/2026 : mur de trois cases au sol entre le mage et le monstre)
    id: "muspell_wall",
    name: "Mur de Múspell",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    requires: { ember_ball: 5 },
    element: "fire",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: (lv) => 2000 - 150 * (lv - 1),
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "ground", ground: "fire_wall", radius: 0.6, hits: lv + 2, pct: 50, durationMs: (5 + lv) * 1000 }],
  },
  {
    // Thunderstorm
    id: "rumbling_sky",
    name: "Ciel grondant",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    requires: { thurisaz_rune: 4 },
    element: "wind",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 2, center: "target" },
    castMs: (lv) => 1000 * lv,
    afterCastMs: 2000,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: lv, pct: 80, element: "wind" }],
  },
  {
    // Stone Curse
    id: "stone_gaze",
    name: "Regard de pierre",
    tree: "mage",
    maxLevel: 10,
    target: "enemy",
    range: 2,
    castMs: 1000,
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "ailment", ailment: "stone", chancePct: 20 + 4 * lv, durationMs: 20_000 }],
  },
  {
    // Energy Coat (sans PM : réduction fixe)
    id: "seidr_mantle",
    name: "Manteau de seiðr",
    tree: "mage",
    maxLevel: 1,
    target: "self",
    range: 0,
    castMs: 5000,
    cooldownMs: 1000,
    effects: () => [{ kind: "buff", stat: "damageReductionPct", amount: 30, durationMs: 300_000 }],
    note: "Sans PM chez nous : réduction fixe de 30 %, le maximum de Ragnarok (6 à 30 % selon les PM restants).",
  },

  // ===== Runiste (évolution du mage, Sorcier) =================================
  {
    // Sightrasher
    id: "logi_flames",
    name: "Flammes de Logi",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { kenaz_rune: 1 },
    element: "fire",
    damage: "magic",
    range: 2.5,
    area: { radius: 2.5, center: "self" },
    castMs: 500,
    afterCastMs: 2000,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "magic", pct: 100 + 20 * lv, element: "fire" }, { kind: "knockback", tiles: 3 }],
  },
  {
    // Jupitel Thunder
    id: "fjorgyn_thunder",
    name: "Foudre de Fjörgyn",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { thurisaz_rune: 1, ansuz_rune: 1 },
    element: "wind",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: (lv) => 2000 + 500 * lv,
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: lv + 2, element: "wind" }, { kind: "knockback", tiles: Math.min(4, 1 + Math.floor(lv / 3)) }],
  },
  {
    // Lord of Vermilion
    id: "thor_wrath",
    name: "Courroux de Thor",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { fjorgyn_thunder: 5 },
    element: "wind",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 3.5, center: "target" },
    castMs: (lv) => 15_000 - 500 * lv,
    afterCastMs: 5000,
    cooldownMs: 5000,
    effects: (lv) => [
      { kind: "damage", type: "magic", hits: 4, pct: 80 + 20 * lv, element: "wind" },
      { kind: "ailment", ailment: "blind", chancePct: 4 * lv, durationMs: 15_000 },
    ],
  },
  {
    // Meteor Storm
    id: "muspell_blaze",
    name: "Brasier de Muspell",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { logi_flames: 2 },
    element: "fire",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 3, center: "target" },
    castMs: 15_000,
    afterCastMs: (lv) => 2000 + 500 * lv,
    cooldownMs: 3000,
    effects: (lv) => [
      { kind: "damage", type: "magic", hits: Math.floor((lv + 2) / 2), element: "fire" },
      { kind: "ailment", ailment: "stun", chancePct: 3 * lv, durationMs: 5000 },
    ],
  },
  {
    // Storm Gust : 10 coups sur la durée
    id: "rune_storm",
    name: "Tempête de runes",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { isa_rune: 1, fjorgyn_thunder: 3 },
    element: "water",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 3.5, center: "target" },
    castMs: (lv) => 5000 + 1000 * lv,
    afterCastMs: 5000,
    cooldownMs: 5000,
    effects: (lv) => [
      { kind: "dot", type: "magic", pct: 10 * (100 + 40 * lv), durationMs: 5000, element: "water" },
      { kind: "ailment", ailment: "freeze", chancePct: 66, durationMs: 12_000 },
    ],
  },
  {
    // Water Ball
    id: "laguz_rune",
    name: "Rune de Laguz",
    tree: "runecaster",
    maxLevel: 5,
    target: "enemy",
    requires: { hagalaz_rune: 1, thurisaz_rune: 1 },
    element: "water",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: (lv) => 1000 * lv,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: [1, 4, 9, 9, 25][lv - 1]!, pct: 100 + 30 * lv, element: "water" }],
  },
  {
    // Frost Nova
    id: "niflheim_breath",
    name: "Souffle de Niflheim",
    tree: "runecaster",
    maxLevel: 10,
    target: "enemy",
    requires: { isa_rune: 1 },
    element: "water",
    damage: "magic",
    range: 2.5,
    area: { radius: 2.5, center: "self" },
    castMs: (lv) => 6000 - 400 * lv,
    afterCastMs: 1000,
    cooldownMs: 2000,
    effects: (lv) => [
      { kind: "damage", type: "magic", pct: 66 + 7 * lv, element: "water" },
      { kind: "ailment", ailment: "freeze", chancePct: 38 + 5 * lv, durationMs: 3000 * lv },
    ],
  },
  bolt("jord_spike", "Pic de Jörð", "earth", undefined, 5), // Earth Spike
  {
    // Heaven's Drive
    id: "jord_quake",
    name: "Fracas de Jörð",
    tree: "runecaster",
    maxLevel: 5,
    target: "enemy",
    requires: { jord_spike: 3 },
    element: "earth",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 2, center: "target" },
    castMs: (lv) => 1000 * lv,
    afterCastMs: 1000,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: lv, pct: 125, element: "earth" }],
  },
  {
    // Quagmire
    id: "hel_mire",
    name: "Marais de Hel",
    tree: "runecaster",
    maxLevel: 5,
    target: "enemy",
    requires: { jord_quake: 1 },
    range: SPELL_RANGE,
    area: { radius: 2, center: "target" },
    cooldownMs: 4000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "debuff", stat: "speed", pct: 10 * lv, durationMs: 5000 * lv },
      { kind: "debuff", stat: "defense", pct: 5 * lv, durationMs: 5000 * lv },
    ],
    note: "Ragnarok baisse l'AGI et la DEX : chez nous, la vitesse et la FLEE (via la DEF douce) des monstres.",
  },

  // ===== Soutien (classe de départ, Acolyte) ==================================
  passive("frigg_ward", "Protection de Frigg", "support", 10, (lv) => [{ kind: "raceReduce", races: UNDEAD_DEMON, flat: 3 * lv }]), // Divine Protection
  passive("draugr_bane", "Fléau des draugar", "support", 10, (lv) => [{ kind: "raceAtk", races: UNDEAD_DEMON, atk: 3 * lv }], { frigg_ward: 3 }), // Demon Bane
  {
    // Heal
    id: "eir_breath",
    name: "Souffle d'Eir",
    tree: "support",
    maxLevel: 10,
    target: "ally",
    range: SPELL_RANGE,
    cooldownMs: 2000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "heal", factor: 4 + 8 * lv }],
  },
  {
    // Increase AGI
    id: "hermod_haste",
    name: "Célérité de Hermóðr",
    tree: "support",
    maxLevel: 10,
    target: "ally",
    requires: { eir_breath: 3 },
    range: SPELL_RANGE,
    castMs: 1000,
    cooldownMs: 2000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "buff", stat: "agi", amount: 2 + 2 * lv, durationMs: 40_000 + 20_000 * lv },
      { kind: "buff", stat: "moveSpeedPct", amount: 25, durationMs: 40_000 + 20_000 * lv },
      { kind: "buff", stat: "aspdPct", amount: 3 * lv, durationMs: 40_000 + 20_000 * lv },
    ],
  },
  {
    // Decrease AGI
    id: "loki_shackles",
    name: "Entraves de Loki",
    tree: "support",
    maxLevel: 10,
    target: "enemy",
    requires: { hermod_haste: 1 },
    range: SPELL_RANGE,
    castMs: 1000,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "debuff", stat: "speed", pct: 25, durationMs: 10_000 + 2000 * lv, chancePct: 40 + 2 * lv }],
  },
  {
    // Angelus
    id: "sif_aegis",
    name: "Égide de Sif",
    tree: "support",
    maxLevel: 10,
    target: "self",
    requires: { frigg_ward: 3 },
    range: 0,
    area: { radius: PARTY_RADIUS, center: "self" },
    cooldownMs: 5000,
    afterCastMs: 3500,
    effects: (lv) => [{ kind: "buff", stat: "defSoft", ofBase: { attr: "vit", pct: 5 * lv }, durationMs: 30_000 * lv }],
    note: "Ragnarok : +5 % de DEF de VIT par niveau ; chez nous, une part de la VIT de base en DEF douce.",
  },
  {
    // Blessing
    id: "eir_blessing",
    name: "Bénédiction d'Eir",
    tree: "support",
    maxLevel: 10,
    target: "ally",
    requires: { frigg_ward: 5 },
    range: SPELL_RANGE,
    cooldownMs: 2000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "buff", stat: "str", amount: 2 * lv, durationMs: 40_000 + 20_000 * lv },
      { kind: "buff", stat: "int", amount: 2 * lv, durationMs: 40_000 + 20_000 * lv },
      { kind: "buff", stat: "dex", amount: 2 * lv, durationMs: 40_000 + 20_000 * lv },
    ],
  },
  {
    // Cure
    id: "frigg_hand",
    name: "Main de Frigg",
    tree: "support",
    maxLevel: 1,
    target: "ally",
    requires: { eir_breath: 2 },
    range: SPELL_RANGE,
    cooldownMs: 2000,
    afterCastMs: 1000,
    // Cure de Ragnarok : silence, cécité, confusion.
    effects: () => [{ kind: "cure", ailments: ["silence", "blind", "confusion"] }],
  },
  {
    // Holy Light
    id: "seidr_spark",
    name: "Étincelle de seiðr",
    tree: "support",
    maxLevel: 1,
    target: "enemy",
    element: "holy",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: 2000,
    cooldownMs: 1000,
    effects: () => [{ kind: "damage", type: "magic", pct: 125, element: "holy" }],
  },

  // ===== Völva (évolution du soutien, Prêtre) =================================
  mastery("mace_mastery", "Maîtrise de la masse", "volva", 3, ["mace"]), // Mace Mastery
  {
    // Impositio Manus
    id: "battle_chant",
    name: "Chant de bataille",
    tree: "volva",
    maxLevel: 5,
    target: "ally",
    range: SPELL_RANGE,
    cooldownMs: 3000,
    afterCastMs: 3000,
    effects: (lv) => [{ kind: "buff", stat: "atk", amount: 5 * lv, durationMs: 60_000 }],
  },
  {
    // Suffragium
    id: "saga_inspiration",
    name: "Inspiration de Saga",
    tree: "volva",
    maxLevel: 3,
    target: "ally",
    requires: { battle_chant: 2 },
    range: SPELL_RANGE,
    cooldownMs: 2000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "buff", stat: "castPct", amount: 15 * lv, flag: "next_cast", durationMs: 40_000 - 10_000 * lv }],
  },
  {
    // Aspersio
    id: "mimir_water",
    name: "Eau de Mímir",
    tree: "volva",
    maxLevel: 5,
    target: "ally",
    requires: { battle_chant: 3 },
    range: SPELL_RANGE,
    castMs: 2000,
    cooldownMs: 3000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "buff", flag: "endow", element: "holy", amount: 0, durationMs: 30_000 + 30_000 * lv }],
  },
  {
    // Kyrie Eleison
    id: "disir_veil",
    name: "Voile des dísir",
    tree: "volva",
    maxLevel: 10,
    target: "ally",
    requires: { sif_aegis: 2 },
    range: SPELL_RANGE,
    castMs: 2000,
    cooldownMs: 3000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "barrier", hpPct: 10 + 2 * lv, hits: Math.floor(lv / 2) + 5, durationMs: 120_000 }],
  },
  {
    // Gloria
    id: "bragi_hymn",
    name: "Hymne de Bragi",
    tree: "volva",
    maxLevel: 5,
    target: "self",
    requires: { disir_veil: 4 },
    range: 0,
    area: { radius: PARTY_RADIUS, center: "self" },
    cooldownMs: 5000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "buff", stat: "luk", amount: 30, durationMs: 5000 + 5000 * lv }],
  },
  {
    // Sanctuary (zone posée sous l'allié visé ; agit sur les alliés présents au lancer)
    id: "urd_spring",
    name: "Source d'Urd",
    tree: "volva",
    maxLevel: 10,
    target: "ally",
    requires: { eir_breath: 1 },
    range: SPELL_RANGE,
    area: { radius: 2, center: "target" },
    castMs: 5000,
    cooldownMs: 6000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "hot", flat: [100, 200, 300, 400, 500, 600, 777, 777, 777, 777][lv - 1]!, durationMs: 4000 + 3000 * lv }],
  },
  {
    // Resurrection
    id: "valhalla_return",
    name: "Retour du Valhöll",
    tree: "volva",
    maxLevel: 4,
    target: "ally",
    range: SPELL_RANGE,
    castMs: (lv) => [6000, 4000, 2000, 0][lv - 1]!,
    cooldownMs: 3000,
    afterCastMs: 0,
    effects: (lv) => [{ kind: "resurrect", hpPct: [10, 30, 50, 80][lv - 1]! }],
  },
  {
    // Turn Undead (remise le 19/12/2026, choix de Gauthier)
    id: "draugr_rest",
    name: "Repos des draugar",
    tree: "volva",
    maxLevel: 10,
    target: "enemy",
    requires: { valhalla_return: 1, vidar_seal: 3 },
    element: "holy",
    damage: "magic",
    range: SPELL_RANGE,
    castMs: 1000,
    afterCastMs: 3000,
    cooldownMs: 3000,
    effects: () => [{ kind: "turn_undead" }],
  },
  {
    // Lex Divina
    id: "vidar_seal",
    name: "Sceau de Víðarr",
    tree: "volva",
    maxLevel: 10,
    target: "enemy",
    range: SPELL_RANGE,
    cooldownMs: 3000,
    afterCastMs: 3000,
    effects: (lv) => [{ kind: "ailment", ailment: "silence", chancePct: 100, durationMs: lv <= 5 ? 25_000 + 5000 * lv : 60_000 }],
  },
  {
    // Lex Aeterna
    id: "norn_mark",
    name: "Marque des Nornes",
    tree: "volva",
    maxLevel: 1,
    target: "enemy",
    requires: { vidar_seal: 5 },
    range: SPELL_RANGE,
    cooldownMs: 3000,
    afterCastMs: 3000,
    effects: () => [{ kind: "mark" }],
  },
  {
    // Magnus Exorcismus
    id: "forseti_judgment",
    name: "Jugement de Forseti",
    tree: "volva",
    maxLevel: 10,
    target: "enemy",
    requires: { norn_mark: 1 },
    element: "holy",
    damage: "magic",
    range: SPELL_RANGE,
    area: { radius: 3, center: "target" },
    castMs: 15_000,
    afterCastMs: 4000,
    cooldownMs: 6000,
    effects: (lv) => [{ kind: "damage", type: "magic", hits: lv, element: "holy", onlyRaces: UNDEAD_DEMON }],
  },

  // ===== Valkyrie (évolution du soutien, Moine) ===============================
  mastery("valkyrie_grip", "Poigne de valkyrie", "valkyrie", 3, ["knuckle"], { draugr_bane: 10, frigg_ward: 10 }), // Iron Fists
  {
    // Summon Spirit Sphere
    id: "swan_feathers",
    name: "Plumes de cygne",
    tree: "valkyrie",
    maxLevel: 5,
    target: "self",
    requires: { valkyrie_grip: 2 },
    range: 0,
    castMs: 1000,
    cooldownMs: 0,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "spheres", count: 1, max: lv }],
  },
  {
    // Raging Trifecta Blow
    id: "skogul_strike",
    name: "Frappe de Skögul",
    tree: "valkyrie",
    maxLevel: 10,
    target: "passive",
    requires: { wing_dodge: 5 },
    passives: (lv) => [{ kind: "proc", chancePct: 30 - lv, hits: 3, pct: 100 + 20 * lv, chain: "gondul_chain" }],
  },
  passive("wing_dodge", "Pas de valkyrie", "valkyrie", 10, (lv) => [{ kind: "stat", stat: "flee", amount: Math.floor(1.5 * lv) }], {
    valkyrie_grip: 5,
    swan_feathers: 5,
  }), // Dodge
  {
    // Raging Quadruple Blow (enchaîné après un triple coup)
    id: "gondul_chain",
    name: "Enchaînement de Göndul",
    tree: "valkyrie",
    maxLevel: 5,
    target: "enemy",
    chained: true,
    requires: { skogul_strike: 5 },
    damage: "physical",
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "physical", hits: 4, pct: 50 + 12.5 * lv }],
    note: "Après chaque triple coup.",
  },
  {
    // Raging Thrust (enchaîné après Göndul)
    id: "hrist_finish",
    name: "Coup final de Hrist",
    tree: "valkyrie",
    maxLevel: 5,
    target: "enemy",
    chained: true,
    requires: { gondul_chain: 3 },
    damage: "physical",
    area: { radius: 1.5, center: "target" },
    cooldownMs: 1000,
    needs: { spheres: 1 },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 300 + 60 * lv }],
    note: "Après l'Enchaînement de Göndul.",
  },
  {
    // Occult Impaction (Investigate)
    id: "brynhild_blow",
    name: "Coup de Brynhild",
    tree: "valkyrie",
    maxLevel: 5,
    target: "enemy",
    requires: { swan_feathers: 5 },
    damage: "physical",
    cooldownMs: 2000,
    castMs: 1000,
    needs: { spheres: 1 },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 75 * lv, byDef: true, hitPct: 100 }],
  },
  {
    // Throw Spirit Sphere (Finger Offensive)
    id: "feather_volley",
    name: "Volée de plumes",
    tree: "valkyrie",
    maxLevel: 5,
    target: "enemy",
    requires: { brynhild_blow: 3 },
    damage: "physical",
    range: SPELL_RANGE,
    castMs: (lv) => 1000 + 1000 * lv,
    cooldownMs: 2000,
    needs: { spheres: "all" },
    effects: (lv) => [{ kind: "damage", type: "physical", hits: lv, pct: 100 + 50 * lv }],
    note: "Un coup par plume consommée, niveau au plus.",
  },
  {
    // Mental Strength (Steel Body)
    id: "hildr_aegis",
    name: "Égide de Hildr",
    tree: "valkyrie",
    maxLevel: 5,
    target: "self",
    requires: { hrist_finish: 3 },
    range: 0,
    castMs: 5000,
    cooldownMs: 3000,
    needs: { spheres: 5 },
    effects: (lv) => [
      { kind: "buff", stat: "def", amount: 90, durationMs: 30_000 * lv, flag: "immobile" },
      { kind: "buff", stat: "mdef", amount: 90, durationMs: 30_000 * lv },
      { kind: "buff", stat: "aspdPct", amount: -25, durationMs: 30_000 * lv },
    ],
  },
  {
    // Critical Explosion (Fury)
    id: "freyja_oath",
    name: "Serment de Freyja",
    tree: "valkyrie",
    maxLevel: 5,
    target: "self",
    requires: { swan_feathers: 5 },
    range: 0,
    cooldownMs: 3000,
    needs: { spheres: 5 },
    effects: (lv) => [{ kind: "buff", stat: "crit", amount: 75 + 25 * lv, flag: "fury", durationMs: 180_000 }],
  },
  {
    // Asura Strike
    id: "gunnr_lance",
    name: "Lance de Gunnr",
    tree: "valkyrie",
    maxLevel: 5,
    target: "enemy",
    requires: { freyja_oath: 3, feather_volley: 3 },
    damage: "physical",
    castMs: (lv) => 4500 - 500 * lv,
    cooldownMs: 30_000,
    afterCastMs: 3000,
    needs: { spheres: "all", buff: "freyja_oath" },
    effects: () => [{ kind: "damage", type: "fixed", formula: "asura" }],
    note: "Met fin au Serment de Freyja. Sans PM chez nous : longue recharge (30 s).",
  },

  // ===== Skald (évolution de l'archer, Barde et Danseuse) =====================
  passive("lyre_lesson", "Leçon de lyre", "skald", 10, (lv) => [{ kind: "stat", stat: "atk", amount: 3 * lv, weapons: ["instrument"] }]), // Music Lessons
  {
    // Melody Strike
    id: "lyre_shot",
    name: "Trait de lyre",
    tree: "skald",
    maxLevel: 5,
    target: "enemy",
    requires: { lyre_lesson: 3 },
    damage: "physical",
    range: BOW_RANGE,
    cooldownMs: 2000,
    castMs: 1500,
    needs: { weapons: ["instrument"] },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 160 + 40 * lv }],
  },
  {
    // Dissonance : coups fixes toutes les 3 s pendant 30 s
    id: "dissonance",
    name: "Discordance",
    tree: "skald",
    maxLevel: 5,
    target: "enemy",
    requires: { lyre_lesson: 1 },
    range: SONG_RADIUS,
    area: { radius: SONG_RADIUS, center: "self" },
    needs: { weapons: ["instrument"] },
    cooldownMs: 10_000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "dot", type: "fixed", flat: 10 * (30 + 10 * lv), durationMs: 30_000 }],
    note: "+3 dégâts par coup par niveau de Leçon de lyre.",
  },
  {
    // Unbarring Octave (Frost Joker)
    id: "loki_jest",
    name: "Farce de Loki",
    tree: "skald",
    maxLevel: 5,
    target: "enemy",
    requires: { dissonance: 1 },
    range: 6,
    area: { radius: 6, center: "self" },
    cooldownMs: 6000,
    afterCastMs: 4000,
    effects: (lv) => [{ kind: "ailment", ailment: "freeze", chancePct: 15 + 5 * lv, durationMs: 9000 }],
  },
  song("wind_tune", "Air du vent", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "flee", amount: lv, scale: { attr: "agi", per: 10 }, durationMs: 60_000 },
    { kind: "buff", stat: "perfectDodge", amount: Math.floor((lv + 1) / 2) * 10, durationMs: 60_000 },
  ]), // Perfect Tablature (Whistle)
  song("dusk_song", "Chant du crépuscule", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "aspdPct", amount: 10 + lv, scale: { attr: "agi", per: 20 }, durationMs: 60_000 },
  ]), // Impressive Riff (Assassin Cross of Sunset)
  song("kvasir_poem", "Poème de Kvasir", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "castPct", amount: 3 * lv, scale: { attr: "dex", per: 10 }, lesson: 1, durationMs: 60_000 },
    { kind: "buff", stat: "delayPct", amount: lv < 10 ? 3 * lv : 50, scale: { attr: "int", per: 5 }, lesson: 2, durationMs: 60_000 },
  ]), // Magic Strings (Poem of Bragi)
  song("idunn_fruit", "Fruit d'Iðunn", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "maxHpPct", amount: 5 + 2 * lv, scale: { attr: "vit", per: 10 }, durationMs: 60_000 },
    { kind: "hot", flat: Math.round((30 + 5 * lv) / 6), durationMs: 60_000 },
  ]), // Song of Lutie (Apple of Idun)
  song("focus_hum", "Fredonnement", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "hit", amount: 2 * lv, scale: { attr: "dex", per: 10 }, lesson: 1, durationMs: 60_000 },
  ]), // Focus Ballet (Humming)
  song("fulla_kiss", "Baiser de Fulla", { dissonance: 3 }, (lv) => [
    { kind: "buff", stat: "crit", amount: 10 * (10 + lv), scale: { attr: "luk", per: 1 }, durationMs: 60_000 },
  ]), // Lady Luck (Fortune's Kiss)
  {
    // Slow Grace (Please Don't Forget Me) : monstres proches plus lents
    id: "oblivion_lament",
    name: "Complainte d'oubli",
    tree: "skald",
    maxLevel: 10,
    target: "enemy",
    requires: { dissonance: 3 },
    song: true,
    range: SONG_RADIUS,
    area: { radius: SONG_RADIUS, center: "self" },
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "debuff", stat: "speed", pct: 10 + 3 * lv, durationMs: 60_000 }],
  },

  // ===== Vitki (évolution du mage, Sage) ======================================
  passive("book_mastery", "Savoir des runes", "vitki", 10, (lv) => [
    { kind: "stat", stat: "atk", amount: 3 * lv, weapons: ["book"] },
    { kind: "stat", stat: "aspdPct", amount: Math.floor(lv / 2), weapons: ["book"] },
  ]), // Study
  passive(
    "auto_galdr",
    "Galdr spontané",
    "vitki",
    10,
    // Choix de Gauthier du 18/12/2026 : le Vitki est un mage de combat. 3 % par niveau (30 % au niveau 10, Ragnarok
    // plafonne bien plus bas) et la rune part à son niveau appris (Ragnarok : niveau de Hindsight / 2).
    (lv) => [{ kind: "proc", chancePct: 3 * lv, cast: ["kenaz_rune", "hagalaz_rune", "thurisaz_rune"] }],
    { book_mastery: 4 },
  ), // Hindsight (Auto Spell)
  {
    // Magic Rod (remise le 19/12/2026 ; sans PM : rend en PV 20 % par niveau des dégâts du sort absorbé)
    id: "galdr_staff",
    name: "Bâton d'absorption",
    tree: "vitki",
    maxLevel: 5,
    target: "self",
    range: 0,
    cooldownMs: 1000,
    effects: (lv) => [{ kind: "buff", flag: "magic_rod", durationMs: 400 + 200 * lv }],
  },
  {
    // Land Protector (remise le 19/12/2026 : zone au sol où les monstres ne lancent plus de compétences)
    id: "yggdrasil_ward",
    name: "Garde d'Yggdrasil",
    tree: "vitki",
    maxLevel: 5,
    target: "self",
    requires: { muspell_land: 3, aegir_flood: 3, kari_gale: 3 },
    range: 0,
    castMs: 5000,
    cooldownMs: 10_000,
    effects: (lv) => [{ kind: "ground", ground: "land_protector", radius: [3.5, 3.5, 4.5, 4.5, 5.5][lv - 1]!, durationMs: (165 + 45 * (lv - 1)) * 1000 }],
  },
  {
    // Spell Breaker (remise le 19/12/2026, choix de Gauthier ; sans PM : interrompt, et draine des PV au niveau 5)
    id: "galdr_breaker",
    name: "Brise-galdr",
    tree: "vitki",
    maxLevel: 5,
    target: "enemy",
    requires: { galdr_staff: 1 },
    range: 9,
    castMs: 700,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "spell_break", drainPct: lv >= 5 ? 2 : 0 }],
  },
  endow("fire_endow", "Arme de Kenaz", "fire", { kenaz_rune: 1, book_mastery: 5 }), // Endow Blaze
  endow("water_endow", "Arme de Hagalaz", "water", { hagalaz_rune: 1, book_mastery: 5 }), // Endow Tsunami
  endow("wind_endow", "Arme de Thurisaz", "wind", { thurisaz_rune: 1, book_mastery: 5 }), // Endow Tornado
  endow("earth_endow", "Arme de Jera", "earth", { stone_gaze: 1, book_mastery: 5 }), // Endow Quake
  passive(
    "wyrm_lore",
    "Savoir des wyrms",
    "vitki",
    5,
    (lv) => [
      { kind: "stat", stat: "int", amount: Math.ceil(lv / 2) },
      { kind: "raceDamage", races: ["dragon"], pct: 4 * lv },
    ],
    { book_mastery: 9 },
  ), // Dragonology
  land("muspell_land", "Terre de Múspell", { fire_endow: 2 }, (lv) => [{ kind: "buff", stat: "atk", amount: 10 * lv, durationMs: 60_000 * lv }]), // Volcano
  land("aegir_flood", "Flots d'Ægir", { water_endow: 2 }, (lv) => [
    { kind: "buff", stat: "maxHpPct", amount: [5, 9, 12, 14, 15][lv - 1]!, durationMs: 60_000 * lv },
  ]), // Deluge
  land("kari_gale", "Bourrasque de Kári", { wind_endow: 2 }, (lv) => [{ kind: "buff", stat: "flee", amount: 3 * lv, durationMs: 60_000 * lv }]), // Violent Gale
  {
    // Dispell
    id: "dispel",
    name: "Dissipation",
    tree: "vitki",
    maxLevel: 5,
    target: "enemy",
    requires: { auto_galdr: 1 },
    range: SPELL_RANGE,
    castMs: 2000,
    cooldownMs: 3000,
    afterCastMs: 2000,
    effects: (lv) => [{ kind: "dispel", chancePct: 50 + 10 * lv }],
  },

  // ===== Voleur (classe de départ) ============================================
  passive("double_attack", "Double frappe", "thief", 10, (lv) => [{ kind: "proc", chancePct: 5 * lv, weapons: ["dagger"], hits: 2, pct: 200 }]), // Double Attack
  passive("fox_dodge", "Esquive du renard", "thief", 10, (lv) => [{ kind: "stat", stat: "flee", amount: 3 * lv }]), // Improve Dodge
  {
    // Steal
    id: "pilfer",
    name: "Larcin",
    tree: "thief",
    maxLevel: 10,
    target: "enemy",
    cooldownMs: 2000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "steal", chancePct: 4 + 6 * lv }],
  },
  {
    // Hiding
    id: "hide",
    name: "Fondu dans l'ombre",
    tree: "thief",
    maxLevel: 10,
    target: "self",
    requires: { pilfer: 5 },
    range: 0,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "hide", durationMs: 30_000 * lv, move: false }],
    note: "Les insectes et les démons vous voient quand même.",
  },
  {
    // Envenom
    id: "viper_bite",
    name: "Morsure de vipère",
    tree: "thief",
    maxLevel: 10,
    target: "enemy",
    element: "poison",
    damage: "physical",
    cooldownMs: 2000,
    effects: (lv) => [
      { kind: "damage", type: "physical", pct: 100, flat: 15 * lv, element: "poison" },
      { kind: "ailment", ailment: "poison", chancePct: 10 + 4 * lv, durationMs: 30_000 },
    ],
  },
  {
    // Detoxify
    id: "antidote",
    name: "Antidote",
    tree: "thief",
    maxLevel: 1,
    target: "ally",
    requires: { viper_bite: 3 },
    range: SPELL_RANGE,
    cooldownMs: 2000,
    effects: () => [{ kind: "cure", ailments: ["poison"] }],
  },
  {
    // Sand Attack
    id: "sand_throw",
    name: "Poignée de sable",
    tree: "thief",
    maxLevel: 1,
    target: "enemy",
    element: "earth",
    damage: "physical",
    cooldownMs: 3000,
    effects: () => [
      { kind: "damage", type: "physical", pct: 130, element: "earth" },
      { kind: "ailment", ailment: "blind", chancePct: 20, durationMs: 15_000 },
    ],
  },
  {
    // Throw Stone
    id: "stone_throw",
    name: "Jet de pierre",
    tree: "thief",
    maxLevel: 1,
    target: "enemy",
    range: 5,
    cooldownMs: 2000,
    effects: () => [
      { kind: "damage", type: "fixed", flat: 50 },
      { kind: "ailment", ailment: "stun", chancePct: 3, durationMs: 5000 },
    ],
  },

  // ===== Ombrelame (évolution du voleur, Assassin) ============================
  mastery("katar_mastery", "Maîtrise du katar", "shadowblade", 3, ["katar"]), // Katar Mastery
  // Righthand / Lefthand Mastery (2.23) : une vraie arme en main gauche (`DUAL_WIELD`), chaque main frappe.
  passive("dual_wield", "Maîtrise de la main droite", "shadowblade", 5, (lv) => [{ kind: "hand", hand: "right", pct: 50 + 10 * lv }]), // Righthand Mastery
  passive("left_hand", "Maîtrise de la main gauche", "shadowblade", 5, (lv) => [{ kind: "hand", hand: "left", pct: 30 + 10 * lv }], { dual_wield: 2 }), // Lefthand Mastery
  {
    // Cloaking
    id: "cloaking",
    name: "Pas d'ombre",
    tree: "shadowblade",
    maxLevel: 10,
    target: "self",
    requires: { hide: 2 },
    range: 0,
    cooldownMs: 2000,
    effects: (lv) => [{ kind: "hide", durationMs: 10_000 * lv, move: true }],
  },
  {
    // Sonic Blow
    id: "fenrir_fangs",
    name: "Crocs de Fenrir",
    tree: "shadowblade",
    maxLevel: 10,
    target: "enemy",
    requires: { katar_mastery: 4 },
    damage: "physical",
    cooldownMs: 2000,
    afterCastMs: 2000,
    needs: { weapons: ["katar"] },
    effects: (lv) => [
      { kind: "damage", type: "physical", hits: 8, pct: (300 + 50 * lv) / 8 },
      { kind: "ailment", ailment: "stun", chancePct: 10 + 2 * lv, durationMs: 5000 },
    ],
  },
  passive(
    "fenrir_hunger",
    "Faim de Fenrir",
    "shadowblade",
    1,
    () => [{ kind: "skillBoost", skill: "fenrir_fangs", pct: 50, hitPct: 50 }],
    { fenrir_fangs: 10 },
  ), // Sonic Acceleration
  {
    // Grimtooth
    id: "shadow_bite",
    name: "Morsure de l'ombre",
    tree: "shadowblade",
    maxLevel: 5,
    target: "enemy",
    requires: { cloaking: 2, fenrir_fangs: 5 },
    damage: "physical",
    range: (lv) => 1 + lv,
    area: { radius: 1, center: "target" },
    cooldownMs: 1000,
    needs: { weapons: ["katar"], hidden: true },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 20 * lv }],
    note: "Ne fait pas sortir de l'ombre.",
  },
  {
    // Enchant Poison
    id: "venom_blade",
    name: "Lame venimeuse",
    tree: "shadowblade",
    maxLevel: 10,
    target: "ally",
    requires: { viper_bite: 1 },
    range: SPELL_RANGE,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "buff", flag: "endow", element: "poison", amount: 0, durationMs: 15_000 + 15_000 * lv }],
  },
  {
    // Poison React
    id: "venom_counter",
    name: "Riposte venimeuse",
    tree: "shadowblade",
    maxLevel: 10,
    target: "self",
    requires: { venom_blade: 3 },
    range: 0,
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "buff", flag: "poison_react", amount: Math.floor((lv + 1) / 2), durationMs: 20_000 }],
    note: "Ripostes au plus : (niveau + 1) / 2.",
  },
  {
    // Venom Dust
    id: "nidhogg_mist",
    name: "Brume de Níðhöggr",
    tree: "shadowblade",
    maxLevel: 10,
    target: "enemy",
    requires: { venom_blade: 5 },
    range: 2,
    area: { radius: 1, center: "target" },
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "ailment", ailment: "poison", chancePct: 100, durationMs: 5000 * lv }],
  },
  {
    // Venom Splasher
    id: "venom_burst",
    name: "Éclat de venin",
    tree: "shadowblade",
    maxLevel: 10,
    target: "enemy",
    requires: { venom_counter: 5, nidhogg_mist: 5 },
    damage: "physical",
    area: { radius: 2, center: "target" },
    castMs: 1000,
    cooldownMs: (lv) => 12_000 - 500 * lv,
    needs: { targetHpBelowPct: 75 },
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 500 + 50 * lv, hitPct: 100, element: "poison" }],
    note: "Ragnarok : explose 5 s après ; chez nous à la fin de l'incantation.",
  },
  {
    // Venom Knife
    id: "venom_knife",
    name: "Couteau empoisonné",
    tree: "shadowblade",
    maxLevel: 1,
    target: "enemy",
    element: "poison",
    damage: "physical",
    range: 5,
    cooldownMs: 2000,
    effects: () => [
      { kind: "damage", type: "physical", pct: 100, element: "poison" },
      { kind: "ailment", ailment: "poison", chancePct: 10, durationMs: 30_000 },
    ],
  },

  // ===== Vargr (évolution du voleur, Malandrin) ===============================
  mastery("outlaw_blade", "Lame du hors-la-loi", "vargr", 4, ["dagger", "sword_1h"]), // Sword Mastery
  doubleStrafe("outlaw_shot", "Tir du hors-la-loi", "vargr"), // Double Strafe
  // Build pilleur du Vargr (choix de Gauthier du 18/12/2026) : vol d'objets et de pièces renforcé par rapport à Ragnarok.
  passive("quick_hands", "Mains lestes", "vargr", 10, (lv) => [{ kind: "proc", chancePct: 5 + 2 * lv, steal: true }], { pilfer: 1 }), // Gank (Snatcher)
  {
    // Mug
    id: "purse_snatch",
    name: "Bourse d'autrui",
    tree: "vargr",
    maxLevel: 10,
    target: "enemy",
    requires: { quick_hands: 4 },
    cooldownMs: 2000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "mug", chancePct: 20 + 6 * lv, perLevel: 2 * lv }],
  },
  {
    // Back Stab
    id: "back_stab",
    name: "Coup dans le dos",
    tree: "vargr",
    maxLevel: 10,
    target: "enemy",
    requires: { purse_snatch: 4 },
    damage: "physical",
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 300 + 40 * lv, hitPct: 100 }],
    note: "Utilisable caché. Deux coups à la dague.",
  },
  {
    // Raid (Sightless Mind)
    id: "ambush",
    name: "Embuscade",
    tree: "vargr",
    maxLevel: 5,
    target: "enemy",
    requires: { hide: 1, back_stab: 2 },
    damage: "physical",
    area: { radius: 1.5, center: "self" },
    cooldownMs: 3000,
    needs: { hidden: true },
    effects: (lv) => [
      { kind: "damage", type: "physical", pct: 100 + 40 * lv },
      { kind: "ailment", ailment: "stun", chancePct: 10 + 3 * lv, durationMs: 5000 },
      { kind: "ailment", ailment: "blind", chancePct: 10 + 3 * lv, durationMs: 15_000 },
    ],
  },
  {
    // Divest Weapon ; build affaiblisseur du Vargr (choix de Gauthier du 18/12/2026) : plus sûr et en zone.
    id: "disarm",
    name: "Désarmement",
    tree: "vargr",
    maxLevel: 5,
    target: "enemy",
    area: { radius: 2, center: "target" },
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "debuff", stat: "attack", pct: 25, durationMs: 60_000 + 15_000 * lv, chancePct: 20 + 10 * lv }],
  },
  {
    // Divest Armor
    id: "armor_break",
    name: "Brise-armure",
    tree: "vargr",
    maxLevel: 5,
    target: "enemy",
    requires: { disarm: 3 },
    area: { radius: 2, center: "target" },
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "debuff", stat: "defense", pct: 40, durationMs: 60_000 + 15_000 * lv, chancePct: 20 + 10 * lv }],
  },
  passive("haggle", "Marchandage forcé", "vargr", 5, (lv) => [{ kind: "shopPct", pct: 5 + 4 * lv }]), // Haggle
  // Plagiarism : adaptée (nos monstres n'ont que des attaques), voir la description.
  passive("loki_mimicry", "Mimétisme de Loki", "vargr", 10, (lv) => [{ kind: "mimic" }, { kind: "stat", stat: "aspdPct", amount: lv }], { ambush: 5 }),

  // ===== Marchand (classe de départ) ==========================================
  // Marchand personnalisé (choix de Gauthier, 18/12/2026) : il se spécialise par son chariot (rangement et
  // arme), plus de commerce passif (Enlarge Weight Limit, Discount et Overcharge retirés).
  // Pushcart : ouvre le chariot, sans ralentir (choix de Gauthier).
  passive("pushcart", "Chariot", "merchant", 10, (lv) => [{ kind: "cart", slots: 10 * lv }]),
  mastery("axe_mastery", "Maîtrise de la hache", "merchant", 3, ["axe_1h", "axe_2h"]), // Axe Mastery
  {
    // Mammonite : 1 ◉ par niveau au lieu de 5 (choix de Gauthier) ; l'auto-combat la garde pour les cibles fraîches.
    id: "gold_strike",
    name: "Frappe dorée",
    tree: "merchant",
    maxLevel: 10,
    target: "enemy",
    damage: "physical",
    cooldownMs: 2000,
    needs: (lv) => ({ currency: lv }),
    effects: (lv) => [{ kind: "damage", type: "physical", pct: 100 + 50 * lv }],
    note: "L'auto-combat ne la lance que sur un monstre à plus de 30 % de ses PV.",
  },
  {
    // Crazy Uproar (Loud Exclamation)
    id: "market_shout",
    name: "Cri du marché",
    tree: "merchant",
    maxLevel: 1,
    target: "self",
    range: 0,
    area: { radius: 3, center: "self" },
    cooldownMs: 5000,
    effects: () => [{ kind: "buff", stat: "str", amount: 4, durationMs: 300_000 }],
  },
  {
    // Cart Revolution, en feu chez nous (choix de Gauthier) : 150 % + 1 % par emplacement occupé du chariot.
    id: "ember_wheel",
    name: "Roue de braise",
    tree: "merchant",
    maxLevel: 1,
    target: "enemy",
    requires: { pushcart: 1 },
    element: "fire",
    damage: "physical",
    area: { radius: 1.5, center: "target" },
    cooldownMs: 3000,
    effects: () => [{ kind: "damage", type: "physical", formula: "cart_revolution", element: "fire", hitPct: 100 }, { kind: "knockback", tiles: 2 }],
  },
  {
    // Cart Boost : vitesse de marche, avec le chariot.
    id: "cart_boost",
    name: "Élan du chariot",
    tree: "merchant",
    maxLevel: 5,
    target: "self",
    requires: { pushcart: 5 },
    range: 0,
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "buff", stat: "moveSpeedPct", amount: 5 * lv, durationMs: 60_000 }],
  },
  {
    // Cart Termination : un coup selon le chargement du chariot.
    id: "cart_charge",
    name: "Charge du chariot",
    tree: "merchant",
    maxLevel: 5,
    target: "enemy",
    requires: { ember_wheel: 1 },
    damage: "physical",
    cooldownMs: 5000,
    needs: (lv) => ({ currency: lv }),
    effects: () => [{ kind: "damage", type: "physical", formula: "cart_termination" }],
  },

  // ===== Forgeron (évolution du marchand) =====================================
  passive("weapon_lore", "Science des armes", "smith", 10, (lv) => [
    { kind: "stat", stat: "atk", amount: 2 * lv },
    { kind: "stat", stat: "hit", amount: 2 * lv },
    { kind: "craftPct", pct: lv, only: "weapon" },
  ]), // Weaponry Research
  passive("hilt_binding", "Garde renforcée", "smith", 1, () => [
    { kind: "stat", stat: "str", amount: 1 },
    { kind: "stat", stat: "atk", amount: 4 },
  ]), // Hilt Binding
  passive("tempered_skin", "Peau trempée", "smith", 5, (lv) => [
    { kind: "elementResist", element: "fire", pct: 4 * lv },
    { kind: "elementResist", element: "neutral", pct: lv },
  ]), // Skin Tempering
  // Ore Discovery, élargie à 5 niveaux et ciblée sur les composants de forge d'arme (demande de Gauthier, 19/12).
  passive("ore_sense", "Flair du nain", "smith", 5, (lv) => [{ kind: "lootPct", pct: 10 * lv, scope: "weapon" }], { hilt_binding: 1 }),
  passive("weapon_forge", "Forge d'Eitri", "smith", 10, (lv) => [{ kind: "craftPct", pct: 2 * lv, only: "weapon" }], { weapon_lore: 1 }), // Smith (regroupées)
  passive("ore_smelting", "Fonte du minerai", "smith", 5, (lv) => [{ kind: "craftPct", pct: 2 * lv, only: "armor" }]), // Iron/Steel Tempering (regroupées)
  {
    // Hammer Fall
    id: "eitri_hammer",
    name: "Marteau d'Eitri",
    tree: "smith",
    maxLevel: 5,
    target: "enemy",
    range: 2,
    area: { radius: 2, center: "target" },
    cooldownMs: 3000,
    afterCastMs: 1000,
    needs: { weapons: ["axe_1h", "axe_2h", "mace"] },
    effects: (lv) => [{ kind: "ailment", ailment: "stun", chancePct: 20 + 10 * lv, durationMs: 5000 }],
  },
  {
    // Adrenaline Rush
    id: "forge_fever",
    name: "Fièvre de la forge",
    tree: "smith",
    maxLevel: 5,
    target: "self",
    requires: { eitri_hammer: 2 },
    range: 0,
    area: { radius: PARTY_RADIUS, center: "self" },
    cooldownMs: 3000,
    needs: { weapons: ["axe_1h", "axe_2h", "mace"] },
    // Choix de Gauthier du 18/12/2026 : le groupe en profite avec toutes les armes de mêlée (Ragnarok : haches et
    // masses seulement), pas à l'arc ni à l'instrument.
    effects: (lv) => [
      {
        kind: "buff",
        stat: "aspdPct",
        amount: 15,
        partyAmount: 25,
        durationMs: 30_000 * lv,
        weapons: ["axe_1h", "axe_2h", "mace"],
        partyWeapons: MELEE_WEAPONS,
      },
    ],
  },
  {
    // Weapon Perfection
    id: "perfect_edge",
    name: "Lame parfaite",
    tree: "smith",
    maxLevel: 5,
    target: "self",
    requires: { weapon_lore: 2, forge_fever: 2 },
    range: 0,
    area: { radius: PARTY_RADIUS, center: "self" },
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "buff", flag: "no_size_penalty", amount: 0, durationMs: 10_000 * lv }],
  },
  {
    // Power-Thrust (Over Thrust)
    id: "brokkr_might",
    name: "Force de Brokkr",
    tree: "smith",
    maxLevel: 5,
    target: "self",
    requires: { forge_fever: 3 },
    range: 0,
    area: { radius: PARTY_RADIUS, center: "self" },
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "buff", stat: "atkPct", amount: 5 * lv, partyAmount: 5, durationMs: 20_000 * lv }],
  },
  {
    // Maximize Power
    id: "master_strike",
    name: "Frappe maîtresse",
    tree: "smith",
    maxLevel: 5,
    target: "self",
    requires: { perfect_edge: 3, brokkr_might: 2 },
    range: 0,
    cooldownMs: 3000,
    effects: (lv) => [{ kind: "buff", flag: "max_power", amount: 0, durationMs: 10_000 * lv }],
    note: "Sans PM chez nous : durée limitée.",
  },

  // ===== Alchimiste (évolution du marchand) ===================================
  // Axe Mastery : passée dans l'arbre du marchand (2.16).
  passive("potion_research", "Science des potions", "alchemist", 10, (lv) => [
    { kind: "potionPct", pct: 5 * lv },
    { kind: "craftPct", pct: lv, only: "potion" },
  ]), // Potion Research
  // Prepare Potion (2.19) : débloque les recettes de potions de renfort et d'huiles (Fabrication) ; la
  // distillation renforce potions de soin et bombes.
  {
    ...passive("prepare_potion", "Préparation", "alchemist", 10, (lv) => [{ kind: "craftPct", pct: 3 * lv, only: "potion" }]),
    note: "Recettes (Fabrication) : Breuvage de vivacité au niveau 1, huiles de braise, givre, bourrasque et cairn au niveau 3, Breuvage de fougue au 5, Breuvage du berserkr au 8.",
  }, // Prepare Potion
  // Sans équivalent dans Ragnarok (demande de Gauthier, 19/12) : pendant de Flair du nain pour les potions.
  passive("forage", "Cueillette", "alchemist", 5, (lv) => [{ kind: "lootPct", pct: 10 * lv, scope: "potion" }], { prepare_potion: 1 }),
  passive("distill", "Distillation", "alchemist", 10, (lv) => [{ kind: "potionPct", pct: 2 * lv }], { potion_research: 5 }),
  {
    // Demonstration (Bomb) : zone de feu au sol
    id: "fire_bomb",
    name: "Bombe ardente",
    tree: "alchemist",
    maxLevel: 5,
    target: "enemy",
    requires: { distill: 4 },
    element: "fire",
    damage: "physical",
    range: SPELL_RANGE,
    area: { radius: 1, center: "target" },
    castMs: 1000,
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "dot", type: "physical", pct: 10 * (100 + 20 * lv), durationMs: 10_000, element: "fire" }],
  },
  {
    // Acid Terror
    id: "acid_flask",
    name: "Fiole d'acide",
    tree: "alchemist",
    maxLevel: 5,
    target: "enemy",
    requires: { distill: 5 },
    damage: "physical",
    range: SPELL_RANGE,
    castMs: 1000,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "damage", type: "physical", pct: 100 + 40 * lv, ignoreDef: true, hitPct: 100 },
      { kind: "ailment", ailment: "bleeding", chancePct: 3 * lv, durationMs: 120_000 },
    ],
  },
  {
    // Aid Potion
    id: "potion_toss",
    name: "Lancer de potion",
    tree: "alchemist",
    maxLevel: 5,
    target: "ally",
    requires: { distill: 3 },
    range: SPELL_RANGE,
    cooldownMs: 1000,
    afterCastMs: 500,
    needs: { potion: true },
    effects: (lv) => [{ kind: "potion", pct: 100 + 10 * lv }],
    note: "Science des potions et Distillation comprises.",
  },
  {
    // Summon Marine Sphere : la sphère explose aussitôt chez nous
    id: "sphere_bomb",
    name: "Sphère explosive",
    tree: "alchemist",
    maxLevel: 5,
    target: "enemy",
    requires: { distill: 2 },
    element: "fire",
    range: 3,
    area: { radius: 2, center: "target" },
    castMs: 2000,
    cooldownMs: 6000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "damage", type: "fixed", flat: 480 * lv, element: "fire" }],
  },
  {
    // Summon Flora
    id: "carnivorous_sprout",
    name: "Bouture carnivore",
    tree: "alchemist",
    maxLevel: 5,
    target: "self",
    requires: { distill: 6 },
    range: 0,
    castMs: 2000,
    cooldownMs: 10_000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "summon", companion: "carnivorous_sprout", durationMs: 60_000 * lv }],
    note: "Plante immobile : frappe les monstres à 3 tuiles (50 % + 10 % par niveau de votre ATK).",
  },
  {
    // Chemical Protection (regroupées) : sans casse d'équipement chez nous, de la DEF et de la MDEF
    id: "protective_coat",
    name: "Enduit protecteur",
    tree: "alchemist",
    maxLevel: 5,
    target: "ally",
    requires: { distill: 2 },
    range: SPELL_RANGE,
    cooldownMs: 3000,
    afterCastMs: 1000,
    effects: (lv) => [
      { kind: "buff", stat: "def", amount: 2 * lv, durationMs: 120_000 * lv },
      { kind: "buff", stat: "mdef", amount: 2 * lv, durationMs: 120_000 * lv },
    ],
  },
  {
    // Bioethics + Call Homunculus (2.21 : homoncule complet ; l'identifiant du golem d'argile est gardé)
    id: "mokkurkalfi_call",
    name: "Appel de l'homoncule",
    tree: "alchemist",
    maxLevel: 1,
    target: "self",
    range: 0,
    castMs: 1000,
    cooldownMs: 3000,
    afterCastMs: 500,
    effects: () => [{ kind: "homun_call" }],
    note: "Quatre espèces au choix (fenêtre Homoncule). Il vous suit, frappe votre cible et lance seul ses compétences.",
  },
  {
    // Resurrect Homunculus (l'identifiant de l'ancien Remodelage est gardé)
    id: "mokkurkalfi_mend",
    name: "Résurrection de l'homoncule",
    tree: "alchemist",
    maxLevel: 5,
    target: "self",
    requires: { mokkurkalfi_call: 1 },
    range: 0,
    castMs: 2000,
    cooldownMs: 5000,
    afterCastMs: 1000,
    effects: (lv) => [{ kind: "homun_revive", hpPct: 20 * lv }],
  },
];

