// Self-check della preparazione del capitolo 3 senza Foundry: node test/chapter3.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { ID, api, list, doc, parent, actor, actors, items, playlists, journal } from "./foundry-mock.mjs";

const { prepareChapter3 } = api;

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
// La scheda linka PNG, oggetti e tracce che il modulo crea davvero, con lo stesso nome.
for ( const id of ["NjdkNzc2MDU1MmUx", "NjAyOTgzMjhkZDcz", "Yjk0OTVhZDU1NTJl", "ZjlkMTRmNjdmMWQ4", "ZWRhMGY2MDI5ZDUz"] ) {
  journal.push(doc({ id, pages: [doc({ type: "text", text: { content: "<p>x</p>" } })] }));
}
// I modelli degli altri PNG: monaca, esploratore, delinquente, drow.
for ( const id of ["OWE2OWE0ZWUxMTll", "ZDA3YzJlN2U4ZWU4", "MmQ5YTY4NWZhNjJj", "OWY3MGI3NDYxMjQz"] ) actors.push(actor(id));
delete rise.flags[ID].chapter3;
await prepareChapter3();
const html = fs.readFileSync(new URL("../journal/51-scheda-dm-capitolo-3.html", import.meta.url), "utf8");
const names = new Map([...actors, ...items, ...playlists[0].sounds].map(d => [d._id ?? d.id, d.name]));
const links = [...html.matchAll(/(RemixCap3(?:Actor|Items|Audio)(?!00)\d\d)\]\{(?:♪ )?([^}]+)\}/g)];
assert.ok(links.length > 40);
for ( const [, id, label] of links ) assert.ok(names.get(id)?.startsWith(label), `${id}: ${label} / ${names.get(id)}`);
console.log("ok");
