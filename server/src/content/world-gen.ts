/**
 * Plans des cartes de chasse générés (fil « Reproduire la carte du monde de Ragnarok », 19/12/2026).
 *
 * Choix de Gauthier : cartes à demi-échelle de Ragnarok (un champ de 400 cases = 120 tuiles de côté, un donjon de
 * 200 cases = 60 tuiles) et densité de Ragnarok, donc effectifs de la carte modèle divisés par 4. Les plans sont trop
 * grands pour être dessinés à la main : ils sont tirés d'une graine fixe (le même plan à chaque démarrage), puis
 * passent par `zoneFromMap` comme les plans dessinés.
 *
 * Construction : bord de rochers, décor selon le style (bois, lande, monts, grotte), portes au milieu des bords,
 * couloirs dégagés des portes vers le point d'apparition, tuiles inaccessibles bouchées, puis monstres répartis au
 * hasard sur le sol accessible, loin des portes et du point d'apparition (Ragnarok : apparition au hasard sur la carte).
 */

export type MapStyle = "forest" | "heath" | "mountain" | "cave";
export type Side = "north" | "south" | "east" | "west";

export interface GeneratedMapSpec {
  /** Graine du tirage (le nom de la zone suffit). */
  seed: string;
  width: number;
  height: number;
  style: MapStyle;
  /** Chiffre de porte (1 à 9) par côté. */
  gates: Partial<Record<Side, string>>;
  /** Lettre minuscule du plan -> nombre de points d'apparition. */
  counts: Record<string, number>;
}

/** Hasard déterministe (mulberry32) à partir d'une chaîne. */
function rngFrom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Largeur des portes et des couloirs qui y mènent, en tuiles. */
const GATE_WIDTH = 3;
/** Distance minimale d'un monstre au point d'apparition et aux portes, en tuiles. */
const SPAWN_CLEARANCE = 8;

export function generateMap(spec: GeneratedMapSpec): string[] {
  const { width: w, height: h } = spec;
  const rng = rngFrom(spec.seed);
  const g: string[][] = Array.from({ length: h }, () => Array.from({ length: w }, () => "."));
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < w - 1 && y < h - 1;
  const blob = (cx: number, cy: number, r: number, c: string) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (!inside(x, y)) continue;
        // Bord irrégulier.
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r * (0.7 + 0.5 * rng())) g[y]![x] = c;
      }
  };
  const area = w * h;
  if (spec.style === "cave") {
    // Grotte : automate cellulaire (45 % de roche, 5 passes), comme une galerie naturelle.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y]![x] = !inside(x, y) || rng() < 0.45 ? "#" : ".";
    for (let pass = 0; pass < 5; pass++) {
      const next = g.map((row) => [...row]);
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          let walls = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g[y + dy]![x + dx] === "#") walls++;
          next[y]![x] = walls >= 5 ? "#" : ".";
        }
      for (let y = 0; y < h; y++) g[y] = next[y]!;
    }
    // Quelques flaques.
    for (let i = 0; i < area / 900; i++) blob(1 + rng() * (w - 2), 1 + rng() * (h - 2), 1.5 + rng() * 2, "~");
  } else {
    const style = {
      forest: { trees: 1 / 120, rocks: 1 / 900, ponds: 1 / 2400, treeR: [1.5, 4.5] },
      heath: { trees: 1 / 700, rocks: 1 / 450, ponds: 1 / 700, treeR: [1, 2.5] },
      mountain: { trees: 1 / 1200, rocks: 1 / 160, ponds: 1 / 3000, treeR: [1, 2] },
    }[spec.style];
    for (let i = 0; i < area * style.ponds; i++) blob(1 + rng() * (w - 2), 1 + rng() * (h - 2), 2 + rng() * 4, "~");
    for (let i = 0; i < area * style.rocks; i++) blob(1 + rng() * (w - 2), 1 + rng() * (h - 2), 1 + rng() * 3, "#");
    for (let i = 0; i < area * style.trees; i++) {
      const [lo, hi] = style.treeR;
      blob(1 + rng() * (w - 2), 1 + rng() * (h - 2), lo! + rng() * (hi! - lo!), "T");
    }
  }
  // Bord.
  for (let x = 0; x < w; x++) g[0]![x] = g[h - 1]![x] = "#";
  for (let y = 0; y < h; y++) g[y]![0] = g[y]![w - 1] = "#";

  // Point d'apparition au centre, et couloirs dégagés des portes jusqu'à lui.
  const px = Math.floor(w / 2);
  const py = Math.floor(h / 2);
  const clear = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (inside(x, y)) g[y]![x] = ".";
  };
  clear(px - 3, py - 3, px + 3, py + 3);
  const half = Math.floor(GATE_WIDTH / 2);
  const gateTiles: Array<{ x: number; y: number }> = [];
  for (const [side, digit] of Object.entries(spec.gates) as Array<[Side, string]>) {
    const mid = side === "north" || side === "south" ? Math.floor(w / 2) : Math.floor(h / 2);
    // Couloir en L, de largeur `GATE_WIDTH`, jusqu'au point d'apparition.
    for (let o = -half; o <= half; o++) {
      if (side === "north") (g[0]![mid + o] = digit), gateTiles.push({ x: mid + o, y: 0 }), clear(mid + o, 1, mid + o, py);
      if (side === "south") (g[h - 1]![mid + o] = digit), gateTiles.push({ x: mid + o, y: h - 1 }), clear(mid + o, py, mid + o, h - 2);
      if (side === "west") (g[mid + o]![0] = digit), gateTiles.push({ x: 0, y: mid + o }), clear(1, mid + o, px, mid + o);
      if (side === "east") (g[mid + o]![w - 1] = digit), gateTiles.push({ x: w - 1, y: mid + o }), clear(px, mid + o, w - 2, mid + o);
    }
  }
  g[py]![px] = "P";

  // Tuiles de sol inaccessibles depuis le point d'apparition : bouchées (roche), pour que tout monstre soit atteignable.
  const seen = Array.from({ length: h }, () => new Array<boolean>(w).fill(false));
  const queue: Array<[number, number]> = [[px, py]];
  seen[py]![px] = true;
  while (queue.length > 0) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inside(nx, ny) || seen[ny]![nx] || g[ny]![nx] !== ".") continue;
      seen[ny]![nx] = true;
      queue.push([nx, ny]);
    }
  }
  const floor: Array<{ x: number; y: number }> = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      if (g[y]![x] !== ".") continue;
      if (!seen[y]![x]) g[y]![x] = "#";
      else floor.push({ x, y });
    }

  // Monstres : points d'apparition au hasard sur le sol accessible, loin des portes et du point d'apparition.
  const far = (t: { x: number; y: number }) =>
    Math.hypot(t.x - px, t.y - py) >= SPAWN_CLEARANCE && gateTiles.every((gt) => Math.hypot(t.x - gt.x, t.y - gt.y) >= SPAWN_CLEARANCE);
  const candidates = floor.filter(far);
  for (const [letter, count] of Object.entries(spec.counts)) {
    for (let i = 0; i < count && candidates.length > 0; i++) {
      const k = Math.floor(rng() * candidates.length);
      const t = candidates[k]!;
      candidates[k] = candidates[candidates.length - 1]!;
      candidates.pop();
      g[t.y]![t.x] = letter;
    }
  }
  return g.map((row) => row.join(""));
}
