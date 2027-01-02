// Self-check senza Foundry di corruzione, rivali, incontri per piano, mostri e macro ritirate: node test/rules.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
const hooks = {};
const store = {};
let form = null;
let confirmed = true;
const asked = [];
const rolled = [];
class Actor {
  constructor(effects = []) { this.effects = Object.assign(effects, { get: id => effects.find(e => e.id === id) }); this.damage = []; }
  async applyDamage(list) { this.damage.push(...list); }
}
class Roll {
  constructor(formula) { this.formula = formula; }
  async evaluate() { rolled.push(this.formula); this.total = 7; return this; }
  async toMessage() {}
}
const setProperty = (o, path, v) => { const keys = path.split("."); const last = keys.pop(); keys.reduce((x, k) => x[k] ??= {}, o)[last] = v; };
const getProperty = (o, path) => path.split(".").reduce((x, k) => x?.[k], o);
Object.assign(globalThis, {
  Actor, Roll, dnd5e: { utils: { staticID: id => id } },
  game: { user: { id: "gm", isGM: true }, users: [], actors: [], folders: [], macros: [], tables: new Map(), combats: [], modules,
    settings: { register() {}, get: (_, k) => store[k], set: async (_, k, v) => { store[k] = v; } } },
  foundry: {
    utils: { escapeHTML: s => s, randomID: () => "id", isEmpty: o => !Object.keys(o).length, setProperty, getProperty,
      hasProperty: (o, p) => getProperty(o, p) !== undefined, expandObject: o => o },
    applications: { ux: { FormDataExtended: class {} }, api: { DialogV2: {
      input: async () => form, wait: async () => form, confirm: async c => { asked.push(c.content); return confirmed; } } } }
  },
  CONST: { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OBSERVER: 2 }, ACTIVE_EFFECT_SHOW_ICON: { ALWAYS: 2 } },
  ui: { notifications: { info() {}, warn() {}, error: m => assert.fail(m) } },
  ChatMessage: { implementation: { create: async () => {}, getSpeaker: () => ({}) } },
  Folder: { implementation: { create: async d => ({ id: "cartella", ...d }) } },
  document: { addEventListener() {}, removeEventListener() {} },
  fetch: async url => ({ ok: true, text: async () => fs.readFileSync(new URL(`../${url.replace(`modules/${ID}/`, "")}`, import.meta.url), "utf8") }),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on: (name, fn) => { hooks[name] = fn; }, off() {} }
});
Math.clamp ??= (x, lo, hi) => Math.min(Math.max(x, lo), hi);
await import("../scripts/main.mjs");
const api = modules.get(ID).api;
const settle = () => new Promise(resolve => setTimeout(resolve));
const flag = (key, value) => ({ getFlag: (_, k) => (k === key ? value : undefined) });

/* Corruzione: 1d10 psichici per livello guadagnato o perso, solo ai corrotti e solo dal client che ha fatto la modifica. */
const corruption = { id: "c", ...flag("corruption", true) };
for ( const [corrupted, user, from, to, dice] of [[true, "gm", 1, 3, ["2d10"]], [true, "gm", 3, 2, ["1d10"]], [false, "gm", 1, 3, []], [true, "altro", 1, 3, []]] ) {
  rolled.length = 0;
  const actor = new Actor(corrupted ? [corruption] : []);
  const effect = { id: "dnd5eexhaustion", parent: actor, system: { level: from }, getFlag() {} };
  const options = {};
  hooks.preUpdateActiveEffect(effect, { system: { level: to } }, options);
  effect.system.level = to;
  hooks.updateActiveEffect(effect, {}, options, user);
  await settle();
  assert.deepEqual(rolled, dice);
  assert.deepEqual(actor.damage, dice.map(() => ({ value: 7, type: "psychic" })));
}
for ( const hook of ["createActiveEffect", "deleteActiveEffect"] ) {
  rolled.length = 0;
  hooks[hook]({ id: "dnd5eexhaustion", parent: new Actor([corruption]), system: { level: 1 } }, {}, "gm");
  await settle();
  assert.deepEqual(rolled, ["1d10"], hook);
}
// Tiro fallito: prima l'indebolimento, poi la corruzione, così il primo livello non fa danni.
{
  const order = [];
  const exhaustion = { id: "dnd5eexhaustion", getFlag() {}, system: { increase: async n => order.push(`indebolimento ${n}`) } };
  globalThis.ActiveEffect = { implementation: { create: async d => order.push(d.name) } };
  const actor = Object.assign(new Actor([exhaustion]), { rollSavingThrow: async () => [{ total: 14 }] });
  assert.deepEqual(await api.corruptionSave(actor, { dc: 15 }), { success: false, total: 14 });
  assert.deepEqual(order, ["indebolimento 1", "Corruzione da ruidium"]);
  assert.equal((await api.corruptionSave(actor, { dc: 14 })).success, true, "pari alla CD riesce");
}

