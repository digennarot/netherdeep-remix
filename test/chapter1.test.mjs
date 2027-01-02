// Self-check della preparazione del capitolo 1 senza Foundry: node test/chapter1.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { ID, api, doc, actors, items, playlists, journal } from "./foundry-mock.mjs";

const { prepareChapter1 } = api;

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

// La scheda: entra nei pin del festival e nella guida una volta sola, e linka documenti che il modulo crea davvero.
{
  const page = (id, file) => doc({ id, uuid: `JournalEntry.B.JournalEntryPage.${id}`, name: id, flags: { [ID]: { file } } });
  journal.push(doc({ id: "B", flags: { [ID]: { journal: "Remix: blocco 2" } },
    pages: [page("teoria", "07-festival-del-merito.html"), page("scheda", "56-scheda-dm-capitolo-1.html")] }));
  const guide = { name: "Capitolo 1", text: { content: "<h2>Prima il remix</h2><ol><li>A</li></ol><ol></ol>" }, async update(c) { this.text.content = c["text.content"]; } };
  journal.push(doc({ id: "RemixGuidaDM0001", pages: [guide] }));
  game.folders.push(doc({ id: "NWJjMDNmMzkwYzg5", name: "Capitolo 1" }));
  for ( const id of ["ZDc0YjJhMDM5NDY5", "YTRjZTI0YWIzZWQy"] ) actors.push(doc({ id, name: id, type: "npc", items: [] }));
  const source = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  for ( const [, entry] of source.slice(source.indexOf("const CHAPTER1_ITEMS"), source.indexOf("const EMBER_AUDIO")).matchAll(/"(\w{16})"/g) ) {
    if ( !journal.get(entry) ) journal.push(doc({ id: entry, pages: [{ type: "text", text: { content: "<p>Effetto.</p>" } }] }));
  }
  const fest = doc({ flags: { [ID]: { map: "cap1-ifolon" } }, notes: [doc({ pageId: "teoria" }), doc({ pageId: "altro" })],
    async updateEmbeddedDocuments(_, l) { for ( const u of l ) this.notes.find(n => n.id === u._id).pageId = u.pageId; } });
  scene.flags = {};
  game.scenes = Object.assign([scene, old, fest], { get: id => ({ "5yP2U4UK5wegbdr5": scene, MGIxNjhiNDE3ZDc4: old })[id] });
  for ( const all of [actors, items, playlists] ) for ( let i = all.length; i--; ) if ( all[i].flags[ID]?.chapter1 ) all.splice(i, 1);
  await prepareChapter1();
  assert.deepEqual(fest.notes.map(n => n.pageId), ["scheda", "altro"]);
  assert.equal(guide.text.content.match(/scheda\]/g).length, 1);
  scene.flags = {};
  await prepareChapter1();
  assert.equal(guide.text.content.match(/scheda\]/g).length, 1, "la guida non si riscrive due volte");

  const html = fs.readFileSync(new URL("../journal/56-scheda-dm-capitolo-1.html", import.meta.url), "utf8");
  const names = new Map([...actors, ...items, ...playlists[0].sounds].filter(d => d._id).map(d => [d._id, d.name]));
  const links = [...html.matchAll(/(RemixCap1(?:Actor|Items|Audio)(?!00)\d\d)\]\{(?:♪ )?([^}]+)\}/g)];
  assert.ok(links.length > 30);
  for ( const [, id, label] of links ) assert.ok(names.get(id)?.startsWith(label), `${id}: ${label} / ${names.get(id)}`);
  assert.equal(playlists[0]._id, "RemixCap1Audio00");
}

// Token di partenza: taglia, rivali neutrali e volti si correggono una volta; quello che il GM rimette com'era resta.
{
  const ORC = "ZTE5ZWZhY2FlNjI1", AYO = "NGZiNjRhZmJjODcy";
  globalThis.CONFIG = { DND5E: { actorSizes: { med: { token: 1 }, huge: { token: 3 } } } };
  Actor.implementation.updateDocuments = async all => { for ( const { _id, ...u } of all ) {
    const a = actors.get(_id);
    for ( const [k, v] of Object.entries(u) ) k.split(".").reduce((o, p, i, path) => (i === path.length - 1 ? (o[p] = v) : (o[p] ??= {})), a);
  } return all; };
  const token = (disposition = -1, src = "t.webp") => ({ width: 1, height: 1, disposition, texture: { src } });
  for ( const a of actors ) Object.assign(a, { system: { traits: { size: "med" } }, img: a.img ?? "prete.webp", prototypeToken: a.prototypeToken ?? token() });
  actors.get(SHARK).system.traits.size = "huge";
  actors.push(doc({ id: ORC, type: "npc", img: "orco.webp", system: { traits: {} }, prototypeToken: token(-1, "orco-token.webp") }),
    doc({ id: AYO, type: "npc", img: "ayo.webp", system: { traits: {} }, prototypeToken: token() }),
    doc({ id: "pg-grande", type: "character", system: { traits: { size: "huge" } }, prototypeToken: token(1) }));
  const ushru = actors.find(a => a.flags[ID]?.chapter1 === "Anziano Ushru"), ixti = actors.find(a => a.flags[ID]?.chapter1 === "Madama Ixti");
  const state = () => [actors.get(SHARK).prototypeToken.width, actors.get(AYO).prototypeToken.disposition, ushru.img, ushru.prototypeToken.texture.src, ixti.img];
  await api.fixTokens();
  assert.deepEqual(state(), [3, 0, "orco.webp", "orco-token.webp", "prete.webp"]);
  assert.deepEqual([actors.get("pg-grande").prototypeToken.width, actors.get(ORC).prototypeToken.disposition], [1, -1], "personaggi e altri PNG non si toccano");
  assert.deepEqual(ushru.flags[ID].tokenFixed, ["face"]);
  actors.get(SHARK).prototypeToken.width = 1;
  actors.get(AYO).prototypeToken.disposition = -1;
  ushru.img = "prete.webp";
  await api.fixTokens();
  assert.deepEqual(state().slice(0, 3), [1, -1, "prete.webp"], "le scelte del GM restano");
}
console.log("ok");
