/**
 * Boucle de jeu sans rendu : relie la connexion, l'état et les intentions du joueur.
 * Le rendu et l'interface lisent `state` et appellent les actions ; les tests pilotent tout directement.
 */
import {
  ATTRIBUTE_MAX,
  LIMITS,
  PARTY,
  type Attribute,
  type AutoCombatConfig,
  type ChatChannel,
  type ClientMessage,
  type EntityId,
  type Element,
  type EquipSlot,
  type Evolution,
  type HomunSpecies,
  type ItemUid,
  type SkillTree,
  type ServerMessage,
  type SkillId,
  type Vec2,
} from "../../../shared/protocol";
import { isBlockedTile } from "../../../shared/simulation";
import { PING_INTERVAL_MS, TICK_MS } from "../config";
import { raiseCost } from "./attributes";
import { clampPotionPct, cloneConfig, toggleTargetType } from "./autocombat";
import { COMMAND_HELP, parseCommand } from "./commands";
import { FocusController } from "./focus";
import { bestPotion, checkBuy } from "./potions";
import { REJECT_TEXT } from "./labels";
import { barSkills, cooldownRemaining, learnedLevel, levelInfo } from "./skills";
import { GameState, type GameStateHooks } from "./state";
import { cleanChat, TokenBucket } from "./text";

export interface Sender {
  /** Vrai si un message envoyé maintenant partira réellement. */
  readonly isOpen: boolean;
  send(msg: ClientMessage): boolean;
}

export type SkillUseResult = "sent" | "unknown" | "locked" | "cooldown" | "dead" | "no_target" | "offline";
export type ChatResult = "sent" | "invalid" | "rate" | "offline" | "unknown_command";
export type PotionResult = "sent" | "none" | "cooldown" | "dead" | "offline";
export type BuyResult = "sent" | "invalid" | "currency" | "offline";

/** Délai par défaut quand le serveur demande de ralentir sans préciser `retryAfterMs`. */
const DEFAULT_THROTTLE_MS = 2000;

export class GameSession {
  readonly state: GameState;
  readonly focus = new FocusController();
  private tickAccumulator = 0;
  private lastSentMoving = false;
  private lastPing = -Infinity;
  private readonly chatBucket = new TokenBucket(LIMITS.chatPerSecond, LIMITS.chatBurst);
  /** Le serveur a demandé de ralentir : on suspend les messages facultatifs jusqu'à cette date. */
  throttledUntil = -Infinity;
  private now = 0;

  constructor(
    private readonly sender: Sender,
    hooks: GameStateHooks = {},
  ) {
    this.state = new GameState({
      ...hooks,
      onError: (e) => {
        if (e.code === "rate_limited") this.throttledUntil = this.now + (e.retryAfterMs ?? DEFAULT_THROTTLE_MS);
        hooks.onError?.(e);
      },
    });
  }

  onMessage(msg: ServerMessage, now: number): void {
    this.now = now;
    if (msg.t === "welcome") this.focus.reset();
    this.state.handle(msg, now);
    if (msg.t === "snapshot" || (msg.t === "event" && msg.kind === "death")) {
      for (const id of [this.focus.hovered, this.focus.selected]) {
        if (id && (!this.state.latest.has(id) || this.state.isDead(id))) this.focus.forget(id);
      }
    }
  }

  get throttled(): boolean {
    return this.now < this.throttledUntil;
  }

  /**
   * Avance la boucle client de `dtMs`. `dir` est la direction monde voulue au clavier.
   * Envoie un `move` par tick serveur tant que le joueur se déplace, puis un `move` nul à l'arrêt.
   */
  update(dtMs: number, dir: Vec2, now: number): void {
    this.now = now;
    this.tickAccumulator = Math.min(this.tickAccumulator + dtMs, TICK_MS * 5);
    while (this.tickAccumulator >= TICK_MS) {
      this.tickAccumulator -= TICK_MS;
      this.tick(dir, now);
    }
    this.state.predictor.setTickProgress(this.tickAccumulator / TICK_MS);
    this.state.predictor.decayOffset(dtMs / 1000);
    this.state.prune(now);
    this.flushFocus(now);
    if (now - this.lastPing >= PING_INTERVAL_MS && !this.throttled) {
      this.lastPing = now;
      this.send({ t: "ping", clientTime: now });
    }
  }

