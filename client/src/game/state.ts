/**
 * État du jeu côté client et traitement des messages serveur, sans rendu ni DOM.
 */
import { MONSTER_SKILL_NAMES, NPC, PARTY, type NpcRole } from "../../../shared/protocol";
import type {
  HomunSkillInfo,
  ChatChannel,
  ClientMessage,
  EntityId,
  EntityState,
  ItemInstance,
  BossStatus,
  MonsterTypeId,
  MonsterTypeInfo,
  PartyState,
  Recipe,
  ReferenceBuildInfo,
  RejectReason,
  RiftState,
  SelfState,
  ServerMessage,
  ShopOffer,
  SkillInfo,
  Vec2,
  ZoneInfo,
  VendingEntry,
} from "../../../shared/protocol";
import { CHAT_HISTORY, INTERPOLATION_DELAY_MS, TICK_MS } from "../config";
import { AutoCombatModel } from "./autocombat";
import { WallClock } from "./clock";
import { displayName, gainedItems } from "./inventory";
import { AILMENT_TEXT, formatStat, MONSTER_NAMES, REJECT_TEXT, ZONE_SHORT_NAMES } from "./labels";
import { LatencyTracker } from "./latency";
import { Predictor } from "./prediction";
import { ServerClock, SnapshotBuffer } from "./interpolation";
import { AnimCues } from "./anim-cues";

export interface ChatLine {
  /** Canal ; `system` = message du client lui-même (connexion, erreurs…), affiché dans tous les onglets. */
  channel: ChatChannel | "system";
  from: string;
  text: string;
}

export type FloaterKind = "damage" | "damage_taken" | "crit" | "miss" | "heal" | "death" | "respawn" | "level_up" | "skill";

/** Texte flottant au-dessus d'une entité (dégâts, mort…). */
export interface Floater {
  id: number;
  kind: FloaterKind;
  text: string;
  pos: Vec2;
  born: number;
}

export const FLOATER_LIFETIME_MS = 1200;

export type NoticeKind = "loot" | "level_up" | "rejected" | "info";

/** Notification affichée quelques secondes (butin, montée de niveau, refus…). */
export interface Notice {
  id: number;
  kind: NoticeKind;
  text: string;
  /** Butin : objets reçus (pour la couleur de rareté). */
  items?: ItemInstance[];
  born: number;
}

export const NOTICE_LIFETIME_MS: Record<NoticeKind, number> = {
  loot: 5000,
  level_up: 5000,
  rejected: 1800,
  info: 3000,
};

/** Notifications gardées au plus (les plus anciennes partent). */
const MAX_NOTICES = 6;

/** Distance à laquelle on considère la destination d'un `move_to` atteinte. */
const ARRIVAL_DISTANCE = 0.6;
/** Vitesse de résorption de l'écart visuel du joueur lors d'un changement de mode d'affichage. */
const SELF_SMOOTHING_RATE = 10;

export type ServerError = Extract<ServerMessage, { t: "error" }>;
export type ServerErrorCode = ServerError["code"];

export interface GameStateHooks {
  /** Nouveau jeton reçu dans `welcome` : à mémoriser. */
  onToken?: (token: string) => void;
  /** Erreur serveur reçue. */
  onError?: (error: ServerError) => void;
}

export type { MonsterTypeInfo };

/** Invitation de groupe reçue (`party_invite`), avec son expiration en temps local. */
export interface PartyInvite {
  from: string;
  expiresAt: number;
}

export class GameState {
  you: EntityId | null = null;
  zone: ZoneInfo | null = null;
  /** Dernier état connu (non interpolé) de chaque entité. */
  latest = new Map<EntityId, EntityState>();
  readonly buffer = new SnapshotBuffer();
  readonly clock = new ServerClock();
  readonly wallClock = new WallClock();
  readonly predictor = new Predictor();
  readonly latency = new LatencyTracker();
  readonly chat: ChatLine[] = [];
  floaters: Floater[] = [];
  notices: Notice[] = [];
  /** Entités signalées mortes par un `event` et pas encore réapparues. */
  readonly dead = new Set<EntityId>();
  /** Attaques et coups reçus récents, pour les animations des modèles. */
  readonly cues = new AnimCues();
  /** Cible sélectionnée par le joueur (clic). */
  target: EntityId | null = null;
  lastTick = -1;