/* Rivali: la fazione del libro si propone una volta; poi «nessuna» resta. */
for ( const [saved, party, rivals, expected] of [["", "cobalt", "", "consortium"], ["", "consortium", "", "allegiance"], ["", "", "", ""],
  ["", "cobalt", "split", "split"], ["cobalt", "cobalt", "", ""]] ) {
  store.factionMissions = { party: saved, rivals: "", clocks: [] };
  form = { action: "save", form: { party, rivals } };
  await api.promptFactionClocks();
  assert.equal(store.factionMissions.rivals, expected);
}

/* Attiva incontro: solo i token nascosti del piano che il GM sta guardando. */
{
  const revealed = [];
  const token = (id, level, hidden = true, x = 0) => ({ id, name: id, level, hidden, getCenterPoint: () => ({ x, y: 0 }) });
  const scene = { id: "s", tokens: [token("terra", "p1"), token("cantina", "p0"), token("visibile", "p1", false), token("lontano", "p1", true, 5000)],
    async updateEmbeddedDocuments(_, list) { revealed.push(...list.map(u => u._id)); } };
  const stage = { on: (_, fn) => setTimeout(() => fn({ button: 0, getLocalPosition: () => ({ x: 0, y: 0 }) })), off() {} };
  globalThis.canvas = { scene, stage, level: { id: "p1" }, grid: { size: 100 }, tokens: { controlled: [], releaseAll() {} } };
  globalThis.Combat = { implementation: { create: async () => ({ combatants: [] }) } };
  globalThis.TokenDocument = { implementation: { createCombatants: async () => [] } };
  form = { radius: 8, reveal: true };
  await api.promptActivateEncounter();
  assert.deepEqual(revealed, ["terra"]);

  // I rinforzi entrano nel combattimento in corso, anche senza scena (così lo crea il tracker in v14); non in quelli fermi o di altre scene.
  const combat = (id, active, sceneId) => ({ id, active, scene: sceneId ? { id: sceneId } : null, combatants: [] });
  let joined;
  Combat.implementation.create = async () => combat("nuovo", true, "s");
  TokenDocument.implementation.createCombatants = async (_, { combat: c }) => { joined = c.id; return []; };
  for ( const [combats, expected] of [[[combat("fermo", false), combat("altrove", true, "x"), combat("tracker", true)], "tracker"],
    [[combat("scena", true, "s")], "scena"], [[combat("fermo", false), combat("altrove", true, "x")], "nuovo"]] ) {
    game.combats = combats;
    await api.promptActivateEncounter();
    assert.equal(joined, expected);
  }
  game.combats = [];
}

/* Mostri homebrew: rifarli chiede conferma; con un no la scheda resta com'è. */
{
  const [first] = JSON.parse(fs.readFileSync(new URL("../journal/mostri-homebrew.json", import.meta.url), "utf8"));
  const untouchable = name => ({ name, ...flag("homebrew", first.key), update: () => assert.fail("non si tocca") });
  game.actors = [untouchable("Mostro ritoccato"), untouchable("Copia del GM")];
  confirmed = false;
  asked.length = 0;
  assert.equal(await api.importHomebrewActors(), undefined);
  assert.match(asked[0], /Mostro ritoccato/);
  assert.doesNotMatch(asked[0], /Copia del GM/, "si rifà l'originale, non la copia");
}

/* Netherdeep: se la dispensa non si carica, il ricordo salvato si mostra lo stesso. */
{
  foundry.utils.deepClone = structuredClone;
  foundry.utils.objectsEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const { fetch: realFetch, console: { error } } = globalThis;
  const chat = [];
  const warned = [];
  game.journal = [{ getFlag: () => "Remix: blocco 9", pages: [{ ...flag("file", "43-dispensa-ricordi.html"), update: () => assert.fail("senza testo non si scrive") }] }];
  ChatMessage.implementation.create = async d => { chat.push(d.content); };
  ui.notifications.warn = m => { warned.push(m); };
  console.error = () => {};
  globalThis.fetch = async url => (url.includes("43-dispensa") ? { ok: false } : realFetch(url));
  await api.apotheonMemory({ n: 3 });
  Object.assign(globalThis, { fetch: realFetch });
  console.error = error;
  assert.equal(store.netherdeep.seen.length, 1);
  assert.match(chat[0], /Ricordo A/);
  assert.equal(warned.length, 1, "avvisa il GM");
}

/* Macro: le ritirate dal modulo spariscono, quelle del GM restano, e la nuova nasce una volta sola. */
{
  const deleted = [];
  const created = [];
  game.macros = [{ id: "vecchia", ...flag("file", "05-crea-diario-blocco2.js") }, { id: "mia", getFlag() {} }];
  globalThis.Macro = { implementation: { deleteDocuments: async ids => deleted.push(...ids), create: async d => created.push(d.flags[ID].file) } };
  await api.installMacros();
  assert.deepEqual(deleted, ["vecchia"]);
  assert.equal(created.filter(f => f.includes("crea-diario")).length, 1);
}
console.log("ok");
