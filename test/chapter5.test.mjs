// Self-check della preparazione del capitolo 5 senza Foundry: node test/chapter5.test.mjs
import assert from "node:assert/strict";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
let next = 0;
const list = items => Object.defineProperties(items, {
  get: { value: id => items.find(d => d.id === id) }, size: { get: () => items.length }, contents: { get: () => [...items] }
});
const doc = d => ({ id: `n${next++}`, flags: {}, ...d, toObject() { return { ...this }; }, getFlag(_, k) { return this.flags[ID]?.[k]; },
  async setFlag(_, k, v) { (this.flags[ID] ??= {})[k] = v; } });
const lists = { Note: "notes", Token: "tokens", Region: "regions", RegionBehavior: "behaviors", Wall: "walls" };
const parent = d => doc({
  async updateEmbeddedDocuments(type, all) { for ( const { _id, ...u } of all ) Object.assign(this[lists[type]].get(_id), u); },
  async createEmbeddedDocuments(type, all) {
    const made = all.map(x => type === "Region" ? parent({ ...x, uuid: x.flags[ID].link, behaviors: list([]) }) : doc(x));
    this[lists[type]].push(...made);
    return made;
  },
  async deleteEmbeddedDocuments(type, ids) { const all = this[lists[type]]; for ( const id of ids ) all.splice(all.findIndex(d => d.id === id), 1); },
  async update({ folder }) { this.folder = { id: folder, name: "spostata" }; },
  ...d
});
const factory = all => ({ implementation: {
  create: async d => { const x = doc(d); all.push(x); return x; }, createDocuments: async ds => all.push(...ds.map(d => all === actors ? actor(null, d) : doc(d)))
} });
const actor = (id, d = {}) => doc({ type: "npc", ...d, ...(id && { id }),
  async getTokenDocument(t) { return { toObject: () => ({ ...t, actorId: this.id }) }; } });
const folders = list([]), actors = list([]), items = list([]), playlists = list([]), journal = list([]);
Object.assign(globalThis, {
  game: { user: { isGM: true }, users: [], settings: { register() {} }, modules, folders, actors, items, playlists, journal },
  foundry: { utils: { escapeHTML: s => s } },
  CONST: { PLAYLIST_MODES: { DISABLED: -1 }, REGION_VISIBILITY: { GAMEMASTER: 1 }, TOKEN_DISPOSITIONS: { HOSTILE: -1 } },
  ui: { notifications: { info() {}, warn: m => assert.fail(m) } },
  fetch: async () => ({ ok: true }),
  ChatMessage: { implementation: { create: async () => {} } },
  Folder: factory(folders), Actor: factory(actors), Item: factory(items), Playlist: factory(playlists),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
let ready;
Hooks.once = (name, fn) => { if ( name === "init" ) fn(); else ready = fn; };
await import("../scripts/main.mjs");
const { prepareChapter5, importMapScenes } = modules.get(ID).api;

const MAW = "MTRjMWRjOTk5OWM0", EMBRACE = "MWI4NjkyNGUxMjU2", CRESCENT = "KVf8BF30Pdz0BnGP", INSIGHT = "ZDc5MWQ1OTU3YzA0", ABOLETH = "Y2E5NmNlM2I5ZDIw";
for ( const id of [MAW, EMBRACE, CRESCENT, INSIGHT, ABOLETH] ) actors.push(actor(id));
const addParty = () => { for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true })); };
const book = doc({ flags: { [ID]: { journal: true } } });
book.pages = [doc({ id: "scheda", parent: book, name: "Scheda", flags: { [ID]: { file: "53-scheda-dm-capitolo-5.html" } } })];
journal.push(book);

const floor = (id, name, bottom) => doc({ id, name, elevation: { bottom, top: bottom + 10 } });
const wall = (c, door = 0) => doc({ c, door, levels: ["L0"] });
const city = parent({ flags: { [ID]: { map: "cap5-cael" } }, grid: { size: 60 }, _source: { initialLevel: "L0" },
  levels: list([floor("L-1", "M15 · Sotterraneo", -10), floor("L0", "Città", 0), floor("L1", "M3 · Primo piano", 10)]),
  walls: list([wall([1254, 4620, 1806, 4620]), wall([1806, 4620, 1800, 4434]), wall([2454, 5172, 2874, 5172]), wall([2604, 4368, 2736, 4368], 1)]),
  notes: list([doc({ x: 90, y: 90 }), doc({ x: 150, y: 90 })]), tokens: list([]), regions: list([]) });
const hp = value => ({ system: { attributes: { hp: { value } } }, async update(c) { this.system.attributes.hp.value = c["system.attributes.hp.value"]; } });
const classic = parent({ id: "MGIxNDFkMjY1YWIw", tokens: list([
  doc({ id: "ZDc2OWNkZGYzNGI5", actorId: MAW, hidden: true, disposition: -1 }),
  doc({ id: "Mjc1ZjBkOGZlYTFl", actorId: EMBRACE, hidden: false, disposition: -1, actor: hp(147) }),
  doc({ id: "insight", actorId: INSIGHT, hidden: false, disposition: -1 })]) });