  /** Compétences connues (toutes, tous rôles confondus). */
  skills: SkillInfo[] = [];
  /** État propre au joueur (`welcome` puis `self`). */
  me: SelfState | null = null;
  inventory: ItemInstance[] = [];
  /** Taille de l'inventaire, en emplacements (`welcome`). */
  inventorySize = 0;
  /** Articles de la boutique (`welcome`). */
  shop: ShopOffer[] = [];
  /** Coffre (`welcome` puis `storage`) et sa taille. */
  storage: ItemInstance[] = [];
  storageSize = 0;
  /** Recettes de la forge (`welcome`). */
  recipes: Recipe[] = [];
  /** Chariot (2.16, `welcome` puis `cart`) ; sa taille est `me.cartSize`. */
  cart: ItemInstance[] = [];
  /** Compétences d'homoncule, toutes espèces (2.21, `welcome`). */
  homunSkills: HomunSkillInfo[] = [];
  /** Builds conseillés, toutes évolutions (2.24, `welcome`). */
  referenceBuilds: ReferenceBuildInfo[] = [];
  /** Faille ouverte sur le serveur (2.24), `null` = aucune. */
  rift: RiftState | null = null;
  /** Heure locale de réception du dernier `self` (décompte de l'heure de bonus). */
  private selfAt = 0;
  private buffSkillList: Array<Pick<SkillInfo, "id" | "name">> | null = null;

  /** Compétences du joueur et de l'homoncule (ces dernières sous `homun:<id>`), pour nommer les renforts. */
  buffSkills(): ReadonlyArray<Pick<SkillInfo, "id" | "name">> {
    this.buffSkillList ??= [...this.skills, ...this.homunSkills.map((s) => ({ id: `homun:${s.id}`, name: s.name }))];
    return this.buffSkillList;
  }
  /** Classement des forgerons (2.16), à la dernière demande ; `null` = jamais reçu. */
  forgeRanking: { entries: Array<{ name: string; points: number }>; points: number } | null = null;
  /** PNJ vers lequel le joueur marche pour lui parler (sa fenêtre s'ouvre à l'arrivée). */
  npcGoal: EntityId | null = null;
  /** Échoppe vers laquelle le joueur marche (2.17) : elle s'ouvre à portée (`VENDING.range`). */
  vendGoal: EntityId | null = null;
  /** Échoppe d'un autre joueur ouverte à l'écran (2.17, `vend_shop`) ; `null` = aucune. */
  vendShop: { vendor: EntityId; title: string; entries: VendingEntry[] } | null = null;
  /** Objets arrivés depuis la dernière ouverture de l'inventaire. */
  readonly newItems = new Set<string>();
  readonly auto = new AutoCombatModel();
  /** Types de monstres de la zone courante (`ZoneInfo.monsterTypes`). */
  readonly monsterTypes = new Map<MonsterTypeId, MonsterTypeInfo>();
  /** Destination d'un `move_to` en cours (marqueur sur la carte). */
  moveTarget: Vec2 | null = null;
  /** Jusqu'à quand le joueur est affiché à sa position prédite après un déplacement manuel. */
  manualUntil = -Infinity;
  /** Son groupe (`party`), `null` = aucun. */
  party: PartyState | null = null;
  /** Invitations reçues en attente de réponse, la plus récente en dernier. */
  invites: PartyInvite[] = [];

  private floaterSeq = 0;
  private noticeSeq = 0;
  private selfMode: "predicted" | "server" = "predicted";
  private selfOffset: Vec2 = { x: 0, y: 0 };
  private lastSelfRender: { pos: Vec2; at: number } | null = null;

  constructor(private readonly hooks: GameStateHooks = {}) {}

