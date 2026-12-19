/**
 * Point d'entrée du client : écran de connexion, puis boucle de jeu.
 */
import { CLOSE_CODES, NPC, PROTOCOL_VERSION, VENDING, type BaseClass, type EntityId } from "../../shared/protocol";
import { isBlockedTile } from "../../shared/simulation";
import { resolveServerUrl } from "./config";
import { KeyboardInput } from "./game/input";
import { potionSlot } from "./game/potions";
import { questsToClaim, questTracker, withQuestRest } from "./game/quests";
import { activeSkills, skillBar, SUPPORT_KEY, supportSlot } from "./game/skills";
import { GameSession } from "./game/session";
import { AccountApi, apiBaseFor } from "./net/accounts";
import { Connection } from "./net/connection";
import { Renderer } from "./render/renderer";
import { forgetSession, loadSession, saveSession } from "./storage";
import { AutoConfigWindow } from "./ui/auto-config";
import { CharacterWindow } from "./ui/character";
import { SkillTreeWindow } from "./ui/skill-tree";
import { ChatWindow } from "./ui/chat";
import { CombatBar } from "./ui/combat-bar";
import { Hud } from "./ui/hud";
import { InventoryWindow } from "./ui/inventory";
import { showAccount } from "./ui/account";
import { showLogin } from "./ui/login";
import { HuntWindow } from "./ui/hunts";
import { MenuBar } from "./ui/menu-bar";
import { QuestWindow } from "./ui/quests";
import { QuestTrackerPanel } from "./ui/quest-tracker";
import { ShopWindow } from "./ui/shop";
import { ForgeWindow } from "./ui/forge";
import { CartWindow } from "./ui/cart";
import { HomunWindow } from "./ui/homunculus";
import { VendingWindow, VendShopWindow } from "./ui/vending";
import { StorageWindow } from "./ui/storage";
import { ZoneMaps } from "./ui/map";
import { NoticeArea } from "./ui/notices";
import { BossFrame, bossLines, riftLines } from "./ui/boss-frame";
import { PartyPanel } from "./ui/party";
import { PlayerFrame } from "./ui/player-frame";
import "./style.css";

const serverUrl = resolveServerUrl(window.location.search, import.meta.env.VITE_SERVER_URL);
const app = document.getElementById("app")!;

