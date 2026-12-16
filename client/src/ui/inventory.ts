/** Inventaire et équipement (touche I) : rareté en couleur, clic pour équiper ou retirer. */
import type { EquipSlot, ItemInstance, SelfState } from "../../../shared/protocol";
import { equipmentSlots, formatStats, isEquippable, sortInventory, statDelta } from "../game/inventory";
import { BUILD_LABELS, ITEM_KIND_LABELS, RARITY_COLORS, RARITY_LABELS, SLOT_LABELS } from "../game/labels";
import { el } from "./dom";
import { FloatingWindow, Memo } from "./window";

export interface InventoryActions {
  equip(uid: string): void;
  unequip(slot: EquipSlot): void;
  useItem(uid: string): void;
}

function itemTitle(item: ItemInstance, equipped?: ItemInstance): string {
  const lines = [`${item.name} — ${RARITY_LABELS[item.rarity]}`, ITEM_KIND_LABELS[item.kind] + (item.slot ? ` · ${SLOT_LABELS[item.slot]}` : "")];
  if (item.stats) lines.push(formatStats(item.stats));
  if (item.description) lines.push(item.description);
  if (item.kind === "consumable") lines.push("Clic : boire");
  if (isEquippable(item)) {
    const delta = formatStats(statDelta(item, equipped));
    lines.push(equipped ? `Par rapport à ${equipped.name} : ${delta || "identique"}` : "Emplacement libre");
    lines.push("Clic : équiper");
  }
  return lines.filter(Boolean).join("\n");
}

export class InventoryWindow {
  readonly win: FloatingWindow;
  private readonly memo = new Memo();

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

  update(items: readonly ItemInstance[], me: SelfState | null, newItems: ReadonlySet<string>, size = 0): void {
    if (!this.win.visible || !me) return;
    if (!this.memo.changed(JSON.stringify([items, me.equipment, me.wornElsewhere, me.build, [...newItems]]))) return;

    const slots = equipmentSlots(me.equipment).map(({ slot, item }) => {
      const cell = el(
        "button",
        {
          type: "button",
          className: `equip-slot${item ? "" : " empty"}`,
          title: item ? `${itemTitle(item)}\nClic : retirer` : `${SLOT_LABELS[slot]} : vide`,
          disabled: !item,
        },
        el("small", {}, SLOT_LABELS[slot]),
        item ? el("span", { className: "item-name" }, item.name) : el("span", { className: "item-name" }, "—"),
      );
      if (item) {
        cell.style.borderColor = RARITY_COLORS[item.rarity];
        (cell.lastChild as HTMLElement).style.color = RARITY_COLORS[item.rarity];
        cell.addEventListener("click", () => this.actions.unequip(slot));
      }
      return cell;
    });

    const sorted = sortInventory(items);
    const list = sorted.map((item) => {
      const equippable = isEquippable(item);
      const usable = item.kind === "consumable";
      const equipped = item.slot ? me.equipment[item.slot] : undefined;
      const delta = equippable ? statDelta(item, equipped) : {};
      const better = Object.values(delta).some((v) => (v ?? 0) > 0) && !Object.values(delta).some((v) => (v ?? 0) < 0);
      const row = el(
        "button",
        {
          type: "button",
          className: `inv-item${equippable ? " equippable" : ""}${usable ? " usable" : ""}`,
          title: itemTitle(item, equipped),
          disabled: !equippable && !usable,
        },
        el("span", { className: "item-name" }, item.name),
        item.quantity > 1 ? el("span", { className: "qty" }, `×${item.quantity}`) : "",
        equippable && better ? el("span", { className: "better", title: "Meilleur que l'objet porté" }, "▲") : "",
        newItems.has(item.uid) ? el("span", { className: "new" }, "nouveau") : "",
        el("small", { className: "inv-kind" }, item.slot ? SLOT_LABELS[item.slot] : ITEM_KIND_LABELS[item.kind]),
      );
      row.style.borderLeftColor = RARITY_COLORS[item.rarity];
      (row.firstChild as HTMLElement).style.color = RARITY_COLORS[item.rarity];
      if (equippable) row.addEventListener("click", () => this.actions.equip(item.uid));
      if (usable) row.addEventListener("click", () => this.actions.useItem(item.uid));
      return row;
    });

    // Objets portés par d'autres builds : hors du sac, équipables directement.
    const worn = (me.wornElsewhere ?? []).map(({ item, builds }) => {
      const equipped = item.slot ? me.equipment[item.slot] : undefined;
      const row = el(
        "button",
        { type: "button", className: "inv-item equippable", title: `${itemTitle(item, equipped)}\nPorté par : ${builds.map((b) => BUILD_LABELS[b]).join(", ")}` },
        el("span", { className: "item-name" }, item.name),
        el("small", { className: "inv-kind" }, builds.map((b) => BUILD_LABELS[b]).join(", ")),
      );
      row.style.borderLeftColor = RARITY_COLORS[item.rarity];
      (row.firstChild as HTMLElement).style.color = RARITY_COLORS[item.rarity];
      row.addEventListener("click", () => this.actions.equip(item.uid));
      return row;
    });

    this.win.body.replaceChildren(
      el("h3", {}, `Équipement · ${BUILD_LABELS[me.build]}`),
      el("div", { className: "equip-grid" }, ...slots),
      el("h3", { className: size > 0 && items.length >= size ? "full" : "" }, size > 0 ? `Sac (${items.length} / ${size})` : `Sac (${items.length})`),
      el("div", { className: "inv-list" }, ...(list.length > 0 ? list : [el("p", { className: "hint" }, "Vide.")])),
      worn.length > 0 ? el("h3", {}, "Portés par d'autres builds") : "",
      worn.length > 0 ? el("div", { className: "inv-list" }, ...worn) : "",
    );
  }
}
