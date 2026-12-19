/**
 * Outils de simulation hors réseau : un joueur en auto-combat qui adapte ses cibles
 * à son niveau, comme le ferait un joueur réel (la sélection de monstres change souvent).
 */

import {
  ATTRIBUTE_MAX,
  ATTRIBUTES,
  AUTO_SKILL_SLOTS,
  SUPPORT_SKILL_SLOTS,
  attributeCost,
  baseClassOf,
  EVOLUTION_BASE,
  isEvolution,
  MAX_JOB_LEVEL,
  type Attribute,
  type EntityId,
  type GameEvent,
  type ItemDefId,
  type ItemInstance,
  type Job,
  type MonsterTypeId,
  type SkillId,
  type Vec2,
  type WeaponType,
  type ZoneId,
} from "../../shared/protocol.ts";
import { addJobXp, addXp, cartSlotsOf, createItem, equip, learnSkill, newCharacterData, skillLevel, unspent, type CharacterData } from "../src/character.ts";
import { evolveForTest } from "./evolve-helper.ts";
import { SKILLS_BY_ID, treeOf, treeSkills, type SkillDef } from "../src/content/skills.ts";
import { TIER1_GEAR } from "../scripts/balance-gear.ts";
import type { ReferenceBuild } from "../src/content/reference-builds.ts";
import { equipmentDef } from "../src/content/items.ts";
import { equipState, rebuild, refineTable } from "../src/equipment.ts";
import { BASE_XP_RATE, JOB_XP_RATE, xpToNext } from "../src/content/progression.ts";

/** XP de métier des fiches de monstres rapportée à leur XP de base (moyenne des zones 1 à 3, environ 0,7). */
export const JOB_XP_RATIO = 0.7;

/** XP de métier d'un vrai joueur qui a gagné `baseXp` d'XP de base (taux du serveur compris). */
export function realisticJobXp(baseXp: number): number {
  return Math.round((baseXp * JOB_XP_RATIO * JOB_XP_RATE) / BASE_XP_RATE);
}
import { MONSTER_TYPES_BY_ID } from "../src/content/monsters.ts";
import { ZONES } from "../src/content/zones.ts";
import { World } from "../src/world.ts";
import { zoneFromDef } from "../src/zone.ts";

/**
 * Cibles choisies comme un joueur de Ragnarok : les monstres de la zone dont le niveau ne dépasse pas
 * le sien ; à l'entrée d'une zone (tous plus forts que lui), le plus faible d'entre eux.
 */
export function targetsForLevel(level: number, zone: ZoneId = "jarnvidr"): MonsterTypeId[] {
  const def = ZONES.find((z) => z.id === zone)!;
  const types = [...new Set(Object.values(def.spawns))].map((id) => MONSTER_TYPES_BY_ID.get(id)!);
  const within = types.filter((t) => t.level <= level).map((t) => t.id);
  if (within.length > 0) return within;
  return [types.reduce((a, b) => (b.level < a.level ? b : a)).id];
}

/** Morts sur un même type de monstre, à un même niveau, après lesquelles le bot cesse de le chasser. */
export const BOT_AVOID_AFTER_DEATHS = 2;

/** Cibles du bot sans les types qui l'ont trop tué (au moins une cible gardée : la plus faible). */
export function avoidTypes(targets: MonsterTypeId[], deathsBy: ReadonlyMap<MonsterTypeId, number>): MonsterTypeId[] {
  const kept = targets.filter((t) => (deathsBy.get(t) ?? 0) < BOT_AVOID_AFTER_DEATHS);
  if (kept.length > 0) return kept;
  return [targets.reduce((a, b) => (MONSTER_TYPES_BY_ID.get(b)!.level < MONSTER_TYPES_BY_ID.get(a)!.level ? b : a))];
}

/** Potions emportées par le bot (stock large, achetées en ville par un vrai joueur) et seuil de la potion automatique. */
const BOT_POTIONS: ItemDefId[] = ["mead_sip", "mead_horn", "heidrun_mead"];
const BOT_POTION_BELOW_PCT = 40;

export interface BotRun {
  levelTimes: Map<number, number>;
  deaths: number;
  kills: number;
  loot: number;
  finalLevel: number;
}