game.scenes = list([city, classic]);

// Avvio senza personaggi assegnati: il capitolo aspetta, o resterebbe tarato per quattro.
const { error } = console;
console.error = () => {};
Object.assign(ui.notifications, { error() {} });
game.users.activeGM = game.user;
await ready();
assert.deepEqual([city.flags[ID].chapter5, city.tokens.length], [undefined, 0]);
addParty();
await ready();
console.error = error;
assert.equal(city.flags[ID].chapter5, true);
const of = id => city.tokens.filter(t => t.actorId === id);
const start = t => t.delta?.system.attributes.hp.value;
assert.deepEqual([of(MAW).length, start(of(EMBRACE)[0]), start(of(CRESCENT)[0]), of(CRESCENT)[0].actorLink], [2, 110, 71, false], "taratura per tre");
assert.deepEqual([of(INSIGHT)[0].hidden, of(ABOLETH)[0].hidden], [false, true], "si vede solo chi è di casa");
// Ogni muro diventa muro, porta, muro: stessi estremi, nessun buco.
const at = name => city.walls.filter(w => w.flags[ID]?.chapter5 === name).map(w => [w.c, w.door, w.ds]);
assert.deepEqual(at("M9 · Arco del tempio"), [[[2613, 5172, 2733, 5172], 1, 2], [[2733, 5172, 2874, 5172], undefined, undefined]]);
assert.deepEqual(city.walls.slice(0, 4).map(w => [w.c, w.door]), [[[1254, 4620, 1620, 4620], 0], [[1806, 4620, 1804, 4560], 0], [[2454, 5172, 2613, 5172], 0], [[2604, 4368, 2736, 4368], 0]]);
assert.ok(city.walls.slice(4).every(w => w.flags[ID].map && (w.levels[0] === "L0")), "un reimport delle mappe le rifà da capo");
assert.deepEqual(city.regions.map(r => [r.levels, r.behaviors[0].type, r.behaviors[0].disabled]), [[["L0", "L1"], "changeLevel", false], [["L-1", "L0"], "changeLevel", true]], "la botola è spenta");
assert.deepEqual([city.notes.at(-1).pageId, city.notes.at(-1).x, city.notes.at(-1).y], ["scheda", 210, 90]);
assert.deepEqual(classic.tokens.map(t => [t.id, t.disposition]), [["Mjc1ZjBkOGZlYTFl", -1], ["insight", 0]]);
assert.equal(classic.tokens[0].actor.system.attributes.hp.value, 110);

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
const size = () => [city.tokens, city.walls, city.regions, city.notes, actors, items, playlists].map(l => l.length);
const before = size();
delete city.flags[ID].chapter5;
await prepareChapter5();
assert.deepEqual(size(), before);
city.tokens.length = 0;
await prepareChapter5();
assert.equal(city.tokens.length, 0);

// Reimportare le mappe rifà i muri da capo: il capitolo si prepara di nuovo e le porte tornano.
{
  const original = [[1254, 4620, 1806, 4620], [1806, 4620, 1800, 4434], [2454, 5172, 2874, 5172]];
  Object.assign(city, {
    async unsetFlag(_, k) { delete this.flags[ID][k]; },
    async update({ flags }) { Object.assign(this.flags[ID], flags?.[ID]); },
    getEmbeddedCollection(type) { return this[lists[type]] ?? []; }
  });
  for ( const w of city.walls ) (w.flags[ID] ??= {}).map = true;
  Object.assign(foundry, { documents: { JournalEntryPage: { slugifyHeading: s => s } }, applications: { api: { DialogV2: { confirm: async () => true } } } });
  Object.assign(CONST, { GRID_TYPES: { SQUARE: 1 }, FOG_EXPLORATION_MODES: { DISABLED: 0, SHARED: 2 } });
  Object.assign(globalThis, { DOMParser: class {} });
  ui.notifications.warn = () => {};
  game.world = { id: "test" };
  const level = (name, bottom, walls = []) => ({ name, elevation: { bottom, top: bottom + 10 }, src: "x.webp", walls, lights: [] });
  const catalog = { folder: "Capitolo 5", scenes: [{ key: "cap5-cael", name: "Cael", heading: "x", width: 1, height: 1, grid: {}, vision: true, pins: [],
    levels: [level("M15 · Sotterraneo", -10), level("Città", 0, original.map(c => ({ c }))), level("M3 · Primo piano", 10)] }] };
  globalThis.fetch = async () => ({ ok: true, json: async () => catalog });
  const { updateEmbeddedDocuments } = city;
  city.updateEmbeddedDocuments = async function(type, all) { if ( type !== "Level" ) return updateEmbeddedDocuments.call(this, type, all); };
  await importMapScenes(5);
  assert.equal(at("M9 · Arco del tempio").length, 2, "le porte tornano dopo un reimport");
  assert.equal(city.flags[ID].chapter5, true);
  assert.equal(city.walls.length, 9);
  city.tokens.length = 0;
}
city.flags[ID] = { map: "cap5-cael", locked: true };
await prepareChapter5();
assert.equal(city.tokens.length, 0, "scena bloccata: non si tocca");
console.log("ok");