  /** Un tick d'intention de déplacement. */
  tick(dir: Vec2, now = this.now): void {
    const s = this.state;
    if (!s.canMove() || !s.zone || !this.sender.isOpen) {
      this.lastSentMoving = false;
      return;
    }
    const moving = dir.x !== 0 || dir.y !== 0;
    if (!moving && !this.lastSentMoving) return;
    const msg = s.predictor.applyInput(s.zone, moving ? dir : { x: 0, y: 0 });
    this.sender.send(msg);
    s.onSent(msg, now, s.latency.smoothedRtt ?? 100);
    this.lastSentMoving = moving;
  }

  // --- Cible et focus --------------------------------------------------------

  /** Clic sur une entité : sélection (cible des compétences) et focus de l'auto-combat si c'est un monstre. */
  select(id: EntityId | null): void {
    const e = id ? this.state.latest.get(id) : undefined;
    this.state.target = e && !this.state.isDead(e.id) ? e.id : null;
    this.focus.selected = e && e.kind === "monster" && !this.state.isDead(e.id) ? e.id : null;
    this.flushFocus(this.now);
  }

  /** Survol d'un monstre (ou null) : focus temporaire de l'auto-combat. */
  hover(id: EntityId | null): void {
    const e = id ? this.state.latest.get(id) : undefined;
    this.focus.hovered = e && e.kind === "monster" && !this.state.isDead(e.id) ? e.id : null;
    this.flushFocus(this.now);
  }

  private flushFocus(now: number): void {
    if (this.throttled) return;
    const msg = this.focus.poll(now);
    if (msg && this.send(msg)) this.focus.markSent(msg, now);
  }

  // --- Compétences -----------------------------------------------------------

  /** Compétence de l'emplacement `key` (1 à 6) de la barre. */
  slotSkill(key: number): SkillId | null {
    const me = this.state.me;
    if (!me) return null;
    return barSkills(this.state.skills, me)[key - 1]?.id ?? null;
  }

  /**
   * Utilise une compétence sur la cible sélectionnée.
   * - `self` : cible nulle ;
   * - `enemy` : monstre sélectionné, sinon survolé, sinon `null` : le serveur prend la cible de
   *   l'auto-combat, à défaut le monstre autorisé le plus proche à portée (contrat 2.1) ;
   * - `ally` : joueur sélectionné, sinon soi-même.
   * Les refus évidents (verrouillée, en recharge, recharge globale, K.O., aucun monstre à portée)
   * sont signalés localement sans rien envoyer.
   */
  useSkill(id: SkillId, now = this.now): SkillUseResult {
    const s = this.state;
    const skill = s.skill(id);
    const me = s.me;
    if (!skill || !me) return "unknown";
    const level = learnedLevel(me, skill);
    if (level === 0 || skill.target === "passive") {
      s.notify("rejected", `${skill.name} : ${level === 0 ? "pas encore apprise" : "passive"}`, now);
      return "locked";
    }
    // Barre unique (Ragnarok 3) : seulement la barre et la liste de soutien.
    const { skillOrder, supportOrder } = me.autoCombat.config;
    if (!skill.basic && !skillOrder.includes(id) && !(supportOrder ?? []).includes(id)) {
      s.notify("rejected", `${skill.name} : ${REJECT_TEXT.not_on_bar.toLowerCase()}`, now);
      return "locked";
    }
    if (s.you && s.isDead(s.you)) {
      s.notify("rejected", REJECT_TEXT.dead, now);
      return "dead";
    }
    const serverNow = s.wallClock.serverNow(now);
    if (cooldownRemaining(me.cooldownsUntil, id, serverNow) > 0 || me.globalCooldownUntil > serverNow) {
      s.notify("rejected", `${skill.name} : ${REJECT_TEXT.cooldown.toLowerCase()}`, now);
      return "cooldown";
    }
    const target = this.skillTarget(skill.target, levelInfo(skill, level).range);
    if (target === undefined) {
      s.notify("rejected", `${skill.name} : aucun monstre à portée`, now);
      return "no_target";
    }
    return this.send({ t: "use_skill", skill: id, target }) ? "sent" : "offline";
  }

