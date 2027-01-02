// Self-check della preparazione del capitolo 6 senza Foundry: node test/chapter6.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { ID, api, list, doc, parent, actor, actors, items, playlists, journal } from "./foundry-mock.mjs";

const { prepareChapter6 } = api;

const MAW = "MTRjMWRjOTk5OWM0", EMBRACE = "MWI4NjkyNGUxMjU2", SCHOLAR = "YjY4ZGM2ZDlhZGZj", COMMONER = "YzNmMzdhZmM3NzZj", SPECTRE = "MmJjODc1NzBkOGY3";
for ( const id of [MAW, EMBRACE, SCHOLAR, COMMONER, SPECTRE] ) actors.push(actor(id));
for ( let i = 0; i < 3; i++ ) actors.push(actor(`pg${i}`, { type: "character", hasPlayerOwner: true }));
const book = doc({ flags: { [ID]: { journal: true } } });
book.pages = [doc({ id: "scheda", parent: book, name: "Scheda", flags: { [ID]: { file: "54-scheda-dm-capitolo-6.html" } } })];
journal.push(book);
// Le pagine del libro da cui il modulo copia il testo dei Frammenti, della lancia e delle pozioni.
for ( const id of ["MzNhNGM1ZjEzYzEz", "YjhlN2MzZDk0MzA3", "NjY2NTRjZTBlYjY1", "NWM0YWY3NjhjYTll", "ZjhiZWI0Y2ZmYzE3", "YzFhZWFhMTc1ODA1", "MzNkODFmNDgzMGMz",
  "NzYzMzQ5ODM5ZWUz", "YzdmMjEwN2FmMWE0", "YTEwYzI0ODU4MWY3", "MWU1YjcxN2Y4NmNl", "MzA4NWE1ODFmZjI3"] ) journal.push(doc({ id, pages: [doc({ type: "text", text: { content: "<p>x</p>" } })] }));

const wall = (c, door = 0) => doc({ c, door, levels: ["L0"] });
const tile = (name, hidden = false) => doc({ hidden, texture: { src: `maps/${name}.webp` } });
const map = (key, d = {}) => parent({ flags: { [ID]: { map: key } }, grid: { size: 120 }, _source: { initialLevel: "L0" },
  levels: list([]), walls: list([]), tiles: list([]), notes: list([]), tokens: list([]), regions: list([]), ...d });
const nether = map("cap6-netherdeep", {
  walls: list([wall([3305, 5140, 3165, 5193]), wall([4430, 3854, 4373, 3868], 2), wall([0, 0, 10, 10])]),
  tiles: list([tile("overlay-120ppi-n10n17-01"), tile("overlay-80x110-120ppi-44-53"), tile("overlay-120ppi-n19n20-01"), tile("secretdoors-80x110-120ppi-44-66"),
    tile("overlay-80x110-120ppi-41-4")])
});
const exit = shapes => list([doc({ shapes, flags: { [ID]: { link: "cap6-ricordo-n2#Uscita dal ricordo" } } })]);
const home = map("cap6-ricordo-n2", { regions: exit([{ x: 1680, y: 2160 }]) });
const village = map("cap6-ricordo-n4");
const house = map("cap6-ricordo-n5", { levels: list([doc({ id: "L0", name: "Pianterreno" }), doc({ id: "L1", name: "Piano di sopra" })]) });
const battle = map("cap6-ricordo-n7", { flags: { [ID]: { map: "cap6-ricordo-n7", locked: true } } });
const all = [nether, home, village, house, battle];
game.scenes = list([...all]);

await prepareChapter6();
const of = (scene, id) => scene.tokens.filter(t => t.actorId === id);
const start = t => t.delta?.system.attributes.hp.value;
assert.deepEqual([of(nether, MAW).length, of(nether, EMBRACE).map(start), of(village, SPECTRE).length], [2, [110, 110], 2], "taratura per tre");
assert.ok(nether.tokens.every(t => t.hidden), "nel Netherdeep è tutto nascosto");
assert.deepEqual(of(nether, SCHOLAR).map(t => [start(t), t.actorLink]), Array(3).fill([0, false]), "gli esploratori sono morti, la scheda no");
const father = actors.find(a => a.name === "Padre di Alyxian");
assert.deepEqual([of(home, father.id).length, of(home, father.id)[0].hidden], [1, false], "i PNG nuovi trovano il loro token");
assert.equal(battle.tokens.length, 0, "ricordo bloccato: non si tocca");

assert.deepEqual(nether.walls.map(w => [w.c, w.door]), [[[4436, 3862, 4373, 3868], 2], [[0, 0, 10, 10], 0],
  [[4396, 3675, 4385, 3798], 2], [[4385, 3798, 4373, 3868], undefined]], "la galleria sotto N7 non blocca più, N16a ha la sua porta");
assert.deepEqual(nether.tiles.map(t => t.hidden), [true, true, false, false, true], "anche il granello di N24a");
// Ogni galleria ha due bocche, e ognuna porta all'altra.
assert.equal(nether.regions.length, 6);
for ( const r of nether.regions ) {
  const [target] = r.behaviors[0].system.destinations;
  assert.equal(target, r.uuid.replace(/-[ab]$/, end => end === "-a" ? "-b" : "-a"));
}
assert.deepEqual([home.regions[0].shapes[0].x, home.regions[0].shapes[0].y], [840, 600], "si arriva nella cameretta");
assert.deepEqual([house.regions[0].levels, house.regions[0].behaviors[0].type], [["L0", "L1"], "changeLevel"]);
assert.ok([nether, home, village, house].every(s => s.notes.at(-1).pageId === "scheda"));

// Interrotto a metà: riparte senza doppioni. Finito: quello che il GM cancella non torna.
const size = () => [...all.flatMap(s => [s.tokens, s.walls, s.regions, s.notes]), actors, items, playlists].map(l => l.length);
const before = size();
delete nether.flags[ID].chapter6;
home.regions[0].shapes = [{ x: 0, y: 0 }];
await prepareChapter6();
assert.deepEqual(size(), before);
assert.equal(home.regions[0].shapes[0].x, 0, "una regione già spostata dal GM resta dov'è");
nether.tokens.length = 0;
await prepareChapter6();
assert.equal(nether.tokens.length, 0);
// Le tile che svelano un segreto si nascondono una volta, anche a capitolo già pronto: mostrata dal GM resta visibile, reimportata torna nascosta.
nether.tiles[4].hidden = false;
nether.tiles.push(tile("overlay-80x110-120ppi-41-4"));
await prepareChapter6();
assert.deepEqual(nether.tiles.map(t => t.hidden), [true, true, false, false, false, true]);
// La scheda linka PNG, oggetti e tracce che il modulo crea davvero, con lo stesso nome.
const html = fs.readFileSync(new URL("../journal/54-scheda-dm-capitolo-6.html", import.meta.url), "utf8");
const names = new Map([...actors, ...items, ...playlists[0].sounds].map(d => [d._id ?? d.id, d.name]));
const links = [...html.matchAll(/(RemixCap6(?:Actor|Items|Audio)(?!00)\d\d)\]\{(?:♪ )?([^}]+)\}/g)];
assert.ok(links.length > 40, `solo ${links.length} link a PNG, oggetti e tracce del capitolo`);
for ( const [, id, label] of links ) assert.ok(names.get(id)?.startsWith(label), `${id}: ${label} / ${names.get(id)}`);
console.log("ok");