  handle(msg: ServerMessage, now: number): void {
    switch (msg.t) {
      case "welcome":
        this.you = msg.you;
        this.skills = msg.skills;
        this.selfAt = now;
        this.applySelf(msg.self);
        this.referenceBuilds = msg.referenceBuilds ?? [];
        this.rift = msg.rift ?? null;
        this.inventory = msg.inventory;
        this.inventorySize = msg.inventorySize;
        this.shop = msg.shop ?? [];
        this.storage = msg.storage ?? [];
        this.storageSize = msg.storageSize ?? 0;
        this.recipes = msg.recipes ?? [];
        this.cart = msg.cart ?? [];
        this.homunSkills = msg.homunSkills ?? [];
        this.buffSkillList = null;
        this.newItems.clear();
        this.auto.clearPending();
        this.enterZone(msg.zone);
        this.hooks.onToken?.(msg.token);
        break;
      case "zone_change":
        this.enterZone(msg.zone);
        this.pushChat({ channel: "system", from: "Jeu", text: `Vous entrez dans ${msg.zone.name}.` });
        break;
      case "snapshot":
        this.onSnapshot(msg, now);
        break;
      case "self":
        this.selfAt = now;
        this.applySelf(msg.self);
        break;
      case "inventory":
        for (const uid of gainedItems(this.inventory, msg.items).keys()) this.newItems.add(uid);
        this.inventory = msg.items;
        for (const uid of this.newItems) if (!msg.items.some((i) => i.uid === uid)) this.newItems.delete(uid);
        break;
      case "loot":
        this.onLoot(msg.items, now, msg.lost);
        break;
      case "hunt_reward":
        this.onHuntReward(msg, now);
        break;
      case "storage":
        this.storage = msg.items;
        break;
      case "cart":
        this.cart = msg.items;
        break;
      case "vend_shop":
        this.vendShop = { vendor: msg.vendor, title: msg.title, entries: msg.entries };
        break;
      case "vend_sold":
        this.notify("info", `Échoppe : ${msg.sale.buyer} achète ${msg.sale.quantity} × ${msg.sale.name} (+${msg.sale.quantity * msg.sale.price} ◉)`, now);
        break;
      case "vend_closed":
        if (msg.vendor === this.you) {
          const why = msg.reason === "sold_out" ? "tout est vendu" : msg.reason === "died" ? "vous avez été vaincu" : "fermée";
          this.notify("info", `Échoppe fermée : ${why}.`, now);
        } else if (this.vendShop?.vendor === msg.vendor) {
          this.vendShop = null;
          this.notify("info", msg.reason === "sold_out" ? "Cette échoppe a tout vendu." : "Cette échoppe vient de fermer.", now);
        }
        break;
      case "forge_ranking":
        this.forgeRanking = { entries: msg.entries, points: msg.points };
        break;
      case "quest_reward":
        this.onQuestReward(msg, now);
        break;
      case "craft_result":
      case "refine_result":
      case "affix_result":
      case "salvage_result":
      case "announce":
        this.onItemization(msg, now);
        break;
      case "boss_status":
        this.onBossStatus(msg.status);
        break;
      case "mvp": {
        const name = this.monsterName(msg.monsterType);
        const text = `${name} est vaincu ! Groupe vainqueur : ${msg.party.join(", ")}. MVP : ${msg.mvp}.`;
        this.pushChat({ channel: "system", from: "Annonce", text });
        this.notify("info", `MVP : ${msg.mvp} (${name})`, now);
        break;
      }
      case "mvp_reward": {
        const parts = [`+${msg.xp} XP`, ...msg.items.map((i) => `${i.name} ×${i.quantity}`)];
        this.notify("loot", `Récompense MVP : ${parts.join(", ")}`, now, msg.items.length > 0 ? msg.items : undefined);
        if (msg.lost && msg.lost.length > 0) {
          this.notify("rejected", `Inventaire plein, perdu : ${msg.lost.map((i) => i.name).join(", ")}`, now, msg.lost);
        }
        break;
      }
      case "rift":
        this.onRift(msg, now);
        break;
      case "rift_reward": {
        const parts = [`+${msg.xp} XP`, ...msg.items.map((i) => `${i.name} ×${i.quantity}`)];
        this.notify("loot", `Faille refermée : ${parts.join(", ")}`, now, msg.items.length > 0 ? msg.items : undefined);
        this.notifyLost(msg.lost, now);
        break;
      }
      case "boss_bonus": {
        const name = this.monsterName(msg.monsterType);
        const what = msg.kind === "participation" ? "participation" : msg.kind === "first_hit" ? "premier coup du jour" : "dernier coup";
        const parts = [...(msg.xp > 0 ? [`+${msg.xp} XP`] : []), ...msg.items.map((i) => `${i.name} ×${i.quantity}`)];
        this.notify("loot", `${name}, ${what} : ${parts.join(", ")}`, now, msg.items.length > 0 ? msg.items : undefined);
        this.notifyLost(msg.lost, now);
        break;
      }
      case "party_invite":
        this.invites = this.invites.filter((i) => i.from !== msg.from);
        this.invites.push({ from: msg.from, expiresAt: now + PARTY.inviteTtlMs });
        this.pushChat({ channel: "system", from: "Groupe", text: `${msg.from} vous invite dans son groupe.` });
        break;
      case "party_declined":
        this.pushChat({ channel: "system", from: "Groupe", text: `${msg.name} n'a pas rejoint le groupe.` });
        break;
      case "party":
        this.onParty(msg.party);
        break;
      case "rejected":
        // Échoppe refusée (trop loin, fermée entre-temps) : on referme sa fenêtre.
        if (msg.action === "vend_browse") this.vendShop = null;
        this.onRejected(msg.action, msg.reason, now);
        break;
      case "chat":
        this.pushChat({ channel: msg.channel, from: msg.from, text: msg.text });
        break;
      case "event":
        this.onEvent(msg, now);
        break;
      case "pong":
        this.latency.onPong(msg.clientTime, now);
        this.wallClock.onPong(msg.clientTime, msg.serverTime, now);
        break;
      case "error":
        this.pushChat({ channel: "system", from: "Serveur", text: errorText(msg) });
        this.hooks.onError?.(msg);
        break;
    }
  }