export interface BotOptions {
  /** Zone de chasse (Járnviðr par défaut). */
  zone?: ZoneId;
  /** Niveau de départ (1 par défaut), points déjà répartis dans la statistique principale. */
  startLevel?: number;
  /** Équipement de départ (communs, bonus minimal). */
  gear?: ItemDefId[];
  /** La simulation s'arrête à ce niveau. */
  stopAtLevel?: number;
  seed?: number;
  /** Barre type d'une évolution (`content/reference-builds.ts`) : attributs, compétences, barres et équipement. */
  reference?: ReferenceBuild;
  /** Observe chaque événement du monde (mesures détaillées). */
  observe?: (ev: GameEvent, playerId: EntityId) => void;
  /** Appelé après chaque pas de simulation (mesures détaillées). */
  onTick?: (world: World, playerId: EntityId) => void;
  /**
   * Parcours de chasse (monde calqué sur Ragnarok, 19/12/2026) : carte où chasser selon le niveau. À chaque niveau
   * gagné, le bot change de carte si le parcours le dit (il y arrive au point d'apparition). Remplace `zone`.
   */
  route?: (level: number) => ZoneId;
}

/**
 * Parcours d'un joueur de Ragnarok dans le monde 1-30 (cartes modèles entre parenthèses) : Poring et Lunatic
 * (prt_fild08), Savage Babe et Baby Desert Wolf (prt_fild09), Rocker (prt_fild07), grotte de Payon (pay_dun00), Horn
 * et Stainer (mjolnir_09), Smokie et Bigfoot (pay_fild09), Anacondaq et Savage (moc_fild13), Orcs (gef_fild10). Le
 * bot ne chasse que les monstres de son niveau ou plus faibles : chaque étape a ses cibles dès l'arrivée.
 */
export function ragnarokRoute(level: number): ZoneId {
  if (level < 5) return "jarnvidr";
  if (level < 10) return "jarnvidr_south";
  if (level < 14) return "jarnvidr_deep";
  if (level < 17) return "cairn_cave_1";
  if (level < 20) return "hrimheidr_peaks";
  if (level < 23) return "hrimheidr_east";
  if (level < 26) return "nidafjoll";
  return "nidafjoll_thurs";
}

/**
 * Répartition visée par classe, façon joueurs de Ragnarok (poids relatifs des attributs) :
 * le bot monte toujours l'attribut le plus en retard sur ces proportions.
 */
export const BOT_BUILDS: Record<Job, Partial<Record<Attribute, number>>> = {
  guardian: { str: 3, vit: 2, dex: 1 },
  bulwark: { vit: 3, str: 2, dex: 1 },
  thunder: { str: 3, vit: 2, dex: 1 },
  archer: { dex: 3, agi: 2, luk: 1 },
  hunter: { dex: 3, agi: 2, luk: 1 },
  skald: { dex: 3, agi: 2, int: 1 },
  mage: { int: 3, dex: 2, vit: 2 },
  runecaster: { int: 3, dex: 2, vit: 2 },
  vitki: { int: 3, dex: 2, vit: 2 },
  // Acolyte de combat de Ragnarok (masse) : le seul qui chasse seul à bon rythme.
  support: { str: 3, agi: 2, vit: 1, dex: 1 },
  volva: { int: 3, vit: 2, dex: 1 },
  valkyrie: { str: 2, vit: 2, int: 1, dex: 1 },
  thief: { agi: 3, str: 2, dex: 1 },
  shadowblade: { agi: 3, str: 2, luk: 1 },
  vargr: { str: 3, agi: 2, dex: 1 },
  merchant: { str: 3, vit: 2, dex: 1 },
  smith: { str: 3, vit: 2, dex: 1 },
  alchemist: { str: 2, vit: 2, int: 1, dex: 1 },
};

/** Type d'arme que porte le bot d'une classe (celle de son équipement de palier 1). */
function botWeapon(job: Job): WeaponType | undefined {
  return equipmentDef(TIER1_GEAR[job][0]!)?.weapon?.type;
}

/**
 * Intérêt d'une compétence pour le bot : dégâts d'abord, puis soins et renforts, puis passifs. Une compétence
 * qui exige une autre arme, ou des dégâts qui ne suivent pas l'attribut principal (MATK sans INT), ne sert à rien.
 */