  /** Bouton de soutien : le serveur lance à la suite les renforts de la liste de soutien. */
  useSupport(now = this.now): SkillUseResult {
    const s = this.state;
    const me = s.me;
    if (!me) return "unknown";
    if ((me.autoCombat.config.supportOrder ?? []).length === 0) {
      s.notify("rejected", "Soutien : liste vide (réglages de l'auto-combat)", now);
      return "locked";
    }
    if (s.you && s.isDead(s.you)) {
      s.notify("rejected", REJECT_TEXT.dead, now);
      return "dead";
    }
    return this.send({ t: "use_support" }) ? "sent" : "offline";
  }

  /** Cible d'une compétence ; `undefined` = aucune cible possible (rien n'est envoyé). */
  private skillTarget(kind: "self" | "enemy" | "ally", range: number): EntityId | null | undefined {
    const s = this.state;
    const sel = s.target ? s.latest.get(s.target) : undefined;
    switch (kind) {
      case "self":
        return null;
      case "enemy": {
        if (sel && sel.kind === "monster" && !s.isEvading(sel.id)) return sel.id;
        const hovered = this.focus.hovered;
        if (hovered && !s.isEvading(hovered)) return hovered;
        // Le serveur choisit : cible de l'auto-combat, sinon le plus proche à portée.
        const auto = s.autoTarget;
        if ((auto && s.latest.has(auto) && !s.isDead(auto)) || this.nearestMonster(range)) return null;
        return undefined;
      }
      case "ally":
        if (sel && sel.kind === "player") return sel.id;
        // Monstre sélectionné : un soin direct blesse un mort-vivant ; sinon le serveur lance la compétence sur soi.
        if (sel && sel.kind === "monster") return sel.id;
        return s.you;
    }
  }

  /** Monstre vivant le plus proche à portée, en préférant ceux qui ne sont pas attribués à un autre joueur. */
  private nearestMonster(range: number): EntityId | null {
    const s = this.state;
    const me = s.predictor.pos ?? s.selfEntity?.pos;
    if (!me) return null;
    let best: { id: EntityId; score: number } | null = null;
    for (const e of s.latest.values()) {
      if (e.kind !== "monster" || s.isDead(e.id) || e.evading || e.hidden) continue;
      const d = Math.hypot(e.pos.x - me.x, e.pos.y - me.y);
      if (d > range) continue;
      const score = d + (s.isTaggedByOther(e) ? 1000 : 0);
      if (!best || score < best.score) best = { id: e.id, score };
    }
    return best?.id ?? null;
  }

  // --- Combat automatique ------------------------------------------------------

  toggleAuto(now = this.now): boolean {
    const enabled = !this.state.auto.enabled;
    if (!this.send({ t: "auto_toggle", enabled })) return false;
    this.state.auto.requestEnabled(enabled, now);
    return true;
  }

  setAutoConfig(config: AutoCombatConfig, now = this.now): boolean {
    const clean = cloneConfig(config);
    clean.potionBelowPct = clampPotionPct(clean.potionBelowPct);
    clean.restBelowPct = clampPotionPct(clean.restBelowPct);
    if (!this.send({ t: "auto_config", config: clean })) return false;
    this.state.auto.requestConfig(clean, now);
    return true;
  }

  /** Bascule un type de monstre dans la sélection de l'auto-combat (un clic). */
  toggleAutoTarget(type: string, now = this.now): boolean {
    const config = cloneConfig(this.state.auto.config);
    config.targets = toggleTargetType(config.targets, type);
    return this.setAutoConfig(config, now);
  }

  /** Revient à « tous les monstres ». */
  targetAllMonsters(now = this.now): boolean {
    const config = cloneConfig(this.state.auto.config);
    config.targets = "all";
    return this.setAutoConfig(config, now);
  }

  // --- Déplacement vers un point ----------------------------------------------

  /** Clic sur la carte : aller jusqu'au point (chemin calculé par le serveur). */
  moveTo(pos: Vec2): boolean {
    const zone = this.state.zone;
    if (!zone || !this.state.canMove()) return false;
    const clamped = { x: Math.max(0, Math.min(zone.width, pos.x)), y: Math.max(0, Math.min(zone.height, pos.y)) };
    if (isBlockedTile(zone, Math.floor(clamped.x), Math.floor(clamped.y))) {
      this.state.notify("rejected", REJECT_TEXT.unreachable, this.now);
      return false;
    }
    if (!this.send({ t: "move_to", pos: clamped })) return false;
    this.state.moveTarget = clamped;
    return true;
  }