  pushChat(line: ChatLine): void {
    this.chat.push(line);
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
  }

  notify(kind: NoticeKind, text: string, now: number, items?: ItemInstance[]): Notice {
    const n: Notice = { id: ++this.noticeSeq, kind, text, born: now, ...(items ? { items } : {}) };
    this.notices.push(n);
    if (this.notices.length > MAX_NOTICES) this.notices.splice(0, this.notices.length - MAX_NOTICES);
    return n;
  }

  /** Mon entité telle que le serveur la connaît (dernier instantané). */
  get selfEntity(): EntityState | undefined {
    return this.you ? this.latest.get(this.you) : undefined;
  }

  skill(id: string): SkillInfo | undefined {
    return this.skills.find((s) => s.id === id);
  }

  isDead(id: EntityId): boolean {
    const e = this.latest.get(id);
    return this.dead.has(id) || (e !== undefined && e.hp <= 0);
  }

  /** Monstre attribué à un joueur hors de son groupe (XP et butin pour ce joueur et son groupe). */
  isTaggedByOther(e: EntityState): boolean {
    return e.kind === "monster" && e.taggedBy !== undefined && e.taggedBy !== null && !this.isPartyMember(e.taggedBy);
  }

  /** Soi-même ou un membre de son groupe. */
  isPartyMember(id: EntityId): boolean {
    return id === this.you || (this.party?.members.some((m) => m.id === id) ?? false);
  }

  /** Vrai si l'on est chef de son groupe (ou sans groupe : on peut inviter). */
  get canInvite(): boolean {
    return !this.party || this.party.leader === this.you;
  }

  /** Retire une invitation (réponse donnée ou expirée). */
  dropInvite(from: string): void {
    this.invites = this.invites.filter((i) => i.from !== from);
  }

  private onParty(party: PartyState | null): void {
    const before = new Set(this.party?.members.map((m) => m.name) ?? []);
    const after = new Set(party?.members.map((m) => m.name) ?? []);
    const me = this.you ? (party?.members.find((m) => m.id === this.you)?.name ?? null) : null;
    if (this.party && !party) this.pushChat({ channel: "system", from: "Groupe", text: "Vous n'êtes plus dans un groupe." });
    for (const name of after) {
      if (!before.has(name) && name !== me) this.pushChat({ channel: "system", from: "Groupe", text: `${name} rejoint le groupe.` });
    }
    if (party) {
      for (const name of before) {
        if (!after.has(name)) this.pushChat({ channel: "system", from: "Groupe", text: `${name} quitte le groupe.` });
      }
      const oldLeader = this.party?.leader;
      if (oldLeader && oldLeader !== party.leader) {
        const leader = party.members.find((m) => m.id === party.leader);
        if (leader) this.pushChat({ channel: "system", from: "Groupe", text: `${leader.name} devient chef du groupe.` });
      }
      // Entrer dans un groupe fait tomber les autres invitations.
      if (!this.party) this.invites = [];
    }
    this.party = party;
  }

  /** Le joueur peut-il se déplacer (zone connue, position connue, vivant) ? */
  canMove(): boolean {
    return this.zone !== null && this.predictor.pos !== null && this.you !== null && !this.isDead(this.you);
  }

  /**
   * Entités à afficher à l'instant local `localNow` : les autres sont interpolées dans le passé.
   * Le joueur est à sa position prédite pendant et juste après un déplacement manuel ; sinon
   * (combat automatique, `move_to`, immobile), c'est le serveur qui le déplace et on l'interpole
   * comme les autres. Le passage d'un mode à l'autre est lissé.
   */
  renderEntities(localNow: number): EntityState[] {
    const serverNow = this.clock.serverNow(localNow);
    const sampled =
      serverNow === null ? new Map(this.latest) : this.buffer.sample(serverNow - INTERPOLATION_DELAY_MS);
    const me = this.selfEntity;
    if (this.you && me) {
      const pos = this.selfRenderPos(localNow, sampled.get(this.you)?.pos);
      if (pos) sampled.set(this.you, { ...me, pos });
    }
    return [...sampled.values()];
  }