function botScore(skill: SkillDef, job: Job): number {
  const lv = skill.levels[0]!;
  const weapon = botWeapon(job);
  if (lv.needs.weapons && (!weapon || !lv.needs.weapons.includes(weapon))) return 0;
  if (lv.needs.shield && ["bow", "katar", "axe_2h"].includes(weapon ?? "")) return 0;
  const weights = BOT_BUILDS[job];
  const caster = (weights.int ?? 0) >= Math.max(...Object.values(weights));
  const damage = lv.effects.filter((e) => e.kind === "damage" || e.kind === "dot");
  if (damage.length > 0) {
    const fits = damage.some((e) => ("type" in e ? e.type : "physical") === "fixed" || (("type" in e ? e.type : "physical") === "magic") === caster);
    return fits ? 3 : 0;
  }
  // Sphères (Valkyrie, Call Spirits de Ragnarok) : sans elles, ses coups ne partent pas.
  if (lv.effects.some((e) => e.kind === "spheres")) return 2.5;
  if (lv.effects.some((e) => e.kind === "heal" || e.kind === "hot" || e.kind === "buff")) return 2;
  // Chariot (2.16) : il nourrit la Roue de braise et la Charge du chariot.
  if (lv.passives.some((e) => e.kind === "cart")) return 1.5;
  if (lv.passives.some((e) => e.kind === "stat")) return 1;
  return 0;
}

/**
 * Chariot (2.16) : comme un vrai marchand, le bot le garde plein (des babioles suffisent, la Roue de braise compte
 * les emplacements occupés).
 */
function fillCart(data: CharacterData): void {
  while (data.cart.length < cartSlotsOf(data)) data.cart.push(createItem("ash_blade"));
}

/** Niveau appris d'un sort élémentaire (0 pour une compétence neutre ou sans élément : ordre du catalogue gardé). */
function elementalLevel(data: CharacterData, skill: SkillDef): number {
  return skill.element && skill.element !== "neutral" ? skillLevel(data, skill.id) : 0;
}

/** Prochaine compétence à monter : la plus utile non maximale, ou son premier prérequis manquant. */
function botNextSkill(data: CharacterData): SkillId | null {
  const trees: Job[] = isEvolution(data.job) ? [baseClassOf(data.job), data.job] : [data.job];
  const want = (skill: SkillDef, depth = 0): SkillId | null => {
    if (depth > 8) return null;
    for (const r of skill.requires) {
      if (skillLevel(data, r.skill) < r.level) return want(SKILLS_BY_ID.get(r.skill)!, depth + 1);
    }
    return skillLevel(data, skill.id) < skill.maxLevel ? skill.id : null;
  };
  const candidates = trees
    .flatMap((t) => treeSkills(t))
    .filter((s) => treeOf(s, data.job) && !s.chained && skillLevel(data, s.id) < s.maxLevel)
    // Sorts élémentaires : montés de front (le mage apprend plusieurs éléments, comme un vrai joueur, au lieu d'un seul
    // sort que la moitié des monstres résistent).
    .sort((a, b) => botScore(b, data.job) - botScore(a, data.job) || elementalLevel(data, a) - elementalLevel(data, b));
  const tried = new Set<SkillId>();
  for (const skill of candidates) {
    const id = want(skill);
    if (!id || tried.has(id)) continue;
    tried.add(id);
    const copy = structuredClone(data);
    if (learnSkill(copy, id) === "ok") return id;
  }
  return null;
}

/** Dépense tous les points de compétence de la classe active (hors monde). Renvoie les compétences montées. */
export function botLearn(data: CharacterData): SkillId[] {
  const learned: SkillId[] = [];
  for (let id = botNextSkill(data); id; id = botNextSkill(data)) {
    learnSkill(data, id);
    learned.push(id);
  }
  return learned;
}

/** Ordre d'auto-combat du bot : ses compétences actives apprises, les plus utiles d'abord (6 au plus). */
export function botSkillOrder(data: CharacterData): SkillId[] {
  return botPick(data, false, AUTO_SKILL_SLOTS);
}

/** Liste de soutien du bot : ses meilleurs renforts. */
export function botSupportOrder(data: CharacterData): SkillId[] {
  return botPick(data, true, SUPPORT_SKILL_SLOTS);
}

/** Barre et liste de soutien du bot. */
export function botBars(data: CharacterData): { skillOrder: SkillId[]; supportOrder: SkillId[] } {
  return { skillOrder: botSkillOrder(data), supportOrder: botSupportOrder(data) };
}

