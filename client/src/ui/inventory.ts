/**
 * Inventaire et équipement (touche I) : dix emplacements façon Ragnarok, rareté en couleur. Clic sur un objet :
 * équiper (ou boire) ; boutons de ligne : raffiner, forger les affixes (une fois par objet), enchâsser une âme, recycler.
 * Les actions risquées (raffinage au-delà du palier sûr, recyclage d'un équipement) demandent un second clic.
 */
import type { EquipSlot, ItemInstance, SelfState } from "../../../shared/protocol";
import {
  canOffhand,
  jobCanWear,
  canForgeAffixes,
  countOwned,
  displacedBy,
  displayName,
  equipmentSlots,
  fittingSouls,
  formatStats,
  isEquippable,
  itemLines,
  nextRefine,
  sortInventory,
  statDelta,
} from "../game/inventory";
import { ITEM_KIND_LABELS, JOB_LABELS, LOCATION_LABELS, RARITY_COLORS, SLOT_LABELS } from "../game/labels";
import { learnedLevel } from "../game/skills";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface InventoryActions {
  /** `offhand` : en main gauche (2.23, `DUAL_WIELD`). */
  equip(uid: string, offhand?: boolean): void;
  unequip(slot: EquipSlot): void;
  useItem(uid: string): void;
  /** Lance une potion de renfort sur le joueur sélectionné (2.19). */
  throwItem(uid: string): void;
  refine(uid: string): void;
  forgeAffix(uid: string): void;
  insertSoul(soul: string, item: string): void;
  salvage(uid: string, quantity: number): void;
}

/** Durée pendant laquelle une action risquée attend sa confirmation, en ms. */
const CONFIRM_MS = 4000;

function kindLabel(item: ItemInstance): string {
  if (item.equip) return item.equip.locations.map((l) => LOCATION_LABELS[l]).join(" + ");
  return ITEM_KIND_LABELS[item.kind];
}

