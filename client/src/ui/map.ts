/**
 * Mini-carte (en haut à droite) et carte de zone agrandie (touche M ou bouton).
 * Un clic sur l'une ou l'autre envoie `move_to` ; une touche de déplacement reprend la main.
 */
import type { EntityState, Vec2, ZoneInfo } from "../../../shared/protocol";
import { fitScale, mapToWorld, worldToMap } from "../game/map";
import { el } from "./dom";
import { tileKind } from "../render/decor";

export interface MapView {
  zone: ZoneInfo | null;
  entities: EntityState[];
  you: string | null;
  moveTarget: Vec2 | null;
  isTaggedByOther: (e: EntityState) => boolean;
  isDead: (id: string) => boolean;
}

const COLORS = {
  floor: "#3d5233",
  wall: "#8a8072",
  tree: "#2c4a26",
  water: "#3f7fa6",
  self: "#f0c44c",
  player: "#5aa0e6",
  monster: "#e5534b",
  tagged: "#9a86b8",
  npc: "#6cc28a",
  companion: "#b58a5a",
  trap: "#d9a441",
  ground: "#9fd3ff",
  gate: "#7fb7d9",
  dead: "#666",
  dest: "#ffffff",
};

class MapCanvas {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private background: HTMLCanvasElement | null = null;
  private zoneId: string | null = null;
  private scale = 1;

  constructor(
    private readonly box: { width: number; height: number },
    onClick: (pos: Vec2) => void,
  ) {
    this.canvas = el("canvas", { className: "map-canvas" });
    this.ctx = this.canvas.getContext("2d")!;
    this.canvas.addEventListener("click", (e) => {
      if (!this.zone) return;
      const r = this.canvas.getBoundingClientRect();
      // La toile peut être affichée à une autre taille que sa résolution.
      const px = ((e.clientX - r.left) / r.width) * this.canvas.width;
      const py = ((e.clientY - r.top) / r.height) * this.canvas.height;
      onClick(mapToWorld(px, py, this.zone, this.scale));
    });
  }

  private zone: ZoneInfo | null = null;

  resize(width: number, height: number): void {
    this.box.width = width;
    this.box.height = height;
    this.zoneId = null;
  }

  draw(view: MapView, now: number): void {
    const zone = view.zone;
    if (!zone) return;
    if (zone.id !== this.zoneId) this.prepare(zone);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.background!, 0, 0);
    const s = this.scale;
    const dot = Math.max(2, s * 0.45);
    for (const e of view.entities) {
      // Zones au sol (2.24) : pas sur la carte.
      if (e.id === view.you || e.kind === "ground") continue;
      const p = worldToMap(e.pos, s);
      ctx.fillStyle = view.isDead(e.id)
        ? COLORS.dead
        : e.kind === "monster"
          ? view.isTaggedByOther(e)
            ? COLORS.tagged
            : COLORS.monster
          : COLORS[e.kind];
      ctx.beginPath();
      ctx.arc(p.x, p.y, e.kind === "monster" ? dot * 0.8 : dot, 0, Math.PI * 2);
      ctx.fill();
    }
    if (view.moveTarget) {
      const p = worldToMap(view.moveTarget, s);
      const r = dot * 1.6 + Math.sin(now / 200) * 1.2;
      ctx.strokeStyle = COLORS.dest;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y - r);
      ctx.lineTo(p.x + r, p.y + r);
      ctx.moveTo(p.x + r, p.y - r);
      ctx.lineTo(p.x - r, p.y + r);
      ctx.stroke();
    }
    const me = view.entities.find((e) => e.id === view.you);
    if (me) {
      const p = worldToMap(me.pos, s);
      if (view.moveTarget) {
        const d = worldToMap(view.moveTarget, s);
        ctx.strokeStyle = "#ffffff66";
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = COLORS.self;
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, dot * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private prepare(zone: ZoneInfo): void {
    this.zone = zone;
    this.zoneId = zone.id;
    this.scale = fitScale(zone, this.box);
    this.canvas.width = Math.round(zone.width * this.scale);
    this.canvas.height = Math.round(zone.height * this.scale);
    const bg = document.createElement("canvas");
    bg.width = this.canvas.width;
    bg.height = this.canvas.height;
    const ctx = bg.getContext("2d")!;
    for (let y = 0; y < zone.height; y++) {
      for (let x = 0; x < zone.width; x++) {
        const kind = tileKind(zone, x, y);
        ctx.fillStyle = COLORS[kind === "rock" ? "wall" : kind];
        ctx.fillRect(Math.floor(x * this.scale), Math.floor(y * this.scale), Math.ceil(this.scale), Math.ceil(this.scale));
      }
    }
    this.background = bg;
  }
}

export class ZoneMaps {
  private readonly mini: MapCanvas;
  private readonly big: MapCanvas;
  private readonly overlay: HTMLDivElement;
  private readonly title: HTMLSpanElement;
  private readonly miniTitle: HTMLSpanElement;

  constructor(parent: HTMLElement, onMoveTo: (pos: Vec2) => void) {
    this.mini = new MapCanvas({ width: 180, height: 150 }, onMoveTo);
    this.big = new MapCanvas({ width: 800, height: 600 }, onMoveTo);
    const expand = el("button", { type: "button", className: "map-expand", title: "Agrandir la carte (M)" }, "⤢");
    expand.addEventListener("click", () => this.toggle());
    this.miniTitle = el("span", { className: "map-title" });
    parent.appendChild(el("div", { className: "minimap" }, el("div", { className: "map-head" }, this.miniTitle, expand), this.mini.canvas));

    this.title = el("span", {});
    const close = el("button", { type: "button", className: "win-close", title: "Fermer (M ou Échap)" }, "×");
    close.addEventListener("click", () => this.hide());
    this.overlay = el(
      "div",
      { className: "bigmap" },
      el(
        "div",
        { className: "bigmap-card" },
        el("div", { className: "win-title" }, this.title, close),
        this.big.canvas,
        el("p", { className: "hint" }, "Cliquez pour vous y rendre. Une touche de déplacement reprend la main."),
      ),
    );
    this.overlay.hidden = true;
    this.overlay.addEventListener("click", (e) => {
      if (e.target === this.overlay) this.hide();
    });
    parent.appendChild(this.overlay);
  }

  get expanded(): boolean {
    return !this.overlay.hidden;
  }

  toggle(): void {
    if (this.expanded) this.hide();
    else this.show();
  }

  show(): void {
    this.big.resize(Math.floor(window.innerWidth * 0.75), Math.floor(window.innerHeight * 0.7));
    this.overlay.hidden = false;
  }

  hide(): void {
    this.overlay.hidden = true;
  }

  update(view: MapView, now: number): void {
    const name = view.zone?.name ?? "";
    this.miniTitle.textContent = name;
    this.title.textContent = `Carte : ${name}`;
    this.mini.draw(view, now);
    if (this.expanded) this.big.draw(view, now);
  }
}
