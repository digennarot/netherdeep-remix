// Self-check della preparazione del capitolo 4 senza Foundry: node test/chapter4.test.mjs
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
const { prepareChapter4 } = modules.get(ID).api;

const ELEPHANT = "OGJhMzkyYzkzMjMw", STALKER = "ZWVlODYwM2VmZjBi", ASSASSIN = "NjFmNWZiZDE3NGI0", DIGGER = "NmViY2QwZDE3Zjg5", GUARD = "NzcwMjA4NDE1M2Yz";
const KNIGHT = "NWNjNTdjY2M1NzU3", SATZRAK = "cUOKqfWJJBGBMlGi", MONK = "OWE2OWE0ZWUxMTll", STATUE = "M2QyNDk4NGVkZTk1";
for ( const id of [ELEPHANT, STALKER, ASSASSIN, DIGGER, GUARD, KNIGHT, SATZRAK, MONK, STATUE] ) actors.push(actor(id));
for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true }));
const book = doc({ flags: { [ID]: { journal: true } } });
const page = (id, file) => doc({ id, parent: book, name: id, flags: { [ID]: { file } } });
book.pages = [page("contese", "34-contese-di-ankharel.html"), page("scheda", "52-scheda-dm-capitolo-4.html")];
journal.push(book);
const bookEntry = id => { const e = doc({ id }); e.pages = [doc({ id: `${id}-img`, type: "image", parent: e }), doc({ id: `${id}-testo`, type: "text", text: { content: "" }, parent: e })]; return e; };
journal.push(bookEntry("NzRmZjVlZTQxOGY3"));

const floor = (id, name, bottom) => doc({ id, name, elevation: { bottom, top: bottom + 10 } });
const map = (key, size, notes, levels = [floor("L0", "Piano terra", 0)]) => parent({ flags: { [ID]: { map: key } }, grid: { size },
  _source: { initialLevel: "L0" }, levels: list(levels), notes: list(notes.map(doc)), tokens: list([]), regions: list([]) });
const pin = (pageId, x = 60, y = 180) => ({ pageId, x, y });
const bazaar = map("cap4-suncut", 120, [pin("contese", 180), pin("contese", 300)]);
const sigil = map("cap4-sigil", 70, [pin("altro"), { entryId: "OTBkN2RlYWE3ZThl", x: 595, y: 1925 }]);
const hall = map("cap4-relic-hall", 120, []);
const run = map("cap4-lucks-run", 120, [], [floor("L0", "Piano terra", 0), floor("L1", "Primo piano", 10), floor("L2", "Secondo piano", 20)]);
const closed = map("cap4-life-dome", 120, [pin("contese")]);
closed.flags[ID].locked = true;
const hp = value => ({ system: { attributes: { hp: { value } } }, async update(c) { this.system.attributes.hp.value = c["system.attributes.hp.value"]; } });
const classic = parent({ id: "Y2I5YjQ3ZDZkNGNh", tokens: list([
  doc({ id: "NTdiNjIyNTNiMDcy", actorId: ASSASSIN, hidden: true, disposition: -1, actor: hp(78) }),
  doc({ id: "ZmJkOGYwOGIyNmU3", actorId: DIGGER, hidden: true, disposition: -1 }),
  doc({ id: "ord", actorId: KNIGHT, hidden: true, disposition: -1 }),
  doc({ id: "amico", actorId: KNIGHT, hidden: true, disposition: 1 })]) });
const played = parent({ id: "ZTViOTQyMDY0YjA3", tokens: list([
  doc({ id: "pg", actorId: "pg0", disposition: 1, actor: { hasPlayerOwner: true } }), doc({ id: "g", actorId: GUARD, disposition: -1 })]) });
game.scenes = list([bazaar, sigil, hall, run, closed, classic, played]);

await prepareChapter4();
const of = (scene, id) => scene.tokens.filter(t => t.actorId === id);
const start = t => t.delta?.system.attributes.hp.value;
assert.deepEqual([of(bazaar, ELEPHANT).map(start), of(sigil, ASSASSIN).map(start), of(sigil, DIGGER).length], [[undefined, undefined, 46], [60], 1], "taratura per tre");
assert.deepEqual(of(bazaar, SATZRAK).map(t => [start(t), t.actorLink, t.hidden]), [[45, false, false]], "i punti ferita ridotti restano sul token");
assert.deepEqual(of(sigil, STATUE).map(t => [t.width, t.y]), Array(3).fill([[2, 700], [2, 1190]]).flat(), "statue Grandi, dentro i muri");
assert.ok(of(sigil, KNIGHT).every(t => (t.name === "Hand of Ord") && t.hidden && (t.disposition === 0)));
assert.deepEqual(of(run, GUARD).map(t => [t.level, t.elevation]), [...Array(4).fill(["L0", undefined]), ...Array(4).fill(["L2", 20])], "guardie al piano del caveau");
assert.deepEqual(run.regions.map(r => [r.levels, r.behaviors[0].type]), [[["L0", "L1"], "changeLevel"], [["L1", "L2"], "changeLevel"]]);
assert.deepEqual([sigil, hall].map(s => s.regions[0].behaviors[0].system.destinations), [["chapter4-vault"], ["chapter4-hall"]]);
assert.deepEqual(bazaar.notes.map(n => n.pageId), ["contese", "scheda", "NzRmZjVlZTQxOGY3-testo"], "il pin doppio apre la scheda, quello del libro la pagina di testo");
assert.deepEqual([sigil.notes[1].x, sigil.notes[1].y, sigil.notes.at(-1).pageId], [3815, 1295, "scheda"]);
assert.deepEqual([closed.tokens.length, closed.notes[0].pageId], [0, "contese"], "scena bloccata: non si tocca");
assert.deepEqual(classic.tokens.map(t => [t.id, t.disposition]), [["NTdiNjIyNTNiMDcy", -1], ["ord", 0], ["amico", 1]]);
assert.equal(classic.tokens[0].actor.system.attributes.hp.value, 60);
assert.equal(played.tokens.get("g").disposition, -1, "ci sono i personaggi: non si tocca");

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
const size = () => [bazaar, sigil, hall, run].flatMap(s => [s.tokens, s.regions, s.notes]).concat([actors, items, playlists]).map(l => l.length);
const before = size();
delete bazaar.flags[ID].chapter4;
await prepareChapter4();
assert.deepEqual(size(), before);
run.tokens.length = 0;
await prepareChapter4();
assert.equal(run.tokens.length, 0);
console.log("ok");