  /** Mode d'affichage du joueur (exposé pour les tests). */
  get selfDisplayMode(): "predicted" | "server" {
    return this.selfMode;
  }

  /** Retire les textes flottants et notifications expirés. */
  prune(now: number): void {
    this.floaters = this.floaters.filter((f) => now - f.born < FLOATER_LIFETIME_MS);
    if (this.invites.length > 0) this.invites = this.invites.filter((i) => i.expiresAt > now);
    this.notices = this.notices.filter((n) => now - n.born < NOTICE_LIFETIME_MS[n.kind]);
    this.auto.expire(now);
  }

  /** Une intention va partir : effets locaux immédiats. */
  onSent(msg: ClientMessage, now: number, rttMs: number): void {
    if (msg.t === "move" && (msg.dir.x !== 0 || msg.dir.y !== 0)) {
      // Le déplacement manuel annule le `move_to` côté serveur.
      this.moveTarget = null;
      this.manualUntil = now + INTERPOLATION_DELAY_MS + rttMs + TICK_MS * 2;
    }
  }

  /** Perte de connexion : on garde le monde affiché mais on oublie la prédiction en cours. */
  onDisconnected(): void {
    this.predictor.reset(null);
    this.clock.reset();
    this.wallClock.reset();
    this.buffer.clear();
    this.latency.reset();
    this.auto.clearPending();
    this.moveTarget = null;
    this.lastTick = -1;
    // La déconnexion fait quitter le groupe côté serveur.
    this.party = null;
    this.invites = [];
  }

  /** Temps restant de l'heure de bonus (2.24), décompté localement depuis le dernier `self` quand elle est allumée. */
  bonusRemainingMs(now: number): number {
    const b = this.me?.bonus;
    if (!b) return 0;
    return b.active ? Math.max(0, b.remainingMs - (now - this.selfAt)) : b.remainingMs;
  }

  /** Faille (2.24) : annonce à tout le serveur, état gardé pour le bandeau et le décor. */
  private onRift(msg: Extract<ServerMessage, { t: "rift" }>, now: number): void {
    const where = ZONE_SHORT_NAMES[msg.rift.zone] ?? msg.rift.zone;
    const here = msg.rift.zone === this.zone?.id;
    if (msg.status === "open") {
      this.rift = msg.rift;
      this.pushChat({ channel: "system", from: "Annonce", text: `Une faille s'ouvre à ${where} ! Trois vagues de monstres, 10 minutes pour la refermer.` });
      this.notify("info", here ? "Une faille s'ouvre dans cette zone !" : `Une faille s'ouvre à ${where}`, now);
    } else if (msg.status === "wave") {
      this.rift = msg.rift;
      if (here) this.notify("info", `Faille : vague ${msg.rift.wave}`, now);
    } else {
      this.rift = null;
      this.pushChat({ channel: "system", from: "Annonce", text: msg.status === "closed" ? `La faille de ${where} est refermée.` : `La faille de ${where} s'est dissipée.` });
    }
  }

  private notifyLost(lost: ItemInstance[] | undefined, now: number): void {
    if (lost && lost.length > 0) this.notify("rejected", `Inventaire plein, perdu : ${lost.map((i) => i.name).join(", ")}`, now, lost);
  }

  private applySelf(self: SelfState): void {
    this.me = self;
    this.auto.onServer(self.autoCombat);
  }

  /** Boss de la zone courante (2.13) : met à jour l'état reçu et annonce l'apparition. */
  private onBossStatus(status: BossStatus): void {
    if (!this.zone) return;
    const prev = this.zone.bosses.find((b) => b.monsterType === status.monsterType);
    this.zone = { ...this.zone, bosses: [...this.zone.bosses.filter((b) => b.monsterType !== status.monsterType), status] };
    if (status.alive && prev && !prev.alive) {
      this.pushChat({ channel: "system", from: "Annonce", text: `${this.monsterName(status.monsterType)} est apparu dans la zone !` });
    }
  }

  private monsterName(id: MonsterTypeId): string {
    return this.monsterTypes.get(id)?.name ?? MONSTER_NAMES[id] ?? id;
  }

