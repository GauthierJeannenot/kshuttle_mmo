/**
 * Homoncule de l'Alchimiste (contrat 2.21), d'après les homoncules de Ragnarok (rAthena, db/pre-re/homunculus_db.yml
 * et exp_homun.yml, GPL, chiffres repris, noms à nous) : espèces, croissance, table d'XP, compétences.
 *
 * Croissance : Ragnarok tire au hasard, à chaque niveau, un gain entre un minimum et un maximum (dixièmes de point
 * pour les attributs) ; ici le gain moyen, pour que deux joueurs aient le même homoncule au même niveau. Évolution :
 * gain moyen d'évolution (attributs en points entiers, PV × 100).
 */

import { HOMUN_SPECIES, HOMUNCULUS, type HomunSkillInfo, type HomunSpecies, type HomunState } from "../../shared/protocol.ts";
import { type Attributes, steppedSquare } from "./combat/stats.ts";

/** Homoncule tel que sauvegardé avec le personnage. */
export interface HomunData {
  species: HomunSpecies;
  evolved: boolean;
  level: number;
  xp: number;
  hp: number;
  hunger: number;
  intimacy: number;
  dead: boolean;
  /** Appelé (présent dans le monde quand le maître est Alchimiste). */
  summoned: boolean;
  skills: Record<string, number>;
}

type Growth = [base: number, min: number, max: number, evoMin: number, evoMax: number];

interface SpeciesDef {
  hp: Growth;
  str: Growth;
  agi: Growth;
  vit: Growth;
  int: Growth;
  dex: Growth;
  luk: Growth;
  /** Délai d'attaque de base, en ms (AttackDelay de Ragnarok). */
  attackDelay: number;
  /** Corps à corps (portée 1,5) ou à distance (portée 3, mage). */
  range: number;
}

/** Fiches de Ragnarok : Lif, Amistr, Filir, Vanilmirth. */
const SPECIES: Record<HomunSpecies, SpeciesDef> = {
  eir: { hp: [150, 60, 100, 1, 10], str: [17, 5, 19, 1, 5], agi: [20, 5, 19, 1, 4], vit: [15, 5, 19, 1, 5], int: [35, 4, 20, 4, 10], dex: [24, 6, 20, 1, 10], luk: [12, 6, 20, 1, 3], attackDelay: 700, range: 1.5 },
  mokkur: { hp: [320, 80, 130, 10, 20], str: [20, 8, 20, 1, 10], agi: [17, 4, 20, 1, 5], vit: [35, 4, 20, 4, 10], int: [11, 1, 10, 1, 3], dex: [24, 3, 19, 1, 4], luk: [12, 3, 19, 1, 5], attackDelay: 700, range: 1.5 },
  hrafn: { hp: [90, 45, 75, 5, 15], str: [29, 4, 20, 4, 10], agi: [35, 8, 20, 1, 10], vit: [9, 1, 10, 1, 3], int: [8, 3, 19, 1, 4], dex: [30, 4, 20, 1, 5], luk: [9, 3, 19, 1, 5], attackDelay: 700, range: 1.5 },
  glod: { hp: [80, 30, 150, 1, 30], str: [11, 1, 30, 1, 10], agi: [11, 1, 30, 1, 10], vit: [11, 1, 30, 1, 10], int: [11, 1, 30, 1, 10], dex: [11, 1, 30, 1, 10], luk: [11, 1, 30, 1, 10], attackDelay: 700, range: 3 },
};

export function speciesRange(species: HomunSpecies): number {
  return SPECIES[species].range;
}

