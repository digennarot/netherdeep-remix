// Self-check senza Foundry dello stato della campagna (Cael Morrow, fazioni, ricordi): node test/campaign-state.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
const store = {};
let form = null;
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
class Roll {
  constructor(formula) { this.formula = formula; }
  // Sempre 6: nessun incontro e nessun pericolo.
  async evaluate() {
    const n = Number(this.formula.split("d")[0]);
    return Object.assign(this, { total: 6 * n, dice: [{ results: Array.from({ length: n }, () => ({ result: 6 })) }] });
  }
}
Object.assign(globalThis, {
  Roll,
  game: { user: { isGM: true }, users: [], actors: new Map(), journal: [], tables: new Map(), modules,
    settings: { register() {}, get: (_, k) => store[k], set: async (_, k, v) => { store[k] = structuredClone(v); } } },
  foundry: { utils: { escapeHTML: s => s, isEmpty: o => !Object.keys(o).length, deepClone: structuredClone,
    objectsEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    expandObject: o => o },
  applications: { ux: {}, api: { DialogV2: { wait: async () => (typeof form === "function" ? form() : form) } } } },
  ui: { notifications: { info() {}, warn() {}, error: m => assert.fail(m) } },
  ChatMessage: { implementation: { create: async () => {} } },
  fetch: async url => ({ ok: true, text: async () => read(url.replace(`modules/${ID}/`, "")) }),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
Math.clamp ??= (x, lo, hi) => Math.min(Math.max(x, lo), hi);
await import("../scripts/main.mjs");
const { caelTravel, promptCaelControl, factionTurn, apotheonMemory, promptMemoryState, checkMemoryOrder } = modules.get(ID).api;

/* Cael Morrow: chi si perde segue un altro percorso sommerso, oppure gira in tondo per un'ora. */
for ( const [node, to, outcome, dest, hours] of [["M9", "P5", "success", "P5", 1], ["M9", "P5", "fail", "M11", 1],
  ["M1", "M6", "fail", "M1", 1], ["P12", "P11", "fail", "P2", 2]] ) {
  store.caelMorrow = { party: { node, hours: 5, visited: [node] } };
  await caelTravel({ to, outcome });
  const { party } = store.caelMorrow;
  assert.deepEqual([party.node, party.hours, party.visited], [dest, 5 + hours, [...new Set([node, dest])]], `${node} → ${to}, ${outcome}`);
}

/* «Fazioni e allerta» non è modale: salvare applica solo ciò che il GM ha cambiato, non annulla un viaggio fatto nel frattempo. */
{
  const map = JSON.parse(read("journal/cael-morrow.json"));
  const key = p => `${p.a}|${p.b}`;
  const hidden = map.paths.find(p => p.hidden);
  const shown = { partyNode: "M9", partyHours: 5, alert: "0", found: {},
    control: Object.fromEntries(map.nodes.map(n => [n.id, n.control])),
    known: Object.fromEntries(map.nodes.map(n => [n.id, Object.fromEntries(n.known.map(k => [k, true]))])),
    path: Object.fromEntries(map.paths.map(p => [key(p), p.type])) };
  const save = async (changes, meanwhile = async () => {}) => {
    store.caelMorrow = { party: { node: "M9", hours: 5, visited: ["M9"] } };
    form = async () => { await meanwhile(); return { action: "save", form: { ...shown, ...changes } }; };
    await promptCaelControl();
    return store.caelMorrow;
  };
  const travel = () => caelTravel({ to: "P5" });
  const kept = await save({ alert: "2" }, travel);
  assert.deepEqual([kept.alert, kept.party.node, kept.party.hours, kept.party.visited, kept.nodes, kept.paths], [2, "P5", 6, ["M9", "P5"], {}, {}]);
  const moved = await save({ partyNode: "M1", control: { ...shown.control, M9: "" }, found: { [key(hidden)]: true } }, travel);
  assert.deepEqual([moved.party.node, moved.party.hours, moved.party.discovered], ["M1", 6, [key(hidden)]]);
  assert.equal(moved.nodes.M9?.control ?? map.nodes.find(n => n.id === "M9").control, "");
}

/* Fazioni: uno spicchio per turno; gli orologi pieni e quelli dell'altro luogo restano fermi. */
{
  const away = JSON.parse(read("journal/contese.json")).find(c => c.place === "cael").id;
  const clock = (id, owner, value, contest = "") => ({ id, name: id, owner, size: 4, value, contest });
  store.factionMissions = { clocks: [clock("pieno", "cobalt", 4), clock("quasi", "cobalt", 3), clock("altrove", "consortium", 1, away)] };
  const values = () => store.factionMissions.clocks.map(c => c.value);
  const { random } = Math;
  Math.random = () => 0; // sempre il primo orologio aperto
  assert.deepEqual((await factionTurn()).map(c => c.id), ["quasi"]);
  assert.deepEqual(values(), [4, 4, 1]);
  assert.deepEqual(await factionTurn(), [], "un orologio pieno non si riempie di nuovo");
  assert.deepEqual(values(), [4, 4, 1]);
  Math.random = random;
}

/* Ricordi: la lettera di una visione tolta non torna in giro, e l'ordine si controlla sui numeri veri. */
await apotheonMemory({ n: 3 });
await apotheonMemory({ n: 7 });
form = { action: "save", form: { v3: "seen", v7: "" } };
await promptMemoryState();
await apotheonMemory({ n: 9 });
const { seen } = store.netherdeep;
assert.deepEqual(seen.map(s => [s.n, s.letter]), [[3, "A"], [9, "C"]]);
assert.equal(checkMemoryOrder(seen, "A, poi C").solved, true);
assert.deepEqual([checkMemoryOrder(seen, "C A").solved, checkMemoryOrder(seen, "C A").inOrder], [false, 1]);
console.log("ok");