  private enterZone(zone: ZoneInfo): void {
    this.zone = { ...zone, bosses: zone.bosses ?? [] };
    this.latest.clear();
    this.buffer.clear();
    this.clock.reset();
    this.dead.clear();
    this.cues.clear();
    this.floaters = [];
    this.target = null;
    this.moveTarget = null;
    this.monsterTypes.clear();
    for (const t of zone.monsterTypes) this.monsterTypes.set(t.id, { ...t });
    this.predictor.reset(null);
    this.lastSelfRender = null;
    this.selfOffset = { x: 0, y: 0 };
    this.lastTick = -1;
  }

  private onSnapshot(msg: Extract<ServerMessage, { t: "snapshot" }>, now: number): void {
    if (msg.tick <= this.lastTick) return; // instantané en retard ou en double
    this.lastTick = msg.tick;
    this.latest = new Map(msg.entities.map((e) => [e.id, e]));
    this.buffer.push(msg.tick, msg.entities);
    this.clock.observe(msg.tick * TICK_MS, now);
    this.wallClock.onSnapshot(msg.serverTime, now);

    for (const id of this.dead) {
      const e = this.latest.get(id);
      if (e && e.hp > 0) this.dead.delete(id);
    }
    if (this.target && (!this.latest.has(this.target) || this.isDead(this.target))) this.target = null;

    const me = this.selfEntity;
    if (!me || !this.zone) return;
    if (this.predictor.pos === null) this.predictor.reset(me.pos);
    this.predictor.reconcile(this.zone, me.pos, msg.ackSeq);
    if (this.moveTarget && Math.hypot(me.pos.x - this.moveTarget.x, me.pos.y - this.moveTarget.y) < ARRIVAL_DISTANCE) {
      this.moveTarget = null;
    }
  }

