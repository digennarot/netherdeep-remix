// Self-check della preparazione del capitolo 2 senza Foundry: node test/chapter2.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { ID, api, list, doc, parent, actor, actors, items, playlists, journal } from "./foundry-mock.mjs";

const { prepareChapter2 } = api;

const BANDIT = "OTFjNjg1NzdjZTYx", VROCK = "NmE3MWMzYjEwZWE1", VETERAN = "MDJkZGMyZjc2MGU5", AYO = "NGZiNjRhZmJjODcy", DRAZAGORR = "uVNnMiZjgBPaUWEt";
for ( const id of [BANDIT, VROCK, VETERAN, AYO] ) actors.push(actor(id));
for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true }));
const page = (id, file) => doc({ id, flags: { [ID]: { file } } });
journal.push(doc({ flags: { [ID]: { journal: true } }, pages: [page("teoria", "13-strada-per-bazzoxan.html"), page("scheda", "50-scheda-dm-capitolo-2.html")] }));

const map = (key, variants = [], d = {}) => parent({ flags: { [ID]: { map: key, variants: variants.map(name => ({ name, srcs: [] })), variant: variants[0] } },
  _source: { initialLevel: "L0" }, notes: list([doc({ pageId: "teoria" })]), tokens: list([]), regions: list([]), lights: list([]),
  levels: list([{ id: "L0", elevation: { bottom: 0 } }]),
  async update(c) { const v = c[`flags.${ID}.variant`]; if ( v ) this.flags[ID].variant = v; }, ...d });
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

// La scheda linka oggetti e tracce che il modulo crea davvero, con lo stesso nome.
for ( const id of ["MGJhOWU5NTBiMzcz", "NjMxNTJkYmQ3OWNj", "ODBlNjdiMzA5MzRk", "OGY1OTI1OGQ3YjE4"] ) {
  journal.push(doc({ id, pages: [doc({ type: "text", text: { content: "<p>x</p>" } })] }));
}
delete station.flags[ID].chapter2;
await prepareChapter2();
const html = fs.readFileSync(new URL("../journal/50-scheda-dm-capitolo-2.html", import.meta.url), "utf8");
const names = new Map([...items, ...playlists[0].sounds].map(d => [d._id, d.name]));
const links = [...html.matchAll(/(RemixCap2(?:Items|Audio)(?!00)\d\d)\]\{(?:♪ )?([^}]+)\}/g)];
assert.ok(links.length > 15);
for ( const [, id, label] of links ) assert.ok(names.get(id)?.startsWith(label), `${id}: ${label} / ${names.get(id)}`);
console.log("ok");
