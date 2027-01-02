// Self-check della taratura dell'Emerald Grotto senza Foundry: node test/tune-grotto.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
const warnings = [];
Object.assign(globalThis, {
  game: { user: { isGM: true }, users: [], settings: { register() {} }, modules },
  foundry: { utils: { escapeHTML: s => s } },
  ui: { notifications: { warn: m => warnings.push(m) } },
  ChatMessage: { implementation: { create: async () => {} } },
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
const { tuneGrotto } = modules.get(ID).api;

function fakeScene(tokens) {
  return { tokens, getFlag: () => undefined, deleteEmbeddedDocuments: async (type, ids) => {
    assert.equal(type, "Token");
    for ( const id of ids ) tokens.splice(tokens.findIndex(t => t.id === id), 1);
  } };
}
const bite = { name: "Morso", system: { description: { value: "Colpito: 22 (3d10 + 6) danni" } }, changes: null,
  async update(c) { this.changes = c; this.system.description.value = c["system.description.value"]; } };
const shark = { id: "s", actorId: "ODc4ODU5NDdlNTBh", actor: { items: [bite], changes: null, async update(c) { this.changes = c; } } };
const scene = fakeScene([shark, { id: "i", actorId: "MWY1NDI5OGJlMTRm" }, { id: "a", actorId: "altro" }]);

await tuneGrotto({ hp: 75, benchIrvan: false }, scene);
assert.equal(scene.tokens.length, 3, "Irvan resta se non lo si vuole togliere");
await tuneGrotto({ hp: 126 }, scene);
assert.deepEqual(shark.actor.changes, { "system.attributes.hp.value": 126 });
assert.equal(bite.changes["system.damage.base.number"], 2);
assert.equal(bite.system.description.value, "Colpito: 17 (2d10 + 6) danni", "rilanciarla non rovina il testo");
assert.deepEqual(scene.tokens.map(t => t.id), ["s", "a"]);

await tuneGrotto({}, fakeScene([{ id: "i", actorId: "MWY1NDI5OGJlMTRm" }]));
assert.equal(warnings.length, 1, "senza squalo avvisa e non tocca niente");

// All'avvio: solo la scena della grotta, una volta sola, e uno squalo ferito tiene i suoi punti ferita.
const auto = (value, tuned) => {
  const token = { ...shark, flags: { tuned }, getFlag(_, k) { return this.flags[k]; }, async setFlag(_, k, v) { this.flags[k] = v; },
    actor: { items: [], system: { attributes: { hp: { value, max: 126 } } }, changes: null, async update(c) { this.changes = c; } } };
  game.scenes = new Map([["MGIxNjhiNDE3ZDc4", fakeScene([token])]]);
  return token;
};
const { autoTuneGrotto } = modules.get(ID).api;
for ( const [value, tuned, expected] of [[126, undefined, 75], [40, undefined, 40], [126, true, null]] ) {
  const token = auto(value, tuned);
  await autoTuneGrotto();
  assert.equal(token.actor.changes?.["system.attributes.hp.value"] ?? null, expected);
  assert.equal(token.flags.tuned, true);
}

// All'avvio Irvan esce solo se è ancora nascosto e lo squalo è illeso: a scontro iniziato resta.
// Una scena bloccata dal GM non si tocca.
for ( const [value, hidden, locked, left] of [[126, true, false, 1], [126, false, false, 2], [40, true, false, 2], [126, true, true, 2]] ) {
  const token = auto(value);
  const scene = game.scenes.get("MGIxNjhiNDE3ZDc4");
  scene.getFlag = (_, k) => (k === "locked") && locked;
  scene.tokens.push({ id: "i", actorId: "MWY1NDI5OGJlMTRm", hidden });
  await autoTuneGrotto();
  assert.equal(scene.tokens.length, left);
  assert.equal(token.actor.changes === null, locked);
}
{
  const tokens = [{ id: "MjExN2ZlNzFjYTQx", name: "Teschio", hidden: true }];
  const flags = { locked: true };
  game.scenes = new Map([["YjBjZjVkMTJmNGU4", { ...fakeScene(tokens), getFlag: (_, k) => flags[k], async setFlag(_, k, v) { flags[k] = v; } }]]);
  await modules.get(ID).api.autoTuneScenes();
  assert.equal(tokens.length, 1, "scena bloccata: il token resta");
  assert.equal(flags.tuned, undefined, "si tara quando viene sbloccata");
}

// Betrayers' Rise: via i token di troppo ancora nascosti, una volta sola.
const rise = Object.assign(fakeScene([
  { id: "MjExN2ZlNzFjYTQx", name: "Teschio", hidden: true }, { id: "YTBlZmU3MjNjMDRl", name: "Drider", hidden: false }, { id: "altro", hidden: true }
]), { flags: {}, getFlag(_, k) { return this.flags[k]; }, async setFlag(_, k, v) { this.flags[k] = v; } });
game.scenes = new Map([["YjBjZjVkMTJmNGU4", rise]]);
await modules.get(ID).api.autoTuneScenes();
assert.deepEqual(rise.tokens.map(t => t.id), ["YTBlZmU3MjNjMDRl", "altro"]);
rise.tokens.push({ id: "MjExN2ZlNzFjYTQx", hidden: true });
await modules.get(ID).api.autoTuneScenes();
assert.equal(rise.tokens.length, 3, "rimesso dal GM, resta");

// Suncut Bazaar: cala i punti ferita del solo elefante indicato, se è ancora nascosto e non è già più debole, una volta sola.
for ( const [hidden, value, expected] of [[true, 133, [69]], [false, 133, []], [true, 40, []]] ) {
  const seen = [];
  const elephant = id => ({ id, name: "Elefante", hidden, actor: { system: { attributes: { hp: { value } } }, async update(c) { seen.push(c["system.attributes.hp.value"]); } } });
  game.scenes = new Map([["ZTViOTQyMDY0YjA3", { ...rise, flags: {}, tokens: [elephant("MDU0ZGFlYjIzZDUz"), elephant("NGNkMzAxNDAyNDZj")] }]]);
  await modules.get(ID).api.autoTuneScenes();
  await modules.get(ID).api.autoTuneScenes();
  assert.deepEqual(seen, expected);
}

// Cael Morrow: toglie anche i token visibili, ma non se nella scena ci sono i personaggi.
for ( const [pcs, left] of [[false, []], [true, ["MGQ0ZGNkNDM1OTVk", "pg"]]] ) {
  const tokens = [{ id: "MGQ0ZGNkNDM1OTVk", name: "Bloodfin", hidden: false }, { id: "YTdiYWY1MDA5ZmY2", name: "Sciame", hidden: true }];
  if ( pcs ) tokens.push({ id: "pg", actor: { hasPlayerOwner: true } });
  game.scenes = new Map([["MGIxNDFkMjY1YWIw", { ...rise, ...fakeScene(tokens), flags: {} }]]);
  await modules.get(ID).api.autoTuneScenes();
  assert.deepEqual(tokens.map(t => t.id), left);
}

// Ogni pagina e ogni macro citata dal modulo esiste.
const root = new URL("../", import.meta.url);
for ( const [, file] of fs.readFileSync(new URL("scripts/main.mjs", root), "utf8").matchAll(/"(\d\d-[\w-]+\.(?:js|html))"/g) ) {
  assert(fs.existsSync(new URL(`${file.endsWith(".js") ? "macros" : "journal"}/${file}`, root)), `manca ${file}`);
}
console.log("ok");