  private onLoot(items: ItemInstance[], now: number, lost: ItemInstance[] = []): void {
    const names = (list: ItemInstance[]) => list.map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name)).join(", ");
    if (items.length > 0) this.notify("loot", `Butin : ${names(items)}`, now, items);
    if (lost.length > 0) this.notify("rejected", `Inventaire plein, perdu : ${names(lost)}`, now, lost);
  }

  /** Palier de chasse atteint : notification et ligne dans le chat. */
  private onHuntReward(msg: Extract<ServerMessage, { t: "hunt_reward" }>, now: number): void {
    const parts = msg.items.map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name));
    if (msg.currency) parts.push(`+${msg.currency} ◉`);
    if (msg.huntCurrency) parts.push(`+${msg.huntCurrency} ✦`);
    const monster = this.monsterTypes.get(msg.monsterType)?.name ?? msg.monsterType;
    const text = `Palier de chasse (${monster}, ${msg.kills} victoires) : ${parts.join(", ") || "rien"}`;
    this.notify("loot", text, now, msg.items.length > 0 ? msg.items : undefined);
    this.pushChat({ channel: "system", from: "Jeu", text });
    if (msg.lost && msg.lost.length > 0) {
      this.notify("rejected", `Inventaire plein, perdu : ${msg.lost.map((i) => i.name).join(", ")}`, now, msg.lost);
    }
  }

  /** Résultats de la forge, du raffinage, des affixes, du recyclage, et annonces du serveur (contrat 2.9). */
  private onItemization(
    msg: Extract<ServerMessage, { t: "craft_result" | "refine_result" | "affix_result" | "salvage_result" | "announce" }>,
    now: number,
  ): void {
    switch (msg.t) {
      case "craft_result": {
        const name = this.recipes.find((r) => r.id === msg.recipe)?.item.name ?? msg.recipe;
        if (msg.success && msg.item) {
          this.notify("loot", `Forgé (${msg.chance} %) : ${displayName(msg.item)}`, now, [msg.item]);
          this.newItems.add(msg.item.uid);
        } else this.notify("rejected", `Échec de la forge (${msg.chance} %) : ${name}, composants perdus`, now);
        return;
      }
      case "refine_result":
        if (msg.success) this.notify("loot", `Raffinage réussi : +${msg.refine} ${msg.name}`, now);
        else this.notify("rejected", `Raffinage raté : ${msg.name} est détruit`, now);
        return;
      case "affix_result":
        this.notify("loot", `Affixes : ${msg.item.equip?.affixes.map((a) => formatStat(a.stat, a.value)).join(", ") ?? ""}`, now, [msg.item]);
        return;
      case "salvage_result":
        this.notify("info", `Recyclage : +${msg.currency} ◉`, now);
        return;
      case "announce": {
        const text =
          msg.kind === "refine_success"
            ? `${msg.player} a raffiné ${msg.item} à +${msg.refine} !`
            : `${msg.player} a brisé ${msg.item} en tentant le +${msg.refine}.`;
        this.pushChat({ channel: "system", from: "Annonce", text });
        return;
      }
    }
  }

  private onQuestReward(msg: Extract<ServerMessage, { t: "quest_reward" }>, now: number): void {
    const q = this.me?.quests?.find((x) => x.id === msg.quest);
    const monster = q ? (this.monsterTypes.get(q.monsterType)?.name ?? MONSTER_NAMES[q.monsterType] ?? q.monsterType) : null;
    const parts = [`+${msg.currency} ◉`, `+${msg.xp} XP`, ...msg.items.map((i) => `${i.name} ×${i.quantity}`)];
    const text = `Quête rendue${monster ? ` (${monster})` : ""} : ${parts.join(", ")}`;
    this.notify("loot", text, now, msg.items.length > 0 ? msg.items : undefined);
    this.pushChat({ channel: "system", from: "Jeu", text });
  }

  /** PNJ du rôle donné à portée d'interaction (`NPC.range`), d'après le dernier instantané. */
  /** Distance entre soi et une entité visible (Infinity si l'une manque). */
  distanceTo(id: EntityId): number {
    const me = this.selfEntity;
    const e = this.latest.get(id);
    return me && e ? Math.hypot(e.pos.x - me.pos.x, e.pos.y - me.pos.y) : Infinity;
  }

  npcInReach(role: NpcRole): boolean {
    const me = this.selfEntity;
    if (!me) return false;
    for (const e of this.latest.values()) {
      if (e.kind === "npc" && e.npcRole === role && Math.hypot(e.pos.x - me.pos.x, e.pos.y - me.pos.y) <= NPC.range) return true;
    }
    return false;
  }

  /** Monstre qui rentre à son point d'apparition : inattaquable. */
  isEvading(id: EntityId): boolean {
    return this.latest.get(id)?.evading === true;
  }

  /** Monstre que l'auto-combat attaque ou rejoint (`SelfState.autoCombat.target`). */
  get autoTarget(): EntityId | null {
    return this.me?.autoCombat.target ?? null;
  }

  private onRejected(action: ClientMessage["t"], reason: RejectReason, now: number): void {
    if (action === "auto_toggle" || action === "auto_config") this.auto.onRejected(action);
    if (action === "move_to") this.moveTarget = null;
    // Un focus refusé (monstre mort entre-temps, qui rentre chez lui…) n'intéresse pas le joueur.
    if (action === "focus") return;
    this.notify("rejected", REJECT_TEXT[reason] ?? "Action refusée", now);
  }

  private onEvent(msg: Extract<ServerMessage, { t: "event" }>, now: number): void {
    switch (msg.kind) {
      case "damage": {
        // Dégâts d'un état (poison…) : pas d'animation de coup.
        if (!msg.ailment && msg.amount > 0) this.cues.hit(msg.target, now);
        const kind: FloaterKind = msg.crit ? "crit" : msg.target === this.you ? "damage_taken" : "damage";
        this.addFloaterAt(msg.target, kind, msg.crit ? `-${msg.amount} !` : `-${msg.amount}`, now);
        break;
      }
      case "miss":
        // Raté (HIT contre FLEE) ou esquive parfaite (CHA), au-dessus de la cible.
        this.addFloaterAt(msg.target, "miss", msg.perfect ? "Esquive !" : "Raté", now);
        break;
      case "cast": {
        // Début d'incantation : nom de la compétence au-dessus du lanceur.
        const skill = this.skill(msg.skill);
        if (skill) this.addFloaterAt(msg.source, "skill", `${skill.name}…`, now);
        break;
      }
      case "heal":
        this.addFloaterAt(msg.target, "heal", `+${msg.amount}`, now);
        // Potion : son nom au-dessus de celui qui l'a bue.
        if (msg.item) {
          const name = this.inventory.find((i) => i.def === msg.item)?.name ?? this.shop.find((o) => o.item === msg.item)?.name;
          if (name) this.addFloaterAt(msg.source, "skill", name, now);
        }
        break;
      case "skill": {
        this.cues.attack(msg.source, now);
        // Nom de la compétence au-dessus de celui qui l'utilise (pas pour l'attaque de base, trop fréquente).
        const skill = this.skill(msg.skill);
        if (skill && !skill.basic) this.addFloaterAt(msg.source, "skill", skill.name, now);
        // Compétence de monstre (contrat 2.8) : toujours affichée, elle annonce une frappe spéciale.
        const mobSkill = MONSTER_SKILL_NAMES[msg.skill];
        if (mobSkill) this.addFloaterAt(msg.source, "skill", mobSkill, now);
        break;
      }
      case "death":
        this.dead.add(msg.target);
        if (this.target === msg.target) this.target = null;
        this.addFloaterAt(msg.target, "death", "K.O.", now);
        if (msg.target === this.you) this.pushChat({ channel: "system", from: "Jeu", text: "Vous êtes K.O." });
        break;
      case "respawn":
        this.dead.delete(msg.target);
        this.addFloaterAt(msg.target, "respawn", "réapparition", now);
        if (msg.target === this.you) {
          // Le serveur nous replace : on repartira de sa position au prochain instantané.
          this.predictor.reset(null);
          this.moveTarget = null;
          this.lastSelfRender = null;
        }
        break;
      case "level_up": {
        this.addFloaterAt(msg.target, "level_up", `Niveau ${msg.level} !`, now);
        if (msg.target === this.you) {
          this.notify("level_up", `Niveau ${msg.level} atteint !`, now);
          this.pushChat({ channel: "system", from: "Jeu", text: `Vous passez au niveau ${msg.level}.` });
        }
        break;
      }
      case "job_level_up": {
        // Contrat 2.11 : un point de compétence par niveau de métier.
        this.addFloaterAt(msg.target, "level_up", `Métier ${msg.level} !`, now);
        if (msg.target === this.you) {
          this.notify("level_up", `Niveau de métier ${msg.level} : +1 point de compétence (P)`, now);
          this.pushChat({ channel: "system", from: "Jeu", text: `Niveau de métier ${msg.level} : un point de compétence à placer (P).` });
        }
        break;
      }
      case "blocked":
        this.addFloaterAt(msg.target, "miss", "Bloqué", now);
        break;
      case "cast_cancel":
        // Incantation d'un monstre interrompue (2.25, Spell Breaker).
        this.addFloaterAt(msg.source, "miss", "Interrompu !", now);
        break;
      case "ailment":
        // Effet d'état (contrat 2.12) : son nom au-dessus de l'entité quand il commence.
        if (msg.on) this.addFloaterAt(msg.target, "miss", `${AILMENT_TEXT[msg.ailment]} !`, now);
        else if (msg.target === this.you) this.addFloaterAt(msg.target, "heal", `${AILMENT_TEXT[msg.ailment]} : fini`, now);
        break;
    }
  }

  private addFloaterAt(id: EntityId, kind: FloaterKind, text: string, now: number): void {
    const e = this.latest.get(id);
    if (!e) return;
    const pos = id === this.you && this.lastSelfRender ? this.lastSelfRender.pos : e.pos;
    this.floaters.push({ id: ++this.floaterSeq, kind, text, pos: { ...pos }, born: now });
  }

  private selfRenderPos(localNow: number, interpolated: Vec2 | undefined): Vec2 | null {
    const predicted = this.predictor.renderPos;
    const manual = this.predictor.pending.length > 0 || localNow < this.manualUntil;
    const mode: "predicted" | "server" = manual || !interpolated ? "predicted" : "server";
    const goal = mode === "predicted" ? predicted : interpolated!;
    if (!goal) return null;

    const last = this.lastSelfRender;
    if (last) {
      const dt = Math.max(0, localNow - last.at) / 1000;
      const k = Math.exp(-SELF_SMOOTHING_RATE * dt);
      this.selfOffset = { x: this.selfOffset.x * k, y: this.selfOffset.y * k };
      if (mode !== this.selfMode) {
        // On repart de la position affichée pour éviter un saut visible.
        const ox = last.pos.x - goal.x;
        const oy = last.pos.y - goal.y;
        this.selfOffset = Math.hypot(ox, oy) < 3 ? { x: ox, y: oy } : { x: 0, y: 0 };
      }
    }
    this.selfMode = mode;
    const pos = { x: goal.x + this.selfOffset.x, y: goal.y + this.selfOffset.y };
    this.lastSelfRender = { pos, at: localNow };
    return pos;
  }
}

export function errorText(e: ServerError): string {
  const wait = e.retryAfterMs ? ` (réessayer dans ${Math.ceil(e.retryAfterMs / 1000)} s)` : "";
  switch (e.code) {
    case "protocol_mismatch":
      return `Version incompatible : ${e.message}`;
    case "rate_limited":
      return `Trop de messages envoyés${wait}.`;
    case "server_full":
      return `Serveur plein${wait}.`;
    case "bad_message":
      return `Message refusé par le serveur : ${e.message}`;
    case "unauthorized":
      return "Session expirée : reconnecte-toi.";
  }
}
