// Self-check del riordino di attori e oggetti senza Foundry: node test/organize.test.mjs
import assert from "node:assert/strict";
import { ID, api, doc, list, parent, actor, actors, items, folders } from "./foundry-mock.mjs";

const NAMED = "ZGZiNmEzMjFmNzhh", RIVALS = "ZmQyNzZjMzgzNzRh", TIER1 = "YjJkZTk3MmY1MmEz", AGATHE = "Mjc0ZjgzMDFiNzU1";
const folder = d => { const f = doc({ type: "Actor", folder: null, sort: 0, async update(c) { Object.assign(this, c); }, ...d }); folders.push(f); return f; };
const apply = all => async updates => { for ( const { _id, ...u } of updates ) for ( const [k, v] of Object.entries(u) ) {
  k.split(".").reduce((o, p, i, path) => (i === path.length - 1 ? (o[p] = v) : (o[p] ??= {})), all.get(_id));
} };
Object.assign(Folder.implementation, { updateDocuments: apply(folders),
  deleteDocuments: async ids => { for ( const id of ids ) folders.splice(folders.findIndex(f => f.id === id), 1); } });
Actor.implementation.updateDocuments = apply(actors);
Item.implementation.updateDocuments = apply(items);
Object.assign(CONST, { SORT_INTEGER_DENSITY: 100000 });

const bestiary = folder({ name: "Creature" }), named = folder({ id: NAMED, name: "Creature con nome", folder: bestiary });
const rivals = folder({ id: RIVALS, name: "Avventurieri rivali", folder: named }), tier = folder({ id: TIER1, name: "Rivali di fascia 1", folder: named });
const sceneNpcs = folder({ name: "PNG delle scene" }), mine = folder({ name: "I miei PNG" });
const npc = (id, f, d = {}) => { const a = actor(id, { folder: f, ...d }); actors.push(a); return a; };
const prolix = npc("prolix", named), nobody = npc("nessuno", named), agathe = npc(AGATHE, named), tyvak = npc("tyvak", sceneNpcs);
const shark = npc("squalo", bestiary), moved = npc("spostato", mine), ayo = npc("ayo", tier);
const ruidium = doc({ id: "ruidium", folder: null, flags: { [ID]: { ruidium: true } } }), potion = doc({ id: "pozione", folder: null });
items.push(ruidium, potion);
game.items = items;
const tokens = (...all) => list(all.map(a => doc({ actorId: a.id })));
game.scenes = list([
  parent({ flags: { [ID]: { map: "cap4-ankharel" } }, tokens: tokens(prolix) }),
  parent({ flags: { [ID]: { map: "cap3-bazzoxan" } }, tokens: tokens(prolix, moved) }),
  parent({ folder: { name: "Capitolo 2: La partenza" }, tokens: tokens(tyvak) }),
  parent({ folder: { name: "Capitolo 1: Una sfida fatale" }, tokens: tokens(shark, ayo) }),
  parent({ folder: { name: "Strumenti del GM" }, tokens: tokens(prolix, nobody, agathe, tyvak, shark) })
]);
const chapter = a => folders.get(a.folder)?.flags[ID]?.chapter;

// Senza la cartella del modulo (capitoli non ancora preparati) non si tocca nulla.
await api.organizeActors();
assert.equal(prolix.folder, named);

const home = folder({ name: "Remix Netherdeep", flags: { [ID]: { folder: true } } });
await api.organizeActors();
assert.deepEqual([chapter(prolix), chapter(tyvak), chapter(agathe)], [3, 2, 1], "ogni PNG con nome nel primo capitolo in cui compare");
assert.deepEqual([nobody.folder, shark.folder, moved.folder, ayo.folder], [named, bestiary, mine, tier], "il resto non si muove");
assert.deepEqual([rivals.folder, tier.folder], [null, RIVALS], "i rivali in cima");
assert.deepEqual([folders.includes(sceneNpcs), folders.includes(named)], [false, true], "si toglie solo la cartella rimasta vuota");
assert.deepEqual([folders.get(ruidium.folder)?.type, potion.folder], ["Item", null], "il ruidium della macro nella cartella del modulo");
assert.equal(home.flags[ID].organized, true);

// Una volta sola: quello che il GM rimette a posto resta lì.
prolix.folder = mine;
await api.organizeActors();
assert.equal(prolix.folder, mine);

// Le creature riviste vanno nel loro capitolo anche a riordino già fatto, una volta per attore.
const drakon = npc("drakon", home, { flags: { [ID]: { homebrew: "drakon" } } });
const alyxian = npc("rivisto", home, { flags: { [ID]: { homebrew: "alyxian-tormentato" } } }), other = npc("altro", home);
await api.organizeActors();
assert.deepEqual([chapter(drakon), chapter(alyxian), other.folder], [6, 7, home]);
drakon.folder = home;
await api.organizeActors();
assert.equal(drakon.folder, home, "rimessa a mano nella cartella del modulo, resta lì");

console.log("ok");