  // --- Objets et attributs --------------------------------------------------------

  /** `offhand` (2.23) : en main gauche, pour la Lame d'ombre (`DUAL_WIELD`). */
  equip(item: ItemUid, offhand = false): boolean {
    return this.send({ t: "equip", item, ...(offhand ? { offhand: true as const } : {}) });
  }

  unequip(slot: EquipSlot): boolean {
    return this.send({ t: "unequip", slot });
  }

  /** Boit un consommable précis de l'inventaire. */
  useItem(item: ItemUid): boolean {
    return this.send({ t: "use_item", item });
  }

  /**
   * Lance une potion de renfort ou une huile sur le joueur sélectionné (2.19, Lancer de potion). Sans joueur
   * sélectionné : rien n'est envoyé, un avis le dit.
   */
  throwItem(item: ItemUid): boolean {
    const s = this.state;
    const sel = s.target ? s.latest.get(s.target) : undefined;
    if (!sel || sel.kind !== "player" || sel.id === s.you) {
      s.notify("rejected", "Sélectionnez d'abord le joueur qui recevra la potion.", performance.now());
      return false;
    }
    return this.send({ t: "use_item", item, target: sel.id });
  }

  /**
   * Boit la meilleure potion utilisable (touche H). Refus locaux évidents (aucune potion,
   * recharge, K.O.) signalés sans rien envoyer.
   */
  drinkPotion(now = this.now): PotionResult {
    const s = this.state;
    const me = s.me;
    if (!me || !this.sender.isOpen) return "offline";
    if (s.you && s.isDead(s.you)) return this.localReject("dead", now, "dead");
    const potion = bestPotion(s.inventory, s.shop, me.level);
    if (!potion) {
      s.notify("rejected", "Aucune potion utilisable : passez à la boutique (B)", now);
      return "none";
    }
    const serverNow = s.wallClock.serverNow(now);
    if (serverNow !== null && me.itemCooldownUntil > serverNow) return this.localReject("cooldown", now, "cooldown");
    return this.send({ t: "use_item", item: potion.uid }) ? "sent" : "offline";
  }

  /** Achat à la boutique ; refusé localement si la monnaie manque. */
  buy(item: string, quantity: number, now = this.now): BuyResult {
    const s = this.state;
    if (!s.me || !this.sender.isOpen) return "offline";
    const check = checkBuy(s.shop.find((o) => o.item === item), quantity, s.me.currency, LIMITS.buyMax);
    if (check === "invalid") return "invalid";
    if (check === "currency") return this.localReject("not_enough_currency", now, "currency");
    return this.send({ t: "buy", item, quantity }) ? "sent" : "offline";
  }

  // --- Itémisation (contrat 2.9) : fabrication, raffinage, affixes, âmes, recyclage ---

  craft(recipe: string, stars: number, element?: Element): boolean {
    return this.send({ t: "craft", recipe, stars, ...(element ? { element } : {}) });
  }

  refine(item: ItemUid): boolean {
    return this.send({ t: "refine", item });
  }

  forgeAffix(item: ItemUid): boolean {
    return this.send({ t: "forge_affix", item });
  }

  insertSoul(soul: ItemUid, item: ItemUid): boolean {
    return this.send({ t: "insert_soul", soul, item });
  }

  salvage(item: ItemUid, quantity: number): boolean {
    return this.send({ t: "salvage", item, quantity });
  }

  /** Heure de bonus (2.25) : allumer ou mettre en pause. */
  toggleBonus(enabled: boolean): boolean {
    return this.send({ t: "bonus_toggle", enabled });
  }

  /** Build conseillé (2.25) : points libres et barres. */
  applyReferenceBuild(id: string): boolean {
    return this.send({ t: "apply_reference_build", id });
  }

  /** Coffre : déposer ou reprendre `quantity` unités d'un objet (près du gardien, vérifié par le serveur). */
  storageDeposit(item: ItemUid, quantity: number): boolean {
    return this.send({ t: "storage_deposit", item, quantity });
  }

  storageWithdraw(item: ItemUid, quantity: number): boolean {
    return this.send({ t: "storage_withdraw", item, quantity });
  }

  /** Échoppe (2.17) : ouvrir la sienne, sur place. */
  vendOpen(title: string, entries: Array<{ item: ItemUid; quantity: number; price: number }>): boolean {
    return this.send({ t: "vend_open", title, entries });
  }

