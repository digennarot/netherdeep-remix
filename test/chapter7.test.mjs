// Self-check della preparazione del capitolo 7 senza Foundry: node test/chapter7.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { ID, api, list, doc, parent, actor, actors, items, playlists, journal } from "./foundry-mock.mjs";

const { prepareChapter7 } = api;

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

// Ember installato dopo la preparazione: la playlist nasce al primo avvio in cui le tracce ci sono, e una cancellata non torna.
playlists.length = 0;
await api.syncPlaylists();
assert.equal(playlists.length, 0, "senza Ember non prova nemmeno");
game.modules.set("ember", {});
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: false });
await api.syncPlaylists();
assert.equal(playlists.length, 0, "Ember senza le tracce: riprova al prossimo avvio");
globalThis.fetch = realFetch;
await api.syncPlaylists();
assert.deepEqual(playlists.map(p => p.name), ["Cap7_REMIX"]);
playlists.length = 0;
await api.syncPlaylists();
assert.equal(playlists.length, 0, "una playlist cancellata non torna");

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
  await api.promptNetherdeepEpilogue();
  assert.match(chat, /<strong>Sentinels of Memory:<\/strong> [^<]{40,}<\/p>/, outcome);
}
// La scheda linka oggetti e tracce che il modulo crea davvero, con lo stesso nome.
const html = fs.readFileSync(new URL("../journal/55-scheda-dm-capitolo-7.html", import.meta.url), "utf8");
const names = new Map([...items, ...playlists[0].sounds].map(d => [d._id ?? d.id, d.name]));
const links = [...html.matchAll(/(RemixCap7(?:Actor|Items|Audio)(?!00)\d\d)\]\{(?:♪ )?([^}]+)\}/g)];
assert.ok(links.length > 25, `solo ${links.length} link a oggetti e tracce del capitolo`);
for ( const [, id, label] of links ) assert.ok(names.get(id)?.startsWith(label), `${id}: ${label} / ${names.get(id)}`);
console.log("ok");