/** Table d'XP de Ragnarok (exp_homun, niveaux 1 à 98), divisée par `HOMUN_XP_DIVISOR`. */
const RO_EXP = [
  50, 110, 180, 260, 350, 630, 950, 1310, 1710, 2150, 3180, 4300, 5510, 6810, 8200, 10800,
  13560, 16480, 19560, 22800, 28090, 33630, 39420, 45460, 51750, 61500, 70910, 81030, 91510, 102350, 117580, 133300,
  149510, 166210, 183400, 206480, 230200, 254560, 279560, 305200, 338450, 372510, 407380, 443060, 479550, 525590, 572630, 620670,
  669710, 719750, 781500, 844460, 908630, 974010, 1040600, 1121280, 1203400, 1286960, 1371960, 1458400, 1561530, 1666350, 1772860, 1881060,
  1990950, 2120350, 2251710, 2385030, 2520310, 2657550, 2817340, 2979380, 3143670, 3310210, 3479000, 3673600, 3870760, 4070480, 4272760, 4477600,
  4711730, 4948750, 5188660, 5431460, 5677150, 5955830, 6237750, 6522910, 6811310, 7102950, 7431500, 7763660, 8099430, 8438810, 8781800, 9165840,
  9553880, 9945920,
];

/**
 * L'homoncule reçoit `HOMUNCULUS.xpSharePct` % de l'XP de son maître : la table de Ragnarok divisée par 30 lui
 * fait suivre à peu près le niveau de son maître (mesure : maître 20 → 30, homoncule 1 → ~28).
 */
export const HOMUN_XP_DIVISOR = 30;

export function homunXpToNext(level: number): number {
  if (level < 1 || level >= HOMUNCULUS.maxLevel) return 0;
  return Math.max(1, Math.round((RO_EXP[level - 1] ?? RO_EXP[RO_EXP.length - 1]!) / HOMUN_XP_DIVISOR));
}

/** Compétence d'homoncule : fiche envoyée au client et réglages lus par le monde. */
export interface HomunSkillDef extends HomunSkillInfo {
  /** Passive : jamais lancée. */
  passive?: true;
  cooldownMs: number;
}

function skill(
  id: string,
  name: string,
  species: HomunSpecies,
  maxLevel: number,
  cooldownMs: number,
  text: (lv: number) => string,
  extra: Partial<Pick<HomunSkillDef, "requires" | "ultimate" | "passive">> = {},
): HomunSkillDef {
  return { id, name, species, maxLevel, cooldownMs, levels: Array.from({ length: maxLevel }, (_, i) => text(i + 1)), ...extra };
}

/** Chiffres des compétences (lus par le monde et les textes). */
export const HOMUN_NUMBERS = {
  eirHandsFactor: (lv: number) => 4 + 8 * lv,
  eirFlightSpeed: (lv: number) => 10 * lv,
  eirMindHeal: (lv: number) => 3 * lv,
  eirMindHp: (lv: number) => 2 * lv,
  eirSurgePct: (lv: number) => 15 * lv,
  mokkurSwapChance: (lv: number) => 20 * lv,
  mokkurBulwarkVit: (lv: number) => 2 * lv,
  mokkurSkinHp: (lv: number) => 2 * lv,
  mokkurSkinDef: (lv: number) => 4 * lv,
  mokkurBloodAtk: (lv: number) => 20 + 10 * lv,
  mokkurBloodSteal: (lv: number) => 10 * lv,
  hrafnMoonPct: (lv: number) => 120 + 40 * lv,
  hrafnFlitAspd: (lv: number) => 10 * lv,
  hrafnFleetFlee: (lv: number) => 10 * lv,
  hrafnDivePct: (lv: number) => 300 + 300 * lv,
  glodCaprice: (lv: number) => lv,
  glodChaosFactor: (lv: number) => 4 + 8 * lv,
  glodInstinct: (lv: number) => lv,
  glodBlazePct: (lv: number) => 500 + 500 * lv,
};

const N = HOMUN_NUMBERS;

