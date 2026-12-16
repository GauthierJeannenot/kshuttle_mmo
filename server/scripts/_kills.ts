import { runBot } from "../test/sim-helpers.ts";
import { TIER2_GEAR, TIER3_GEAR } from "./balance-gear.ts";
for (const role of ["guardian", "striker", "support"] as const) {
  const a = runBot(role, 60, { seed: 7, stopAtLevel: 30 });
  const b = runBot(role, 60, { zone: "hrimheidr", startLevel: 12, gear: TIER2_GEAR[role], stopAtLevel: 30, seed: 7 });
  const c = runBot(role, 60, { zone: "nidafjoll", startLevel: 22, gear: TIER3_GEAR[role], stopAtLevel: 30, seed: 7 });
  console.log(role, "kills/h z1", a.kills, "deaths", a.deaths, "| z2", b.kills, b.deaths, "| z3", c.kills, c.deaths);
}