function botPick(data: CharacterData, support: boolean, slots: number): SkillId[] {
  return [...Object.keys(data.skills.base), ...Object.keys(data.skills.evolution)]
    .map((id) => SKILLS_BY_ID.get(id)!)
    .filter((s) => s.target !== "passive" && !s.chained && !!s.support === support && botScore(s, data.job) >= 2)
    .sort((a, b) => botScore(b, data.job) - botScore(a, data.job))
    .slice(0, slots)
    .map((s) => s.id);
}

/**
 * Personnage d'une classe donnée : une classe de départ au métier 1 ; une évolution avec sa classe de départ au
 * métier maximal, arbre de départ rempli par le bot, puis évoluée (métier 1).
 */
export function jobCharacter(zone: string, pos: Vec2, job: Job): CharacterData {
  const base = baseClassOf(job);
  const data = newCharacterData(zone, pos, base);
  if (isEvolution(job)) {
    data.jobs[base] = { level: MAX_JOB_LEVEL, xp: 0 };
    botLearn(data);
    Object.assign(data.autoCombat.config, botBars(data));
    evolveForTest(data, job as keyof typeof EVOLUTION_BASE);
    // 2.20 : l'évolution garde l'arbre de départ ; le bot le refait pour l'évolution (comme avant la 2.20).
    data.skills.base = {};
    data.autoCombat.config.skillOrder = [];
    data.autoCombat.config.supportOrder = [];
  }
  return data;
}

/** Dépense les points de la classe active selon `BOT_BUILDS`, un cran à la fois. Renvoie les crans montés par attribut. */
export function botAllocate(data: CharacterData, weights: Partial<Record<Attribute, number>> = BOT_BUILDS[data.job]): Partial<Record<Attribute, number>> {
  const raised: Partial<Record<Attribute, number>> = {};
  for (;;) {
    let best: Attribute | null = null;
    let bestRatio = Infinity;
    for (const a of ATTRIBUTES) {
      const w = weights[a] ?? 0;
      if (w <= 0 || data.attributes[a] >= ATTRIBUTE_MAX) continue;
      const ratio = data.attributes[a] / w;
      if (ratio < bestRatio) {
        best = a;
        bestRatio = ratio;
      }
    }
    if (!best || attributeCost(data.attributes[best]) > unspent(data)) return raised;
    data.attributes[best]++;
    raised[best] = (raised[best] ?? 0) + 1;
  }
}

/** Valeur grossière d'un objet pour le bot : somme des statistiques, PV comptés pour 1/6. */
function itemScore(item: ItemInstance | undefined): number {
  const total = item?.equip?.total;
  if (!total) return 0;
  return Object.entries(total).reduce((s, [k, v]) => s + (k === "maxHp" ? (v ?? 0) / 6 : (v ?? 0)), 0);
}

/**
 * Équipe une liste d'objets neufs, raffinés jusqu'à leur palier sûr comme le ferait tout joueur
 * (réussite garantie, seul le métal coûte) ; ceux que le build ne peut pas porter sont ignorés.
 */
export function equipGear(data: CharacterData, gear: readonly ItemDefId[]): ItemDefId[] {
  const refused: ItemDefId[] = [];
  for (const def of gear) {
    const item = gearItem(def);
    data.inventory.push(item);
    if (equip(data, item.uid) !== "ok") {
      data.inventory = data.inventory.filter((i) => i.uid !== item.uid);
      refused.push(def);
    }
  }
  return refused;
}

/** Objet neuf raffiné jusqu'à son palier sûr. */
function gearItem(def: ItemDefId): ItemInstance {
  const fresh = createItem(def);
  const eqDef = equipmentDef(def);
  return eqDef ? rebuild(fresh, { ...equipState(fresh), refine: refineTable(eqDef).safe }) : fresh;
}

/**
 * Monte le plan d'une barre type, dans l'ordre, tant qu'il reste des points (prérequis manquants d'abord). Renvoie les
 * compétences montées.
 */