async function start(): Promise<void> {
  // Comptes obligatoires (contrat 2.14). L'ancien écran invité ne sert qu'aux serveurs de test
  // (ALLOW_GUESTS) et au serveur factice (mode mock), qui n'a pas d'API de comptes.
  const accounts = new AccountApi(apiBaseFor(serverUrl), localStorage);
  const accountConfig = await accounts.config();
  const guestMode = accountConfig ? accountConfig.guests : import.meta.env.MODE === "mock";

  let login: { name: string; job?: BaseClass };
  let token: string | undefined;
  if (guestMode) {
    const saved = loadSession(localStorage, serverUrl);
    const guest = await showLogin(app, { serverUrl, savedName: saved?.name, hasToken: !!saved?.token });
    if (guest.fresh) forgetSession(localStorage, serverUrl);
    token = guest.fresh ? undefined : saved?.token;
    saveSession(localStorage, serverUrl, { name: guest.name, token });
    login = guest;
  } else {
    const account = await showAccount(app, { api: accounts, config: accountConfig, serverUrl });
    login = { name: account.name };
    token = account.token;
  }

  const view = document.createElement("div");
  view.className = "game";
  app.appendChild(view);
  const renderer = new Renderer(view);
  const ui = document.createElement("div");
  ui.className = "ui";
  app.appendChild(ui);
  const hud = new Hud(ui);
  const keyboard = new KeyboardInput();
  keyboard.attach(window);

  let renderedZone: string | null = null;
  let session!: GameSession;

  const connection = new Connection({
    url: serverUrl,
    hello: () =>
      token
        ? { t: "hello", protocol: PROTOCOL_VERSION, name: login.name, token }
        : { t: "hello", protocol: PROTOCOL_VERSION, name: login.name, ...(login.job ? { job: login.job } : {}) },
    onMessage: (msg) => session.onMessage(msg, performance.now()),
    onBadFrame: (raw) => console.warn("Trame serveur illisible ignorée :", raw.slice(0, 200)),
    onStatus: (status, detail) => {
      hud.setStatus(status, detail);
      if (status === "open") hud.hideBanner();
      if (status === "reconnecting") {
        session?.onDisconnected();
        hud.setLatency(null);
        hud.showBanner(`Connexion perdue, reconnexion en cours… (${detail ?? ""})`, "warn");
      }
    },
    onClose: (code) => {
      if (code === CLOSE_CODES.protocolMismatch) {
        session?.onDisconnected();
        hud.showBanner("Ce client n'est plus à jour pour ce serveur.", "error", undefined, {
          label: "Recharger",
          run: () => window.location.reload(),
        });
      } else if (code === CLOSE_CODES.connectedElsewhere) {
        session?.onDisconnected();
        hud.showBanner("Votre personnage s'est connecté ailleurs.", "error", undefined, {
          label: "Reprendre ici",
          run: () => {
            hud.hideBanner();
            connection.connect();
          },
        });
      } else if (code === CLOSE_CODES.unauthorized) {
        // Jeton de jeu refusé (session expirée ou fermée ailleurs) : retour à la connexion au compte.
        session?.onDisconnected();
        hud.showBanner("Ta session a expiré : reconnecte-toi.", "error", undefined, {
          label: "Se reconnecter",
          run: () => window.location.reload(),
        });
      } else if (code === CLOSE_CODES.rateExceeded) {
        hud.showBanner("Déconnecté : trop de messages envoyés. Reconnexion…", "warn");
      }
    },
  });

  session = new GameSession(connection, {
    onToken: (t) => {
      token = t;
      // Mode invité seulement : en compte, le jeton de jeu est redemandé à chaque visite.
      if (guestMode) saveSession(localStorage, serverUrl, { name: login.name, token: t });
    },
    onError: (e) => {
      switch (e.code) {
        case "protocol_mismatch":
          // La fermeture 4001 suit ; on arrête d'emblée pour ne pas réessayer.
          connection.stop("version incompatible");
          hud.showBanner(`Version du client incompatible avec le serveur : ${e.message}`, "error", undefined, {
            label: "Recharger",
            run: () => window.location.reload(),
          });
          break;
        case "server_full":
          if (e.retryAfterMs) connection.deferNextAttempt(e.retryAfterMs);
          hud.showBanner(
            `Serveur plein, nouvel essai ${e.retryAfterMs ? `dans ${Math.ceil(e.retryAfterMs / 1000)} s` : "automatique"}…`,
            "warn",
          );
          break;
        case "rate_limited":
          hud.showBanner(
            `Trop de messages : ralentissez${e.retryAfterMs ? ` (${Math.ceil(e.retryAfterMs / 1000)} s)` : ""}.`,
            "warn",
            Math.max(2000, e.retryAfterMs ?? 0),
          );
          break;
        case "bad_message":
          console.warn("Le serveur a refusé un message :", e.message);
          break;
      }
    },
  });
  const state = session.state;

  // --- Interface ---------------------------------------------------------------------
  const playerName = () => state.selfEntity?.name ?? login.name;
  const charWin = new CharacterWindow(ui, {
    raise: (attribute, amount) => session.raiseAttribute(attribute, amount),
    setBuild: (build) => session.setBuild(build),
    resetAttributes: () => session.resetAttributes(),
    evolve: (job) => session.evolve(job),
    applyReferenceBuild: (id) => session.applyReferenceBuild(id),
  });
  const skillWin = new SkillTreeWindow(ui, {
    learn: (skill) => session.learnSkill(skill),
    reset: (tree) => session.resetSkills(tree),
  });
  const frame = new PlayerFrame(
    ui,
    () => charWin.open(),
    (enabled) => session.toggleBonus(enabled),
  );
  const partyPanel = new PartyPanel(
    ui,
    {
      answer: (from, accept) => session.partyAnswer(from, accept),
      leave: () => session.partyLeave(),
      kick: (name) => session.partyKick(name),
    },
    () => ui.querySelector<HTMLElement>(".player-frame"),
  );
  const maps = new ZoneMaps(ui, (pos) => session.moveTo(pos));
  const notices = new NoticeArea(ui);
  const bossFrame = new BossFrame(ui);
  const autoWin = new AutoConfigWindow(ui, (config) => session.setAutoConfig(config));
  const invWin = new InventoryWindow(ui, {
    equip: (uid, offhand) => session.equip(uid, offhand),
    unequip: (slot) => session.unequip(slot),
    useItem: (uid) => session.useItem(uid),
    throwItem: (uid) => session.throwItem(uid),
    refine: (uid) => session.refine(uid),
    forgeAffix: (uid) => session.forgeAffix(uid),
    insertSoul: (soul, item) => session.insertSoul(soul, item),
    salvage: (uid, quantity) => session.salvage(uid, quantity),
  });
  const forgeWin = new ForgeWindow(ui, {
    craft: (recipe, stars, element) => session.craft(recipe, stars, element),
    ranking: () => session.requestForgeRanking(),
  });
  const homunWin = new HomunWindow(ui, {
    create: (species) => session.homunCreate(species),
    learn: (skill) => session.homunLearn(skill),
    evolve: () => session.homunEvolve(),
  });
  const cartWin = new CartWindow(ui, {
    put: (uid, quantity) => session.cartPut(uid, quantity),
    take: (uid, quantity) => session.cartTake(uid, quantity),
  });
  const huntWin = new HuntWindow(ui);
  const shopWin = new ShopWindow(ui, { buy: (item, quantity) => session.buy(item, quantity) });
  const storageWin = new StorageWindow(ui, {
    deposit: (uid, quantity) => session.storageDeposit(uid, quantity),
    withdraw: (uid, quantity) => session.storageWithdraw(uid, quantity),
  });
  const questWin = new QuestWindow(ui, {
    claim: (id) => session.claimQuest(id),
    take: () => session.takeQuests(),
    resume: () => session.setQuestAuto(true),
  });
  const questTrackerPanel = new QuestTrackerPanel(ui, () => session.setQuestAuto(true));
  invWin.win.onClose = () => state.newItems.clear();
  // Échoppe de joueur (2.17) : la sienne (menu), celle des autres (clic sur l'enseigne).
  const vendWin = new VendingWindow(ui, {
    open: (title, entries) => session.vendOpen(title, entries),
    close: () => session.vendClose(),
  });
  const vendShopWin = new VendShopWindow(ui, {
    buy: (vendor, item, quantity, price) => session.vendBuy(vendor, item, quantity, price),
  });
  vendShopWin.win.onClose = () => (state.vendShop = null);
  /** Ouvre l'échoppe d'un autre joueur : à portée, tout de suite ; sinon on s'en approche d'abord. */
  function visitShop(vendor: EntityId): void {
    const e = state.latest.get(vendor);
    if (!e?.vending || vendor === state.you) return;
    state.npcGoal = null;
    if (state.distanceTo(vendor) <= VENDING.range) {
      state.vendGoal = null;
      // Fenêtre ouverte tout de suite, remplie par la réponse `vend_shop`.
      state.vendShop = { vendor, title: e.vending, entries: [] };
      session.vendBrowse(vendor);
      vendShopWin.open();
    } else {
      // Le vendeur peut être assis contre un obstacle : on vise une case libre à côté de lui.
      const zone = state.zone;
      const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
      const spot = offsets.map(([dx, dy]) => ({ x: e.pos.x + dx!, y: e.pos.y + dy! })).find((p) => zone && !isBlockedTile(zone, Math.floor(p.x), Math.floor(p.y)));
      if (spot && session.moveTo(spot)) state.vendGoal = vendor;
    }
  }
  const menu = new MenuBar(ui, [
    { label: "Personnage", key: "C", win: charWin.win, open: () => charWin.open() },
    { label: "Compétences", key: "P", win: skillWin.win, open: () => skillWin.open() },
    { label: "Inventaire", key: "I", win: invWin.win, open: () => invWin.open() },
    { label: "Chariot", key: "U", win: cartWin.win, open: () => cartWin.open() },
    { label: "Homoncule", key: "O", win: homunWin.win, open: () => homunWin.open() },
    { label: "Échoppe", key: "N", win: vendWin.win, open: () => vendWin.open() },
    { label: "Boutique", key: "B", win: shopWin.win, open: () => shopWin.open() },
    { label: "Forge", key: "F", win: forgeWin.win, open: () => forgeWin.open() },
    { label: "Chasse", key: "J", win: huntWin.win, open: () => huntWin.open() },
    { label: "Quêtes", key: "K", win: questWin.win, open: () => questWin.open() },
  ]);

  /** Ouvre la fenêtre d'un PNJ (coffre ou quêtes). */
  function openNpc(role: string | undefined): void {
    if (role === "storage") storageWin.open();
    else if (role === "quests") questWin.open();
  }
  const combat = new CombatBar(ui, {
    useSlot: (key) => useSlot(key),
    useSupport: () => session.useSupport(),
    toggleAuto: () => session.toggleAuto(),
    openAutoConfig: () => (autoWin.win.visible ? autoWin.win.hide() : autoWin.open()),
    openPotionConfig: () => autoWin.open("potions"),
    toggleTarget: (type) => session.toggleAutoTarget(type),
    targetAll: () => session.targetAllMonsters(),
    drinkPotion: () => session.drinkPotion(),
  });
  const chat = new ChatWindow(
    ui,
    (channel, text) => session.chat(channel, text),
    () => session.chatWaitMs(),
  );
  state.pushChat({ channel: "system", from: "Jeu", text: `Bienvenue, ${login.name}.` });
  const koOverlay = document.createElement("div");
  koOverlay.className = "ko-overlay";
  koOverlay.textContent = "K.O. · réapparition imminente…";
  koOverlay.hidden = true;
  ui.appendChild(koOverlay);

  function useSlot(key: number): void {
    const id = session.slotSkill(key);
    if (!id) return;
    const result = session.useSkill(id);
    if (result !== "sent") combat.flash(key, performance.now());
  }

  // --- Clavier ---------------------------------------------------------------------------
  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (e.repeat && !e.code.startsWith("Digit")) return;
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      e.preventDefault();
      if (Number(digit[1]) === SUPPORT_KEY) session.useSupport();
      else useSlot(Number(digit[1]));
      return;
    }
    switch (e.key.toLowerCase()) {
      case "enter":
        e.preventDefault();
        chat.focus();
        break;
      case "x":
        session.toggleAuto();
        break;
      case "m":
        maps.toggle();
        break;
      case "c":
        if (charWin.win.visible) charWin.win.hide();
        else charWin.open();
        break;
      case "p":
        if (skillWin.win.visible) skillWin.win.hide();
        else skillWin.open();
        break;
      case "i":
        if (invWin.win.visible) invWin.win.hide();
        else invWin.open();
        break;
      case "b":
        if (shopWin.win.visible) shopWin.win.hide();
        else shopWin.open();
        break;
      case "f":
        if (forgeWin.win.visible) forgeWin.win.hide();
        else forgeWin.open();
        break;
      case "u":
        if (cartWin.win.visible) cartWin.win.hide();
        else cartWin.open();
        break;
      case "o":
        if (homunWin.win.visible) homunWin.win.hide();
        else homunWin.open();
        break;
      case "n":
        if (vendWin.win.visible) vendWin.win.hide();
        else vendWin.open();
        break;
      case "j":
        if (huntWin.win.visible) huntWin.win.hide();
        else huntWin.open();
        break;
      case "k":
        if (questWin.win.visible) questWin.win.hide();
        else questWin.open();
        break;
      case "h":
        session.drinkPotion();
        break;
      case "v":
      case "insert":
        // S'asseoir / se relever (Inser dans Ragnarok).
        session.toggleSit();
        break;
      case "escape":
        if (maps.expanded) maps.hide();
        else if (autoWin.win.visible) autoWin.win.hide();
        else if (storageWin.win.visible) storageWin.win.hide();
        else if (cartWin.win.visible) cartWin.win.hide();
        else if (homunWin.win.visible) homunWin.win.hide();
        else if (vendShopWin.win.visible) vendShopWin.win.hide();
        else if (vendWin.win.visible) vendWin.win.hide();
        else if (questWin.win.visible) questWin.win.hide();
        else if (shopWin.win.visible) shopWin.win.hide();
        else if (huntWin.win.visible) huntWin.win.hide();
        else if (invWin.win.visible) invWin.win.hide();
        else if (charWin.win.visible) charWin.win.hide();
        else if (skillWin.win.visible) skillWin.win.hide();
        else session.select(null);
        break;
    }
  });

  // --- Souris ---------------------------------------------------------------------------------
  // Clic gauche sur une entité : la sélectionner (monstre = cible des compétences et focus de l'auto).
  // Survol d'un monstre : focus temporaire de l'auto-combat.
  const canvas = renderer.renderer.domElement;
  const notSelf = (id: string | null) => (id && id !== state.you ? id : null);
  canvas.addEventListener("click", (e) => {
    const id = notSelf(renderer.pick(e.clientX, e.clientY));
    const picked = id ? state.latest.get(id) : undefined;
    // Porte : on y va (y entrer fait changer de zone).
    if (picked?.kind === "gate") {
      state.npcGoal = null;
      session.moveTo(picked.pos);
      return;
    }
    // Vendeur (2.17) : on ouvre son échoppe.
    if (picked?.kind === "player" && picked.vending) {
      visitShop(picked.id);
      return;
    }
    // PNJ : on s'en approche, sa fenêtre s'ouvre à portée (voir la boucle d'affichage).
    if (picked?.kind === "npc") {
      if (picked.npcRole && state.npcInReach(picked.npcRole)) {
        state.npcGoal = null;
        openNpc(picked.npcRole);
      } else {
        state.npcGoal = picked.id;
        session.moveTo(picked.pos);
      }
      return;
    }
    session.select(id);
  });
  // Clic sur une enseigne d'échoppe (étiquette au-dessus du vendeur).
  document.addEventListener("click", (e) => {
    const sign = (e.target as HTMLElement | null)?.closest?.(".label-sign") as HTMLElement | null;
    if (sign?.dataset.vendor) visitShop(sign.dataset.vendor);
  });
  // Clic droit sur un autre joueur : l'inviter dans son groupe.
  canvas.addEventListener("contextmenu", (e) => {
    const id = notSelf(renderer.pick(e.clientX, e.clientY, (kind) => kind === "player"));
    const picked = id ? state.latest.get(id) : undefined;
    if (!picked || picked.kind !== "player") return;
    e.preventDefault();
    session.partyInvite(picked.name);
  });
  canvas.addEventListener("mousemove", (e) => {
    const id = renderer.pick(e.clientX, e.clientY, (kind) => kind === "monster");
    session.hover(id);
    canvas.style.cursor = id && !state.isDead(id) ? (state.isEvading(id) ? "not-allowed" : "crosshair") : "default";
  });
  canvas.addEventListener("mouseleave", () => session.hover(null));
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    { passive: false },
  );
  window.addEventListener("resize", () => renderer.resize());

  connection.connect();

  // --- Boucle d'affichage -------------------------------------------------------------------------
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(250, now - last);
    last = now;
    session.update(dt, keyboard.worldDir(), now);
    if (state.zone && state.zone.id !== renderedZone) {
      renderer.setZone(state.zone);
      renderedZone = state.zone.id;
    }
    const entities = state.renderEntities(now);
    const byId = new Map(entities.map((e) => [e.id, e]));
    const taggedByOther = (e: (typeof entities)[number]) =>
      state.isTaggedByOther(e) ? (state.latest.get(e.taggedBy!)?.name ?? "un autre joueur") : null;
    renderer.render({
      entities,
      you: state.you,
      target: state.target,
      autoTarget: state.auto.enabled ? state.autoTarget : null,
      hovered: session.focus.hovered,
      moveTarget: state.moveTarget,
      isDead: (id) => state.isDead(id),
      taggedByOther,
      isPartyMember: (id) => state.isPartyMember(id),
      floaters: state.floaters,
      now,
      isBoss: (e) => e.kind === "monster" && !!e.monsterType && state.monsterTypes.get(e.monsterType)?.mvp === true,
      cues: (id) => state.cues.get(id),
      tombs: (state.zone?.bosses ?? []).flatMap((b) => (b.tomb && !b.alive ? [b.tomb.pos] : [])),
      rift: state.rift && state.rift.zone === state.zone?.id ? state.rift.pos : null,
    });

    koOverlay.hidden = !(state.you && state.selfEntity && state.isDead(state.you));
    const me = state.me;
    const serverNow = state.wallClock.serverNow(now);
    frame.update(me, state.selfEntity, playerName(), state.buffSkills(), serverNow, (def) => state.shop.find((o) => o.item === def)?.name ?? state.inventory.find((i) => i.def === def)?.name ?? "Potion");
    frame.updateBonus(me, state.bonusRemainingMs(now));
    partyPanel.update({ party: state.party, you: state.you, zone: state.zone?.id ?? null, invites: state.invites, now });
    if (me) {
      const slots = skillBar(state.skills, me, serverNow);
      combat.update({
        slots,
        support: supportSlot(state.skills, me, serverNow),
        autoEnabled: state.auto.enabled,
        autoPending: state.auto.hasPending,
        config: state.auto.config,
        monsterTypes: state.monsterTypes,
        potion: potionSlot(state.inventory, state.shop, me.level, me.itemCooldownUntil, serverNow, me.hots ?? []),
        now,
      });
      autoWin.update(state.auto.config, activeSkills(state.skills, me), state.monsterTypes);
    }
    maps.update(
      {
        zone: state.zone,
        entities: [...byId.values()],
        you: state.you,
        moveTarget: state.moveTarget,
        isTaggedByOther: (e) => state.isTaggedByOther(e),
        isDead: (id) => state.isDead(id),
      },
      now,
    );
    charWin.update(me, playerName(), state.referenceBuilds);
    skillWin.update(me, state.skills);
    invWin.update(state.inventory, me, state.newItems, state.inventorySize);
    shopWin.update(state.shop, me, state.inventory);
    forgeWin.update(state.recipes, me, state.inventory, state.forgeRanking, state.skills);
    cartWin.update(state.inventory, state.cart, state.inventorySize, me?.cartSize ?? 0, me?.inCombat ?? false);
    homunWin.update(me, state.homunSkills, state.inventory);
    vendWin.update(me, state.inventory, playerName());
    vendShopWin.update(state.vendShop, (state.vendShop && state.latest.get(state.vendShop.vendor)?.name) ?? "", me?.currency ?? 0);
    // Échoppe visée : elle s'ouvre à portée ; but abandonné si le déplacement s'arrête avant.
    if (state.vendGoal) {
      if (state.distanceTo(state.vendGoal) <= VENDING.range) {
        const vendor = state.vendGoal;
        state.vendGoal = null;
        visitShop(vendor);
      } else if (!state.moveTarget || !state.latest.get(state.vendGoal)?.vending) state.vendGoal = null;
    }
    // PNJ visé : fenêtre ouverte dès qu'on est à portée ; but abandonné si le déplacement s'arrête avant.
    if (state.npcGoal) {
      const npc = state.latest.get(state.npcGoal);
      const meEntity = state.selfEntity;
      if (!npc || !meEntity) state.npcGoal = null;
      else if (Math.hypot(npc.pos.x - meEntity.pos.x, npc.pos.y - meEntity.pos.y) <= NPC.range) {
        state.npcGoal = null;
        openNpc(npc.npcRole);
      } else if (!state.moveTarget) state.npcGoal = null;
    }
    storageWin.update(state.inventory, state.storage, state.inventorySize, state.storageSize, state.npcInReach("storage"));
    questWin.update(me, state.monsterTypes, state.npcInReach("quests"), serverNow);
    menu.update({ Quêtes: questsToClaim(me?.quests) });
    questTrackerPanel.update(withQuestRest(questTracker(me, state.monsterTypes), state.selfEntity));
    huntWin.update(state.monsterTypes, me?.hunts);
    notices.update(state.notices);
    bossFrame.update([...bossLines(state.zone?.bosses ?? [], entities, state.monsterTypes, serverNow), ...riftLines(state.rift, state.zone?.id, serverNow)]);
    hud.setLatency(state.latency.smoothedRtt);
    chat.update(state.chat);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

start().catch((err) => {
  console.error(err);
  app.textContent = `Erreur au démarrage du client : ${String(err)}`;
});
