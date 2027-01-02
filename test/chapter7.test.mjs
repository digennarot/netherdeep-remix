// Self-check della preparazione del capitolo 7 senza Foundry: node test/chapter7.test.mjs
import assert from "node:assert/strict";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
let next = 0;
const list = items => Object.defineProperties(items, {
  get: { value: id => items.find(d => d.id === id) }, size: { get: () => items.length }, contents: { get: () => [...items] }
});
const doc = d => ({ id: `n${next++}`, flags: {}, ...d, toObject() { return { ...this }; }, getFlag(_, k) { return this.flags[ID]?.[k]; },
  async setFlag(_, k, v) { (this.flags[ID] ??= {})[k] = v; } });
const lists = { Note: "notes", Token: "tokens", Region: "regions", RegionBehavior: "behaviors", Wall: "walls", Tile: "tiles" };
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
  create: async d => { const x = doc(d); all.push(x); return x; }, createDocuments: async ds => all.push(...ds.map(({ id, ...d }) => all === actors ? actor(null, d) : doc(d)))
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
await import("../scripts/main.mjs");
const { prepareChapter7 } = modules.get(ID).api;

const TORMENTED = "ZmUxNGM0MGRmMzc0", DISPOSSESSED = "ZTllOTIzZDI5ZDVk", ABSOLVED = "NjU0NDVkMzczNmFh", AYO = "YTEwODQxNmU1YzM1", IRVAN = "ODkwNmQxOWIxNjAw";
for ( const id of [TORMENTED, DISPOSSESSED, ABSOLVED, AYO, IRVAN] ) actors.push(actor(id));
for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true }));
const book = doc({ flags: { [ID]: { journal: true } } });
book.pages = [doc({ id: "scheda", parent: book, name: "Scheda", flags: { [ID]: { file: "55-scheda-dm-capitolo-7.html" } } })];
journal.push(book);
const map = () => parent({ flags: { [ID]: { map: "cap7-cuore" } }, grid: { size: 90 }, _source: {}, levels: list([]), notes: list([]), tokens: list([]) });
const classic = parent({ id: "NTFkNjAxYzBmYzc3", flags: {}, tokens: list([TORMENTED, ABSOLVED, AYO].map(actorId => doc({ actorId, hidden: true, disposition: -1,
  actor: { system: { attributes: { hp: { value: 150 } } }, update: () => assert.fail("la scheda collegata non si tocca") } }))) });
const heart = map();
game.scenes = list([heart, classic]);

await prepareChapter7();
const token = (scene, id) => scene.tokens.find(t => t.actorId === id);
const start = t => t.delta?.system.attributes.hp.value;
assert.ok(heart.tokens.length === 5 && heart.tokens.every(t => t.hidden));
assert.deepEqual([start(token(heart, TORMENTED)), token(heart, TORMENTED).actorLink, start(token(heart, ABSOLVED))], [120, false, undefined], "taratura per tre, solo sul token");
assert.deepEqual(classic.tokens.map(t => t.disposition), [-1, 0, 0], "l'Assolto e i rivali non sono nemici");
assert.equal(heart.notes.at(-1).pageId, "scheda");

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
const size = () => [heart.tokens, heart.notes, items, playlists].map(l => l.length);
const before = size();
delete heart.flags[ID].chapter7;
await prepareChapter7();
assert.deepEqual(size(), before);
heart.tokens.length = 0;
await prepareChapter7();
assert.equal(heart.tokens.length, 0);

// In quattro le forme hanno i punti ferita del libro.
actors.push(actor("pg3", { type: "character", hasPlayerOwner: true }));
const four = map();
game.scenes = list([four]);
await prepareChapter7();
assert.equal(token(four, TORMENTED).delta, undefined);
// L'epilogo cita i Sentinels in ogni finale, anche senza fazioni registrate.
const { readFile } = await import("node:fs/promises");
globalThis.fetch = async () => ({ ok: true, text: () => readFile(new URL("../journal/epiloghi.json", import.meta.url), "utf8") });
Math.clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const store = {};
Object.assign(foundry.utils, { deepClone: structuredClone, objectsEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
Object.assign(game.settings, { get: (_, k) => store[k] ?? {}, set: async (_, k, v) => (store[k] = v) });
ChatMessage.getWhisperRecipients = ChatMessage.implementation.getWhisperRecipients = () => [];
let chat;
ChatMessage.implementation.create = async m => { chat = m.content; };
for ( const outcome of ["killed", "unleashed", "redeemed"] ) {
  foundry.applications = { api: { DialogV2: { input: async () => ({ outcome, attitude: "friendly" }) } } };
  await modules.get(ID).api.promptNetherdeepEpilogue();
  assert.match(chat, /<strong>Sentinels of Memory:<\/strong> [^<]{40,}<\/p>/, outcome);
}
console.log("ok");
