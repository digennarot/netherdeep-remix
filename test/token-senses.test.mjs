// Self-check della scurovisione convertita nell'unità della scena: node test/token-senses.test.mjs
import assert from "node:assert/strict";

const feet = { ft: 1, m: 10 / 3 };
class TokenDocument5e { static applySenseOverrides(senses, target) { target.seen = { ...senses.ranges }; } }
Object.assign(globalThis, {
  game: { settings: { register() {} }, modules: new Map([["netherdeep-remix", {}]]) },
  CONFIG: { DND5E: { movementUnits: { ft: {}, m: {} } } },
  dnd5e: { documents: { TokenDocument5e },
    utils: { convertLength: (v, from, { to }) => ({ value: v * feet[from] / feet[to], units: to }) } },
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");

const see = (ranges, from, to) => {
  const target = { parent: to && { grid: { units: to } } };
  TokenDocument5e.applySenseOverrides({ ranges, units: from }, target);
  return target.seen;
};
assert.deepEqual(see({ darkvision: 36, blindsight: null }, "m", "ft"), { darkvision: 120, blindsight: null });
assert.deepEqual(see({ darkvision: 60 }, "ft", "m"), { darkvision: 18 });
assert.deepEqual(see({ darkvision: 18 }, "m", "m"), { darkvision: 18 });
assert.deepEqual(see({ darkvision: 18 }, "m", "pollici"), { darkvision: 18 }, "unità sconosciuta: resta com'è");
assert.deepEqual(see({ darkvision: 18 }, "m", null), { darkvision: 18 }, "token senza scena");
console.log("ok");