  /** Échoppe (2.17) : fermer la sienne. */
  vendClose(): boolean {
    return this.send({ t: "vend_close" });
  }

  /** Échoppe (2.17) : voir celle d'un autre joueur (réponse `vend_shop`). */
  vendBrowse(vendor: EntityId): boolean {
    return this.send({ t: "vend_browse", vendor });
  }

  /** Échoppe (2.17) : acheter `quantity` unités d'une ligne au prix vu. */
  vendBuy(vendor: EntityId, item: ItemUid, quantity: number, price: number): boolean {
    return this.send({ t: "vend_buy", vendor, item, quantity, price });
  }

  /** Chariot (2.16) : ranger un objet du sac. */
  cartPut(item: ItemUid, quantity: number): boolean {
    return this.send({ t: "cart_put", item, quantity });
  }

  /** Chariot (2.16) : sortir un objet. */
  cartTake(item: ItemUid, quantity: number): boolean {
    return this.send({ t: "cart_take", item, quantity });
  }

  /** Homoncule (2.21) : créer (ou remplacer) son homoncule de cette espèce. */
  homunCreate(species: HomunSpecies): boolean {
    return this.send({ t: "homun_create", species });
  }

  /** Homoncule (2.21) : dépenser un point de compétence. */
  homunLearn(skill: string): boolean {
    return this.send({ t: "homun_learn", skill });
  }

  /** Homoncule (2.21) : évolution (intimité et Pierre d'éveil). */
  homunEvolve(): boolean {
    return this.send({ t: "homun_evolve" });
  }

  /** Demande le classement des forgerons (2.16). */
  requestForgeRanking(): boolean {
    return this.send({ t: "forge_ranking" });
  }

  /** Rendre une quête journalière terminée (près du donneur de quêtes). */
  claimQuest(quest: string): boolean {
    return this.send({ t: "quest_claim", quest });
  }

  /** Prendre les quêtes du jour auprès de la messagère : l'automatisation démarre côté serveur. */
  takeQuests(): boolean {
    return this.send({ t: "quest_take" });
  }

  /** Relancer (ou couper) l'automatisation des quêtes, de n'importe où. */
  setQuestAuto(enabled: boolean): boolean {
    return this.send({ t: "quest_auto", enabled });
  }

  /** Refus décidé sans aller-retour : même texte que le refus du serveur. */
  private localReject<R extends string | boolean>(reason: keyof typeof REJECT_TEXT, now: number, result: R): R {
    this.state.notify("rejected", REJECT_TEXT[reason], now);
    return result;
  }

  /** Passe à un autre build enregistré (2.20, préréglage complet). Refusé localement en combat. */
  setBuild(build: number, now = this.now): boolean {
    const me = this.state.me;
    if (!me || me.build === build) return false;
    if (me.inCombat) return this.localReject("in_combat", now, false);
    return this.send({ t: "set_build", build });
  }

  /** Remet les attributs du build actif à zéro (2.20, gratuit, hors combat). */
  resetAttributes(now = this.now): boolean {
    const me = this.state.me;
    if (!me) return false;
    if (me.inCombat) return this.localReject("in_combat", now, false);
    return this.send({ t: "reset_attributes" });
  }

  /** Évolue vers `job`, définitivement (classe de départ au métier maximal). Refusé localement en combat. */
  evolve(job: Evolution, now = this.now): boolean {
    const me = this.state.me;
    if (!me) return false;
    if (me.inCombat) return this.localReject("in_combat", now, false);
    return this.send({ t: "evolve", job });
  }

  /** Monte une compétence d'un niveau (1 point de son arbre). */
  learnSkill(skill: SkillId): boolean {
    return this.send({ t: "learn_skill", skill });
  }

  /** Remet un arbre à zéro (gratuit, hors combat). */
  resetSkills(tree: SkillTree, now = this.now): boolean {
    const me = this.state.me;
    if (!me) return false;
    if (me.inCombat) return this.localReject("in_combat", now, false);
    return this.send({ t: "reset_skills", tree });
  }