export const HOMUN_SKILLS: HomunSkillDef[] = [
  // Soigneur (Lif)
  skill("eir_hands", "Mains d'Eir", "eir", 5, 10_000, (lv) => `Soigne son maître sous 80 % de PV : (niveau + INT) ÷ 8 × ${N.eirHandsFactor(lv)}.`), // Healing Hands
  skill("eir_flight", "Fuite", "eir", 5, 60_000, (lv) => `En combat : +${N.eirFlightSpeed(lv)} % de vitesse de déplacement pour lui et son maître, 40 s.`, { requires: { skill: "eir_hands", level: 3 } }), // Urgent Escape
  skill("eir_mind", "Esprit d'Eir", "eir", 5, 0, (lv) => `Passive : soins +${N.eirMindHeal(lv)} %, PV max +${N.eirMindHp(lv)} %.`, { requires: { skill: "eir_hands", level: 5 }, passive: true }), // Brain Surgery
  skill("eir_surge", "Élan d'Eir", "eir", 3, 120_000, (lv) => `Maître sous 40 % de PV : rend ${N.eirSurgePct(lv)} % des PV max à son maître et à son groupe à 5 tuiles.`, { ultimate: true }), // Mental Change
  // Tank (Amistr)
  skill("mokkur_swap", "Échange de place", "mokkur", 5, 5_000, (lv) => `Maître sous 60 % de PV et attaqué : échange de place ; chaque monstre qui le frappait passe sur l'homoncule (${N.mokkurSwapChance(lv)} %).`), // Castling
  skill("mokkur_bulwark", "Rempart d'argile", "mokkur", 5, 60_000, (lv) => `En combat : VIT +${N.mokkurBulwarkVit(lv)} pour son maître, 60 s.`), // Amistr Bulwark
  skill("mokkur_skin", "Peau de pierre", "mokkur", 5, 0, (lv) => `Passive : PV max +${N.mokkurSkinHp(lv)} %, DEF +${N.mokkurSkinDef(lv)}.`, { requires: { skill: "mokkur_bulwark", level: 3 }, passive: true }), // Adamantium Skin
  skill("mokkur_bloodlust", "Soif de sang", "mokkur", 3, 300_000, (lv) => `En combat : ATK +${N.mokkurBloodAtk(lv)} % et vol de vie ${N.mokkurBloodSteal(lv)} %, 60 s.`, { ultimate: true }), // Blood Lust
  // Attaque rapide (Filir)
  skill("hrafn_moon", "Bec de lune", "hrafn", 5, 2_000, (lv) => `Coup de bec : ${N.hrafnMoonPct(lv)} % d'ATK.`), // Moonlight
  skill("hrafn_flit", "Vol furtif", "hrafn", 5, 60_000, (lv) => `En combat : vitesse d'attaque +${N.hrafnFlitAspd(lv)} %, 40 s.`, { requires: { skill: "hrafn_moon", level: 3 } }), // Flitting
  skill("hrafn_fleet", "Vol accéléré", "hrafn", 5, 60_000, (lv) => `En combat : FLEE +${N.hrafnFleetFlee(lv)}, 60 s.`, { requires: { skill: "hrafn_flit", level: 3 } }), // Accelerated Flight
  skill("hrafn_dive", "Piqué de Huginn", "hrafn", 3, 120_000, (lv) => `Piqué : ${N.hrafnDivePct(lv)} % d'ATK, ignore la FLEE.`, { ultimate: true }), // S.B.R.44
  // Mage (Vanilmirth)
  skill("glod_caprice", "Caprice", "glod", 5, 2_000, (lv) => `Trait d'un élément au hasard (feu, eau, vent, terre) : 1 à ${N.glodCaprice(lv)} × 100 % de MATK.`), // Caprice
  skill("glod_chaos", "Bénédiction chaotique", "glod", 5, 6_000, (lv) => `Soigne au hasard son maître (sous 80 % de PV) ou lui-même : (niveau + INT) ÷ 8 × ${N.glodChaosFactor(lv)}.`), // Chaotic Blessings
  skill("glod_instinct", "Changement d'instinct", "glod", 5, 0, (lv) => `Passive : INT +${N.glodInstinct(lv)}, FOR +${N.glodInstinct(lv)}.`, { passive: true }), // Instruction Change
  skill("glod_blaze", "Embrasement", "glod", 3, 180_000, (lv) => `Explosion de feu à 3 tuiles : ${N.glodBlazePct(lv)} % de MATK ; l'homoncule tombe à 1 PV.`, { ultimate: true }), // Self-Destruction
];

export const HOMUN_SKILLS_BY_ID: ReadonlyMap<string, HomunSkillDef> = new Map(HOMUN_SKILLS.map((s) => [s.id, s]));

/** Fiches envoyées au client (`welcome.homunSkills`). */
export function homunSkillInfos(): HomunSkillInfo[] {
  return HOMUN_SKILLS.map(({ id, name, species, maxLevel, requires, ultimate, levels }) => ({ id, name, species, maxLevel, ...(requires ? { requires } : {}), ...(ultimate ? { ultimate } : {}), levels }));
}