export function referenceLearn(data: CharacterData, build: ReferenceBuild): SkillId[] {
  const learned: SkillId[] = [];
  const raise = (id: SkillId, level: number, depth = 0): boolean => {
    const skill = SKILLS_BY_ID.get(id);
    if (!skill || depth > 8) return false;
    for (const r of skill.requires) if (skillLevel(data, r.skill) < r.level && !raise(r.skill, r.level, depth + 1)) return false;
    while (skillLevel(data, id) < level) {
      if (learnSkill(data, id) !== "ok") return false;
      learned.push(id);
    }
    return true;
  };
  for (const [id, level] of build.plan) if (!raise(id, level)) break;
  return learned;
}

/** Barre et liste de soutien d'une barre type, réduites aux compétences apprises. */
export function referenceBars(data: CharacterData, build: ReferenceBuild): { skillOrder: SkillId[]; supportOrder: SkillId[] } {
  const known = (id: SkillId) => skillLevel(data, id) > 0;
  return {
    skillOrder: build.skillOrder.filter(known).slice(0, AUTO_SKILL_SLOTS),
    supportOrder: build.supportOrder.filter(known).slice(0, SUPPORT_SKILL_SLOTS),
  };
}

/** Simule un joueur seul en auto-combat pendant `minutes` minutes de jeu. */
export function runBot(role: Job, minutes: number, seedOrOptions: number | BotOptions = 1): BotRun {
  const opts: BotOptions = typeof seedOrOptions === "number" ? { seed: seedOrOptions } : seedOrOptions;
  let s = opts.seed ?? 1;
  const rng = () => {
    // Générateur congruentiel simple et déterministe.
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const startLevel = opts.startLevel ?? 1;
  const zoneFor = (id: ZoneId) => {
    const z = zoneFromDef(ZONES.find((d) => d.id === id)!);
    // Le joueur seul évite le boss (réglage par défaut) : la mesure se fait sans lui, à aléa identique (contrat 2.13).
    z.boss = null;
    return z;
  };
  let zone = zoneFor(opts.route ? opts.route(startLevel) : (opts.zone ?? "jarnvidr"));
  let world = new World(zone, { rng });
  /** Temps passé dans les cartes précédentes du parcours, en secondes. */
  let timeBefore = 0;
  const ref = opts.reference;
  // Barre type : même personnage, son arbre de départ (vidé par `jobCharacter`) suit ensuite le plan.
  const data = jobCharacter(zone.info.id, zone.playerSpawn, ref?.job ?? role);
  const learn = (d: CharacterData) => (ref ? referenceLearn(d, ref) : botLearn(d));
  const bars = (d: CharacterData) => (ref ? referenceBars(d, ref) : botBars(d));
  const allocate = (d: CharacterData) => botAllocate(d, ref?.attributes);
  // Niveau de métier d'un vrai joueur parti du niveau 1 : l'XP de métier des monstres vaut environ JOB_XP_RATIO fois
  // leur XP de base, aux taux du serveur (une classe de départ arrive ainsi avec ses sorts, pas au métier 1).
  let baseXp = 0;
  while (data.level < startLevel) {
    baseXp += xpToNext(data.level) - data.xp;
    addXp(data, xpToNext(data.level) - data.xp);
  }
  data.xp = 0;
  if (!isEvolution(role)) addJobXp(data, realisticJobXp(baseXp));
  data.hp = Number.MAX_SAFE_INTEGER; // ramené aux PV max par addPlayer
  // Équipement forgé du palier 1 quand aucun équipement n'est donné.
  // Objets encore trop hauts pour le personnage : portés dès qu'il atteint leur niveau.
  let pendingGear = equipGear(data, ref?.gear ?? opts.gear ?? TIER1_GEAR[role]);
  allocate(data);
  learn(data);
  Object.assign(data.autoCombat.config, bars(data));
  for (const def of BOT_POTIONS) data.inventory.push(createItem(def, { quantity: 9999 }));
  fillCart(data);
  let p = world.addPlayer({ characterId: 1, name: "Bot", data });
  if (ref?.homun) world.homunCreate(p.id, ref.homun);
  world.setAutoEnabled(p.id, true);
  let currentTargets = "";
  let lastLevel = p.data.level;
  const stopAt = opts.stopAtLevel ?? 10;
  const run: BotRun = { levelTimes: new Map(), deaths: 0, kills: 0, loot: 0, finalLevel: startLevel };
  const ticks = minutes * 60 * 20;
  // Comme un vrai joueur, le bot évite un type de monstre qui l'a tué `BOT_AVOID_AFTER_DEATHS` fois à ce niveau
  // (il le retire de ses cibles jusqu'au niveau suivant ; un monstre agressif peut encore l'attaquer).
  const deathsBy = new Map<MonsterTypeId, number>();
  for (let i = 0; i < ticks; i++) {
    const t = avoidTypes(targetsForLevel(p.data.level, zone.info.id), deathsBy);
    if (t.join() !== currentTargets) {
      currentTargets = t.join();
      world.setAutoConfig(p.id, { ...bars(p.data), targets: t, potionBelowPct: BOT_POTION_BELOW_PCT, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
    }
    // Répartition des points façon Ragnarok (voir `BOT_BUILDS`), par le message du joueur.
    if (lastLevel !== p.data.level) {
      lastLevel = p.data.level;
      // Parcours : carte suivante (le personnage garde tout, il arrive au point d'apparition).
      const next = opts.route?.(p.data.level);
      if (next && next !== zone.info.id) {
        const d = p.data;
        timeBefore += world.time;
        world.removePlayer(p.id);
        zone = zoneFor(next);
        world = new World(zone, { rng });
        d.zone = zone.info.id;
        d.pos = { ...zone.playerSpawn };
        p = world.addPlayer({ characterId: 1, name: "Bot", data: d });
        if (ref?.homun) world.homunCreate(p.id, ref.homun);
        world.setAutoEnabled(p.id, true);
        currentTargets = "";
        world.setAutoConfig(p.id, { ...bars(p.data), targets: targetsForLevel(p.data.level, zone.info.id), potionBelowPct: BOT_POTION_BELOW_PCT, restBelowPct: 50, hunt: { mode: "zone" }, cureAilments: [], bosses: "avoid" });
      }
      const copy = structuredClone(p.data);
      for (const [a, n] of Object.entries(allocate(copy)) as Array<[Attribute, number]>) world.raiseAttribute(p.id, a, n);
      if (pendingGear.length > 0) {
        const items = pendingGear;
        pendingGear = [];
        for (const def of items) {
          const fresh = gearItem(def);
          p.data.inventory.push(fresh);
          if (world.equipItem(p.id, fresh.uid) !== "ok") {
            p.data.inventory = p.data.inventory.filter((i) => i.uid !== fresh.uid);
            pendingGear.push(def);
          }
        }
      }
    }
    world.step();
    opts.onTick?.(world, p.id);
    for (const ev of world.drainEvents()) {
      opts.observe?.(ev, p.id);
      if (ev.kind === "level_up") run.levelTimes.set(ev.level, timeBefore + world.time);
      // Niveau de métier : le bot dépense son point aussitôt et remet son ordre à jour.
      if (ev.kind === "job_level_up" && ev.target === p.id) {
        const copy = structuredClone(p.data);
        for (const id of learn(copy)) world.learn(p.id, id);
        fillCart(p.data);
        world.setAutoConfig(p.id, { ...p.data.autoCombat.config, ...bars(p.data) });
      }
      if (ev.kind === "death" && ev.target === p.id) {
        run.deaths++;
        const killer = ev.source ? world.allMonsters().find((m) => m.id === ev.source)?.type.id : undefined;
        if (killer) deathsBy.set(killer, (deathsBy.get(killer) ?? 0) + 1);
      }
      if (ev.kind === "level_up") deathsBy.clear();
      if (ev.kind === "death" && ev.target !== p.id) run.kills++;
    }
    for (const o of world.drainOutbox()) if ("items" in o.msg) run.loot += o.msg.items.length;
    // Équipe tout objet trouvé qui vaut mieux que l'objet porté (simplification) ; une arme seulement si elle est
    // du même type que l'arme portée, car les compétences du bot en dépendent (armes en butin, 19/12/2026).
    for (const item of [...p.data.inventory]) {
      const loc = item.equip?.locations[0];
      const slot = loc === "accessory" ? "accessory_1" : loc;
      const worn = slot ? p.data.equipment[slot] : undefined;
      if (item.equip?.weapon && worn?.equip?.weapon && item.equip.weapon.type !== worn.equip.weapon.type) continue;
      if (item.kind === "equipment" && slot && itemScore(item) > itemScore(worn)) world.equipItem(p.id, item.uid);
    }
    if (p.data.level >= stopAt && run.levelTimes.has(stopAt)) break;
  }
  run.finalLevel = p.data.level;
  return run;
}
