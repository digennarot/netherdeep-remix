// Self-check della preparazione del capitolo 2 senza Foundry: node test/chapter2.test.mjs
import assert from "node:assert/strict";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
let next = 0;
const list = items => Object.defineProperties(items, {
  get: { value: id => items.find(d => d.id === id) }, size: { get: () => items.length }, contents: { get: () => [...items] }
});
const doc = d => ({ id: `n${next++}`, flags: {}, ...d, getFlag(_, k) { return this.flags[ID]?.[k]; },
  async setFlag(_, k, v) { (this.flags[ID] ??= {})[k] = v; } });
const lists = { Note: "notes", Token: "tokens", Region: "regions", RegionBehavior: "behaviors", Level: "levels" };
const parent = d => doc({
  async updateEmbeddedDocuments(type, all) { for ( const { _id, ...u } of all ) Object.assign(this[lists[type]].get(_id), u); },
  async createEmbeddedDocuments(type, all) {
    const made = all.map(x => type === "Region" ? parent({ ...x, uuid: `uuid-${x.flags[ID].link}`, behaviors: list([]) }) : doc(x));
    this[lists[type]].push(...made);
    return made;
  },
  async deleteEmbeddedDocuments(type, ids) { const all = this[lists[type]]; for ( const id of ids ) all.splice(all.findIndex(d => d.id === id), 1); },
  async update(c) { const v = c[`flags.${ID}.variant`]; if ( v ) this.flags[ID].variant = v; },
  ...d
});
const factory = all => ({ implementation: { create: async d => { const x = doc(d); all.push(x); return x; }, createDocuments: async ds => all.push(...ds.map(doc)) } });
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
const { prepareChapter2 } = modules.get(ID).api;

const actor = (id, d = {}) => actors.push(doc({ id, type: "npc", async getTokenDocument(t) { return { toObject: () => ({ ...t, actorId: id }) }; }, ...d }));
const BANDIT = "OTFjNjg1NzdjZTYx", VROCK = "NmE3MWMzYjEwZWE1", VETERAN = "MDJkZGMyZjc2MGU5", AYO = "NGZiNjRhZmJjODcy", DRAZAGORR = "uVNnMiZjgBPaUWEt";
for ( const id of [BANDIT, VROCK, VETERAN, AYO] ) actor(id);
for ( let i = 0; i < 3; i++ ) actor(`pg${i}`, { type: "character", hasPlayerOwner: true });
const page = (id, file) => doc({ id, flags: { [ID]: { file } } });
journal.push(doc({ flags: { [ID]: { journal: true } }, pages: [page("teoria", "13-strada-per-bazzoxan.html"), page("scheda", "50-scheda-dm-capitolo-2.html")] }));

const map = (key, variants = [], d = {}) => parent({ flags: { [ID]: { map: key, variants: variants.map(name => ({ name, srcs: [] })), variant: variants[0] } },
  _source: { initialLevel: "L0" }, notes: list([doc({ pageId: "teoria" })]), tokens: list([]), regions: list([]), lights: list([]),
  levels: list([{ id: "L0", elevation: { bottom: 0 } }]), ...d });
const station = map("cap2-emerald-loop", ["Giorno", "Notte"]);
const roadside = map("cap2-ciglio-strada", ["Notte: la statua", "Giorno"]);
const road = map("cap2-strada-lunga");
const cliff = map("cap2-scogliera", ["Giorno", "Notte: accampamento", "Notte: cattivo presagio"]);
cliff.flags[ID].variant = "Notte: accampamento";
const yuyo = map("cap2-big-yuyo", [], { levels: list([{ id: "L0", elevation: { bottom: 0 } }, { id: "L1", elevation: { bottom: 10 } }]) });
const closed = map("cap2-altopiano");
closed.flags[ID].locked = true;
const classic = parent({ id: "ZTg0Y2QxYzdiMzNj", tokens: list([
  doc({ actorId: DRAZAGORR, hidden: true, disposition: 0 }), doc({ actorId: DRAZAGORR, hidden: false, disposition: 0 }),
  doc({ id: "NzBlMmViN2VkNGQ0", x: 1890, y: 280, hidden: true, disposition: -1 })]) });
game.scenes = list([station, roadside, road, cliff, yuyo, closed, classic]);

await prepareChapter2();
const count = (scene, id) => scene.tokens.filter(t => t.actorId === id).length;
assert.equal(count(station, VETERAN), 6);
assert.ok(station.tokens.every(t => t.hidden === (t.actorId === AYO)), "stazione: si vede chi c'è di sicuro, i rivali no");
assert.equal(count(roadside, BANDIT), 4, "tre personaggi: quattro banditi");
assert.deepEqual(road.tokens.map(t => [t.hidden, t.delta.system.attributes.hp.value]), [[true, 40]]);
assert.equal(station.notes[0].pageId, "scheda");
assert.equal(closed.notes[0].pageId, "teoria", "scena bloccata: non si tocca");
assert.deepEqual([station, roadside, cliff].map(s => s.getFlag(ID, "variant")), ["Notte", "Giorno", "Notte: accampamento"], "una variante scelta dal GM resta");
assert.deepEqual(yuyo.regions.map(r => r.behaviors[0].type), ["teleportToken", "changeLevel"]);
assert.deepEqual(yuyo.regions[0].behaviors[0].system.destinations, [station.regions[0].uuid]);
assert.deepEqual(classic.tokens.map(t => [t.hidden, t.disposition, t.x]), [[false, 0, undefined], [true, 0, 1400]], "un solo Drazagorr, Irvan neutrale al falò");
assert.deepEqual(items.map(i => i.name), ["Anello di Irvan"], "senza diario niente oggetto");
assert.deepEqual(playlists.map(p => p.name), ["Cap2_REMIX"]);

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
delete station.flags[ID].chapter2;
await prepareChapter2();
assert.deepEqual([count(station, VETERAN), count(roadside, BANDIT), yuyo.regions.length, yuyo.regions[0].behaviors.length, items.length, playlists.length], [6, 4, 2, 1, 1, 1]);
road.tokens.length = 0;
await prepareChapter2();
assert.equal(road.tokens.length, 0);
console.log("ok");