export function newHomun(species: HomunSpecies): HomunData {
  const h: HomunData = { species, evolved: false, level: 1, xp: 0, hp: 0, hunger: 50, intimacy: HOMUNCULUS.intimacyStart, dead: false, summoned: true, skills: {} };
  h.hp = homunStats(h).maxHp;
  return h;
}

export function homunSkillLevel(h: HomunData, id: string): number {
  return h.skills[id] ?? 0;
}

/** Points de compétence gagnés à ce niveau (un tous les `skillPointEvery` niveaux, comme Ragnarok). */
export function homunSkillPointsTotal(level: number): number {
  return Math.floor(level / HOMUNCULUS.skillPointEvery);
}

export function homunSkillPoints(h: HomunData): number {
  const spent = Object.values(h.skills).reduce((a, b) => a + b, 0);
  return Math.max(0, homunSkillPointsTotal(h.level) - spent);
}

/** Peut-on monter cette compétence ? Renvoie le refus (`not_unlocked`, `not_enough_points`) ou `ok`. */
export function canLearnHomunSkill(h: HomunData, id: string): "ok" | "not_unlocked" | "not_enough_points" | "invalid_skill" {
  const s = HOMUN_SKILLS_BY_ID.get(id);
  if (!s || s.species !== h.species) return "invalid_skill";
  if (homunSkillLevel(h, id) >= s.maxLevel) return "invalid_skill";
  if (s.ultimate && (!h.evolved || h.intimacy < HOMUNCULUS.evolveIntimacy)) return "not_unlocked";
  if (s.requires && homunSkillLevel(h, s.requires.skill) < s.requires.level) return "not_unlocked";
  if (homunSkillPoints(h) <= 0) return "not_enough_points";
  return "ok";
}

export interface HomunStats {
  attributes: Attributes;
  maxHp: number;
  atk: number;
  matk: number;
  /** DEF dure (%) et douce (VIT). */
  def: number;
  defSoft: number;
  mdef: number;
  mdefSoft: number;
  hit: number;
  flee: number;
  crit: number;
  attackDelayMs: number;
  range: number;
}

function grow(g: Growth, level: number, evolved: boolean, scale: number): number {
  const avg = (g[1] + g[2]) / 2;
  const evo = evolved ? ((g[3] + g[4]) / 2) * (scale === 1 ? 100 : 1) : 0;
  return Math.floor(g[0] + ((level - 1) * avg) / scale + evo);
}

/**
 * Stats de l'homoncule, méthodes des joueurs de Ragnarok (ATK de statut, MATK, HIT, FLEE, DEF douce), sans arme.
 * `companionPct` : bonus de compagnon de son maître (en % des PV et de l'ATK).
 */
export function homunStats(h: Pick<HomunData, "species" | "level" | "evolved" | "skills">, companionPct = 0): HomunStats {
  const sp = SPECIES[h.species];
  const lv = h.level;
  const attr = (g: Growth) => grow(g, lv, h.evolved, 10);
  const instinct = h.species === "glod" ? N.glodInstinct(homunSkillLevel(h as HomunData, "glod_instinct")) : 0;
  const attributes: Attributes = {
    str: attr(sp.str) + instinct,
    agi: attr(sp.agi),
    vit: attr(sp.vit),
    int: attr(sp.int) + instinct,
    dex: attr(sp.dex),
    luk: attr(sp.luk),
  };
  const skinLv = h.species === "mokkur" ? homunSkillLevel(h as HomunData, "mokkur_skin") : 0;
  const mindLv = h.species === "eir" ? homunSkillLevel(h as HomunData, "eir_mind") : 0;
  const hpPct = 100 + N.mokkurSkinHp(skinLv) * (skinLv > 0 ? 1 : 0) + N.eirMindHp(mindLv) * (mindLv > 0 ? 1 : 0) + companionPct;
  const maxHp = Math.floor((grow(sp.hp, lv, h.evolved, 1) * hpPct) / 100);
  const { str, agi, vit, int, dex, luk } = attributes;
  // Paliers de Ragnarok lissés, comme pour les joueurs.
  const statusAtk = str + steppedSquare(str, 10) + dex / 5 + luk / 5;
  return {
    attributes,
    maxHp,
    atk: Math.floor(((statusAtk + 2 * lv) * (100 + companionPct)) / 100),
    matk: Math.floor(int + steppedSquare(int, 7) + lv),
    def: Math.min(60, Math.floor(lv / 3) + (skinLv > 0 ? N.mokkurSkinDef(skinLv) : 0)),
    defSoft: vit,
    mdef: Math.min(60, Math.floor(lv / 4)),
    mdefSoft: Math.floor(int / 2),
    hit: lv + dex,
    flee: lv + agi,
    crit: 10 + 3 * luk,
    attackDelayMs: Math.max(350, Math.round(sp.attackDelay * 2 - 4 * agi - dex)),
    range: sp.range,
  };
}

