import type { EntityState, ZoneInfo } from "../../shared/protocol";

/** Zone ouverte entourée de murs, avec un obstacle optionnel. */
export function openZone(width = 20, height = 20, walls: [number, number][] = []): ZoneInfo {
  const tiles: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      row.push(x === 0 || y === 0 || x === width - 1 || y === height - 1 ? 1 : 0);
    }
    tiles.push(row);
  }
  for (const [x, y] of walls) tiles[y]![x] = 1;
  return { id: "test", name: "Test", width, height, tiles };
}

export function entity(id: string, x: number, y: number, extra: Partial<EntityState> = {}): EntityState {
  return { id, kind: "player", name: id, pos: { x, y }, facing: 0, hp: 100, maxHp: 100, ...extra };
}