export class InventoryWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();
  /** Action risquée en attente de confirmation : clé `action:uid` et échéance. */
  private armed: { key: string; until: number } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly actions: InventoryActions,
  ) {
    this.win = new FloatingWindow(parent, "Inventaire", "win-inventory");
  }

  open(): void {
    this.memo.reset();
    this.win.show();
  }

  /** Premier clic : arme l'action (le bouton change de texte) ; second clic dans le délai : l'exécute. */
  private confirm(key: string, run: () => void): void {
    const now = performance.now();
    if (this.armed?.key === key && now < this.armed.until) {
      this.armed = null;
      run();
    } else {
      this.armed = { key, until: now + CONFIRM_MS };
    }
    this.memo.reset();
  }

  private isArmed(key: string): boolean {
    return this.armed?.key === key && performance.now() < this.armed.until;
  }

  /** Boutons d'action d'un objet (équipement : raffiner, affixe, âme ; tout objet : recycler). */
  private actionButtons(item: ItemInstance, items: readonly ItemInstance[], me: SelfState, allowSalvage: boolean): HTMLElement[] {
    const out: HTMLElement[] = [];
    const btn = (label: string, title: string, disabled: boolean, onClick: () => void, cls = "") => {
      const b = el("button", { type: "button", className: `inv-act${cls}`, title, disabled }, label);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      out.push(b);
    };
    const e = item.equip;
    // Deux armes (2.23) : une arme de main gauche s'équipe à part, avec une arme à une main en main droite.
    if (e && canOffhand(item, me)) btn("Main gauche", "Équiper en main gauche (emplacement du bouclier) : chaque main frappe à l'attaque normale.", false, () => this.actions.equip(item.uid, true));
    if (e) {
      const next = nextRefine(item);
      if (next) {
        const metal = countOwned(items, next.material);
        const key = `refine:${item.uid}`;
        const armed = this.isArmed(key);
        const ok = metal > 0 && me.currency >= next.currency;
        const risk = next.safe ? "sans risque" : `${next.chance} % de réussite, l'objet est détruit en cas d'échec`;
        btn(
          armed ? `+${next.target} ? ${next.chance} %` : `+${next.target}`,
          `Raffiner à +${next.target} : ${risk}. Coût : 1 ${next.material === "alloy" ? "Alliage" : "Renfort d'armure"} (${metal} possédé), ${next.currency} ◉.`,
          !ok,
          () => (next.safe ? this.actions.refine(item.uid) : this.confirm(key, () => this.actions.refine(item.uid))),
          next.safe ? "" : armed ? " danger armed" : " danger",
        );
      }
      // Une seule forge d'affixes par objet : le bouton disparaît une fois les affixes tirés.
      if (canForgeAffixes(item)) {
        const cost = e.affixCost;
        const hasMats = cost.materials.every((m) => countOwned(items, m.item) >= m.quantity);
        const key = `affix:${item.uid}`;
        btn(
          this.isArmed(key) ? "Affixes ? définitif" : "Affixes",
          `Forger de 1 à 3 affixes, une seule fois pour cet objet : ${cost.currency} ◉, ${cost.materials.map((m) => `${m.quantity} ${m.name}`).join(", ")}.`,
          !hasMats || me.currency < cost.currency,
          () => this.confirm(key, () => this.actions.forgeAffix(item.uid)),
          this.isArmed(key) ? " armed" : "",
        );
      }
      const souls = fittingSouls(items, item);
      for (const soul of souls.slice(0, 3)) {
        const key = `soul:${soul.uid}:${item.uid}`;
        btn(
          this.isArmed(key) ? `◈ ${soul.name} ?` : `◈`,
          `Enchâsser ${soul.name} (définitif) : ${soul.soul?.description ?? ""}`,
          false,
          () => this.confirm(key, () => this.actions.insertSoul(soul.uid, item.uid)),
          this.isArmed(key) ? " armed" : "",
        );
      }
    }
    // Lancer de potion (2.19) : potions de renfort et huiles, sur le joueur sélectionné.
    if (item.throwable && allowSalvage && learnedLevel(me, "potion_toss") > 0) {
      btn("Lancer", "Lancer sur le joueur sélectionné (Lancer de potion, 6 tuiles au plus)", false, () => this.actions.throwItem(item.uid));
    }
    if (allowSalvage) {
      const key = `salvage:${item.uid}`;
      const gain = Math.floor(item.value / 2) * item.quantity;
      const armed = this.isArmed(key);
      btn(
        armed ? `Recycler ? +${gain} ◉` : "♻",
        `Recycler ${item.quantity > 1 ? `la pile (${item.quantity})` : "l'objet"} : +${gain} ◉`,
        false,
        () => this.confirm(key, () => this.actions.salvage(item.uid, item.quantity)),
        armed ? " armed" : "",
      );
    }
    return out;
  }

  update(items: readonly ItemInstance[], me: SelfState | null, newItems: ReadonlySet<string>, size = 0): void {
    if (!this.win.visible || !me) return;
    const armedKey = this.armed && performance.now() < this.armed.until ? this.armed.key : "";
    if (!this.memo.changed(JSON.stringify([items, me.equipment, me.wornElsewhere, me.job, me.currency, me.level, me.broken, [...newItems], armedKey, me.skills]))) return;

    const slots = equipmentSlots(me.equipment).map(({ slot, item }) => {
      // Panne (2.13) : l'objet ne compte plus jusqu'à `until` (temps serveur), il se répare seul.
      const broken = me.broken?.some((b) => b.slot === slot) ?? false;
      const cell = el(
        "div",
        {
          className: `equip-slot${item ? "" : " empty"}${broken ? " broken" : ""}`,
          title: item ? `${broken ? "En panne : ne compte plus, se répare seul en 60 s\n" : ""}${itemLines(item).join("\n")}\nClic : retirer` : `${SLOT_LABELS[slot]} : vide`,
        },
        el("small", {}, broken ? `${SLOT_LABELS[slot]} ⚠ en panne` : SLOT_LABELS[slot]),
        el("span", { className: "item-name" }, item ? displayName(item) : "—"),
      );
      if (item) {
        cell.style.borderColor = RARITY_COLORS[item.rarity];
        (cell.children[1] as HTMLElement).style.color = RARITY_COLORS[item.rarity];
        cell.addEventListener("click", () => this.actions.unequip(slot));
        const acts = this.actionButtons(item, items, me, false);
        if (acts.length > 0) cell.appendChild(el("span", { className: "inv-acts" }, ...acts));
      }
      return cell;
    });

    const row = (item: ItemInstance, extra: string, onClick: (() => void) | null, salvage: boolean) => {
      const equippable = isEquippable(item);
      const wearable = equippable && jobCanWear(item, me.job) && item.equip.minLevel <= me.level;
      const displaced = equippable ? displacedBy(item, me.equipment) : [];
      const delta = equippable ? statDelta(item, displaced) : {};
      const better = wearable && Object.values(delta).some((v) => (v ?? 0) > 0) && !Object.values(delta).some((v) => (v ?? 0) < 0);
      const lines = itemLines(item);
      if (equippable) {
        if (!wearable) lines.push(jobCanWear(item, me.job) ? `Niveau ${item.equip.minLevel} requis` : `${JOB_LABELS[me.job]} ne peut pas le porter`);
        else {
          lines.push(displaced.length > 0 ? `Par rapport à ${displaced.map((d) => displayName(d)).join(", ")} : ${formatStats(delta) || "identique"}` : "Emplacement libre");
          lines.push("Clic : équiper");
        }
      }
      if (item.kind === "consumable") lines.push("Clic : boire");
      const r = el(
        "div",
        {
          className: `inv-item${equippable ? " equippable" : ""}${item.kind === "consumable" ? " usable" : ""}${equippable && !wearable ? " unwearable" : ""}`,
          title: lines.join("\n"),
        },
        el("span", { className: "item-name" }, displayName(item)),
        item.quantity > 1 ? el("span", { className: "qty" }, `×${item.quantity}`) : "",
        better ? el("span", { className: "better", title: "Meilleur que l'objet porté" }, "▲") : "",
        newItems.has(item.uid) ? el("span", { className: "new" }, "nouveau") : "",
        el("small", { className: "inv-kind" }, extra || kindLabel(item)),
        el("span", { className: "inv-acts" }, ...this.actionButtons(item, items, me, salvage)),
      );
      r.style.borderLeftColor = RARITY_COLORS[item.rarity];
      (r.firstChild as HTMLElement).style.color = RARITY_COLORS[item.rarity];
      if (onClick) r.addEventListener("click", onClick);
      return r;
    };

    const list = sortInventory(items).map((item) =>
      row(
        item,
        "",
        isEquippable(item) ? () => this.actions.equip(item.uid) : item.kind === "consumable" ? () => this.actions.useItem(item.uid) : null,
        true,
      ),
    );

    // Objets portés par d'autres builds : hors du sac, équipables directement.
    const worn = (me.wornElsewhere ?? []).map(({ item, builds }) =>
      row(item, builds.map((b) => `Build ${b + 1}`).join(", "), () => this.actions.equip(item.uid), false),
    );

    this.win.body.replaceChildren(
      el("h3", {}, `Équipement · ${JOB_LABELS[me.job]} · build ${me.build + 1} · ${me.currency} ◉`),
      el("div", { className: "equip-grid" }, ...slots),
      el("h3", { className: size > 0 && items.length >= size ? "full" : "" }, size > 0 ? `Sac (${items.length} / ${size})` : `Sac (${items.length})`),
      el("div", { className: "inv-list" }, ...(list.length > 0 ? list : [el("p", { className: "hint" }, "Vide.")])),
      worn.length > 0 ? el("h3", {}, "Portés par d'autres builds") : "",
      worn.length > 0 ? el("div", { className: "inv-list" }, ...worn) : "",
    );
  }
}