  /** Monte un attribut de `amount` crans (coût croissant de Ragnarok). Refusé localement si impossible. */
  raiseAttribute(attribute: Attribute, amount = 1, now = this.now): boolean {
    const me = this.state.me;
    if (!me || !Number.isInteger(amount) || amount < 1) return false;
    const value = me.attributes[attribute];
    if (value + amount > ATTRIBUTE_MAX) return this.localReject("attribute_max", now, false);
    if (raiseCost(value, amount) > me.unspentPoints) return this.localReject("not_enough_points", now, false);
    return this.send({ t: "raise_attribute", attribute, amount });
  }

  /** S'asseoir (régénération doublée) ou se relever. Le serveur relève le joueur dès qu'il agit. */
  sit(sitting: boolean): boolean {
    const me = this.state.me;
    if (!me || me.sitting === sitting) return false;
    return this.send({ t: "sit", sitting });
  }

  toggleSit(): boolean {
    return this.sit(!this.state.me?.sitting);
  }

  // --- Chat ---------------------------------------------------------------------------

  /**
   * Message de chat, ou commande (`/inviter Nom`, `/quitter`, `/exclure Nom`, `/g texte`).
   * Une commande de groupe traitée compte comme `sent`, même refusée localement.
   */
  chat(channel: ChatChannel, raw: string, now = this.now): ChatResult {
    const command = parseCommand(raw);
    if (command) {
      if (!this.sender.isOpen) return "offline";
      switch (command.kind) {
        // Un refus local est déjà signalé par une notification : la saisie est vidée quand même.
        case "invite":
          this.partyInvite(command.name, now);
          return "sent";
        case "leave":
          this.partyLeave(now);
          return "sent";
        case "kick":
          this.partyKick(command.name, now);
          return "sent";
        case "party":
          return this.chat("party", command.text, now);
        case "unknown":
          this.state.pushChat({ channel: "system", from: "Jeu", text: COMMAND_HELP });
          return "unknown_command";
      }
    }
    const text = cleanChat(raw);
    if (text === null) return "invalid";
    if (!this.sender.isOpen) return "offline";
    if (this.throttled || !this.chatBucket.take(now)) return "rate";
    return this.send({ t: "chat", channel, text }) ? "sent" : "offline";
  }

  // --- Groupe ---------------------------------------------------------------------------

  /** Invite un joueur par son nom. Refus évidents (non-chef, groupe plein, soi-même) signalés localement. */
  partyInvite(rawName: string, now = this.now): boolean {
    const s = this.state;
    const name = rawName.trim();
    if (!name) return false;
    if (!s.canInvite) return this.localReject("not_party_leader", now, false);
    if (s.party && s.party.members.length >= PARTY.maxSize) return this.localReject("party_full", now, false);
    const me = s.selfEntity?.name;
    if (me && me.toLowerCase() === name.toLowerCase()) return this.localReject("invalid_target", now, false);
    if (s.party?.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return this.localReject("already_in_party", now, false);
    if (!this.send({ t: "party_invite", name })) return false;
    s.pushChat({ channel: "system", from: "Groupe", text: `Invitation envoyée à ${name}.` });
    return true;
  }

  /** Répond à une invitation reçue. */
  partyAnswer(from: string, accept: boolean): boolean {
    this.state.dropInvite(from);
    return this.send({ t: "party_answer", from, accept });
  }

  partyLeave(now = this.now): boolean {
    if (!this.state.party) return this.localReject("no_party", now, false);
    return this.send({ t: "party_leave" });
  }

  /** Exclut un membre (chef seulement). */
  partyKick(rawName: string, now = this.now): boolean {
    const s = this.state;
    const name = rawName.trim();
    if (!s.party) return this.localReject("no_party", now, false);
    if (s.party.leader !== s.you) return this.localReject("not_party_leader", now, false);
    if (!s.party.members.some((m) => m.id !== s.you && m.name.toLowerCase() === name.toLowerCase())) {
      return this.localReject("player_not_found", now, false);
    }
    return this.send({ t: "party_kick", name });
  }

  /** Millisecondes avant de pouvoir reparler. */
  chatWaitMs(now = this.now): number {
    return Math.max(this.chatBucket.waitMs(now), this.throttledUntil - now, 0);
  }

  onDisconnected(): void {
    this.state.onDisconnected();
    this.focus.reset();
    this.lastSentMoving = false;
    this.tickAccumulator = 0;
  }

  private send(msg: ClientMessage): boolean {
    return this.sender.send(msg);
  }
}