export function homunName(h: Pick<HomunData, "species" | "evolved">): string {
  return HOMUNCULUS.names[h.species][h.evolved ? 1 : 0];
}

/** XP gagnée : niveaux pris (PV pleins à chaque niveau, comme le maître). Renvoie les niveaux gagnés. */
export function addHomunXp(h: HomunData, amount: number): number[] {
  const out: number[] = [];
  if (amount <= 0 || h.level >= HOMUNCULUS.maxLevel) return out;
  h.xp += amount;
  for (let need = homunXpToNext(h.level); need > 0 && h.xp >= need; need = homunXpToNext(h.level)) {
    h.xp -= need;
    h.level++;
    out.push(h.level);
  }
  if (h.level >= HOMUNCULUS.maxLevel) h.xp = 0;
  return out;
}

/** État envoyé au maître (`SelfState.homun`). */
export function homunState(h: HomunData, summoned: boolean, hp: number, companionPct = 0): HomunState {
  const st = homunStats(h, companionPct);
  return {
    species: h.species,
    name: homunName(h),
    evolved: h.evolved,
    level: h.level,
    xp: Math.floor(h.xp),
    xpToNext: homunXpToNext(h.level),
    hp: Math.max(0, Math.floor(hp)),
    maxHp: st.maxHp,
    dead: h.dead,
    summoned,
    hunger: Math.floor(h.hunger),
    intimacy: Math.floor(h.intimacy),
    skillPoints: homunSkillPoints(h),
    skills: { ...h.skills },
    stats: { ...st.attributes, atk: st.atk, matk: st.matk, def: st.def, mdef: st.mdef, hit: st.hit, flee: st.flee, attackDelayMs: st.attackDelayMs },
  };
}

/** Relecture d'un homoncule sauvegardé (champ absent ou abîmé : pas d'homoncule). */
export function parseHomun(raw: unknown): HomunData | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<HomunData>;
  if (!HOMUN_SPECIES.includes(r.species as HomunSpecies)) return undefined;
  const num = (v: unknown, min: number, max: number, def: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
  const h: HomunData = {
    species: r.species as HomunSpecies,
    evolved: r.evolved === true,
    level: Math.floor(num(r.level, 1, HOMUNCULUS.maxLevel, 1)),
    xp: num(r.xp, 0, Number.MAX_SAFE_INTEGER, 0),
    hp: num(r.hp, 0, Number.MAX_SAFE_INTEGER, 1),
    hunger: num(r.hunger, 0, HOMUNCULUS.hungerMax, 50),
    intimacy: num(r.intimacy, 0, HOMUNCULUS.intimacyMax, HOMUNCULUS.intimacyStart),
    dead: r.dead === true,
    summoned: r.summoned !== false,
    skills: {},
  };
  for (const [id, lv] of Object.entries(r.skills ?? {})) {
    const s = HOMUN_SKILLS_BY_ID.get(id);
    if (s && s.species === h.species && Number.isInteger(lv) && lv >= 1 && lv <= s.maxLevel) h.skills[id] = lv;
  }
  // Points dépensés au-delà du total (données abîmées) : compétences remises à zéro.
  if (Object.values(h.skills).reduce((a, b) => a + b, 0) > homunSkillPointsTotal(h.level)) h.skills = {};
  return h;
}
