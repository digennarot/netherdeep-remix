// Self-check della preparazione del capitolo 3 senza Foundry: node test/chapter3.test.mjs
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
await import("../scripts/main.mjs");
const { prepareChapter3 } = modules.get(ID).api;

const MOUTHER = "ZGZhZGViYjIxYTk4", SPIDER = "ZjUwYmExZTUwYzIx", ORC = "YjNhM2RjYjFkYzM4", VETERAN = "MDJkZGMyZjc2MGU5", PRIEST = "ODVmNTllYzNlMjhm", MANES = "MTAxMmE3MTZlNzcx";
for ( const id of [MOUTHER, SPIDER, ORC, VETERAN, PRIEST, MANES] ) actors.push(actor(id));
for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true }));
const book = doc({ flags: { [ID]: { journal: true } } });
const page = (id, file) => doc({ id, parent: book, name: id, flags: { [ID]: { file } } });
book.pages = [page("indizi", "15-indizi-verso-bazzoxan.html"), page("scheda", "51-scheda-dm-capitolo-3.html")];
journal.push(book);

const map = (key, folder = { id: "F3", name: "Capitolo 3: Bazzoxan" }) => parent({ flags: { [ID]: { map: key } }, folder, _source: { initialLevel: "L0" },
  notes: list([doc({ pageId: "indizi" })]), tokens: list([]), regions: list([]), walls: list([]) });
const rise = map("cap3-rise");
rise.notes[0].pageId = "altro";
const infirmary = map("cap3-infermeria");
const ruins = map("cap2-ruins-of-sorrow", { id: "F2", name: "Capitolo 2: La partenza" });
const closed = map("cap3-wall");
closed.flags[ID].locked = true;
const orc = { system: { attributes: { hp: { value: 93 } } }, async update(c) { this.system.attributes.hp.value = c["system.attributes.hp.value"]; } };
const classic = parent({ id: "YjBjZjVkMTJmNGU4", tokens: list([
  doc({ id: "ZjNmYmJlZTc0NzA2", actorId: MOUTHER, hidden: true, disposition: -1 }),
  doc({ id: "YjFlODE2M2M4N2Vi", actorId: SPIDER, hidden: false, disposition: -1 }),
  doc({ id: "OTNjY2ZjYzgxNDYw", actorId: ORC, hidden: true, disposition: -1, actor: orc }),
  doc({ id: "vet", actorId: VETERAN, hidden: false, disposition: -1 })]) });
game.scenes = list([rise, infirmary, ruins, closed, classic]);

await prepareChapter3();
const count = (scene, id) => scene.tokens.filter(t => t.actorId === id).length;
assert.deepEqual([count(rise, MOUTHER), count(rise, SPIDER), count(ruins, MANES)], [2, 0, 4], "taratura per tre");
assert.deepEqual(rise.tokens.filter(t => t.actorId === ORC).map(t => t.delta?.system.attributes.hp.value), [46, undefined]);
assert.deepEqual(rise.walls.map(w => w.door), [2, 1]);
const passage = Object.fromEntries(rise.regions.filter(r => r.behaviors.size).map(r => [r.uuid, [r.behaviors[0].system.destinations[0], r.behaviors[0].disabled]]));
assert.deepEqual(passage["chapter3-R12-statua"], ["chapter3-R16", true], "verso R16 si passa solo se il GM accende");
assert.deepEqual(passage["chapter3-R10"], ["chapter3-R12-sotto", false]);
assert.ok(!passage["chapter3-R12-sotto"], "dal buco non si risale");
const bautha = actors.find(a => a.name === "Bautha Dyrr");
assert.ok(infirmary.tokens.some(t => (t.actorId === bautha.id) && !t.hidden), "il token usa il PNG appena creato");
assert.deepEqual([infirmary.notes[0].pageId, closed.notes[0].pageId, rise.notes.at(-1).pageId], ["scheda", "indizi", "scheda"]);
assert.equal(infirmary.notes[0].entryId, book.id, "la scheda sta in un altro diario");
assert.equal(closed.tokens.length, 0, "scena bloccata: non si tocca");
assert.equal(ruins.folder.id, "F3");
assert.deepEqual(classic.tokens.map(t => [t.id, t.disposition]), [["YjFlODE2M2M4N2Vi", -1], ["OTNjY2ZjYzgxNDYw", -1], ["vet", 0]], "via solo i token nascosti");
assert.equal(orc.system.attributes.hp.value, 46);

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
const size = () => [rise.tokens, rise.walls, rise.regions, rise.notes, infirmary.tokens, actors, items, playlists].map(l => l.length);
const before = size();
delete rise.flags[ID].chapter3;
await prepareChapter3();
assert.deepEqual(size(), before);
ruins.tokens.length = 0;
await prepareChapter3();
assert.equal(ruins.tokens.length, 0);
console.log("ok");
