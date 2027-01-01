// Self-check della preparazione del capitolo 1 senza Foundry: node test/chapter1.test.mjs
import assert from "node:assert/strict";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
let next = 0;
const doc = d => ({ id: `n${next++}`, flags: {}, ...d, getFlag(_, k) { return this.flags[ID]?.[k]; },
  async setFlag(_, k, v) { (this.flags[ID] ??= {})[k] = v; }, toObject() { return structuredClone({ name: this.name, flags: this.flags, prototypeToken: {} }); } });
const factory = list => ({ implementation: {
  create: async d => { const x = doc(d); list.push(x); return x; },
  createDocuments: async ds => list.push(...ds.map(doc))
} });
const world = list => Object.assign(list, { get: id => list.find(d => d.id === id) });
const folders = world([]), actors = world([]), items = world([]), playlists = world([]), journal = world([]);
Object.assign(globalThis, {
  game: { user: { isGM: true }, users: [], settings: { register() {} }, modules, folders, actors, items, playlists, journal },
  foundry: { utils: { escapeHTML: s => s } }, CONST: { PLAYLIST_MODES: { DISABLED: -1 } },
  ui: { notifications: { warn: m => assert.fail(m) } },
  fetch: async () => ({ ok: true }),
  ChatMessage: { implementation: { create: async () => {} } },
  Folder: factory(folders), Actor: factory(actors), Item: factory(items), Playlist: factory(playlists),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
const { prepareChapter1 } = modules.get(ID).api;

const SHARK = "ODc4ODU5NDdlNTBh";
const hp = [];
for ( const id of [SHARK, "ZWVlZjUzZjc1MjVi", "ODVmNTllYzNlMjhm", "YzNmMzdhZmM3NzZj"] ) actors.push(Object.assign(doc({ id, name: id, type: "npc", items: [] }), {
  async update(c) { hp.push(c["system.attributes.hp.value"]); },
  async getTokenDocument(d) { return { toObject: () => ({ ...d, actorId: id }) }; }
}));
for ( let i = 0; i < 3; i++ ) actors.push(doc({ type: "character", hasPlayerOwner: true }));
journal.push(doc({ id: "ZjZjNDNkOTZjNGUw", pages: [{ type: "text", text: { content: "<h4>Medaglia</h4><p>Effetto.</p><section class=\"secret\"><p>Note</p></section>" } }] }));

const pin = (area, x, y) => doc({ x, y, flags: { [ID]: { area } } });
const scene = doc({ _source: { initialLevel: "L" }, regions: [], tokens: [], notes: [pin("E5", 3180, 3060), pin("E9", 3180, 1740), pin("E6", 1, 1)],
  async updateEmbeddedDocuments(type, list) { for ( const u of list ) Object.assign(this.notes.find(n => n.id === u._id), u); },
  async createEmbeddedDocuments(type, list) { this.tokens.push(...list.map(t => doc({ ...t, actor: actors.get(t.actorId) }))); } });
const old = doc({ tokens: [doc({ hidden: false })], async updateEmbeddedDocuments(_, list) { this.tokens[0].hidden = list[0].hidden; } });
game.scenes = new Map([["5yP2U4UK5wegbdr5", scene], ["MGIxNjhiNDE3ZDc4", old]]);

scene.flags = { [ID]: { locked: true } };
await prepareChapter1();
assert.equal(scene.tokens.length, 0, "scena bloccata: non si tocca");
scene.flags = {};
await prepareChapter1();
assert.deepEqual(scene.notes.map(n => n.y), [1740, 3060, 1], "E5 ed E9 si scambiano, un pin spostato dal GM resta");
assert.deepEqual(scene.tokens.map(t => [t.actorId, t.width, t.hidden]), [[SHARK, 3, true], ["ZWVlZjUzZjc1MjVi", 2, true]]);
assert.deepEqual(hp, [55], "tre personaggi: squalo a 55");
assert.equal(old.tokens[0].hidden, true);
assert.equal(actors.filter(a => a.flags[ID]?.chapter1).length, 5, "solo i PNG con l'attore di base");
assert.equal(items.find(i => i.name === "Medaglia del pasticcio di carne").system.description.value, "<p>Effetto.</p>");
assert.deepEqual(items.map(i => i.name), ["Medaglia del pasticcio di carne", "Occhio di Smeraldo"], "senza diario niente oggetto");
assert.equal(playlists.length, 1);

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
scene.flags = {};
await prepareChapter1();
assert.equal(scene.tokens.length, 2);
assert.equal(items.length, 2);
assert.equal(playlists.length, 1);
scene.tokens.length = 0;
await prepareChapter1();
assert.equal(scene.tokens.length, 0);
console.log("ok");
