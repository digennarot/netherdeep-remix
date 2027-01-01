// Self-check dell'import delle battle map senza Foundry: un finto server conta le richieste e tiene i documenti.
// node test/import-maps.test.mjs                        controlla il modulo con un catalogo di esempio
// node test/import-maps.test.mjs main.mjs cap1.json …   conta le richieste di un main.mjs su cataloghi veri
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ID = "netherdeep-remix";
const [, , mainArg, ...files] = process.argv;
const main = mainArg ? pathToFileURL(path.resolve(mainArg)).href : new URL("../scripts/main.mjs", import.meta.url).href;

const wall = c => ({ c });
const SAMPLE = {
  folder: "Capitolo 1",
  scenes: [{
    key: "a", name: "A", heading: "A1", width: 1000, height: 800, grid: { size: 100 }, vision: true, start: 1,
    variants: [{ name: "giorno", srcs: ["a0.webp", "a1.webp"] }, { name: "notte", srcs: ["a0n.webp", "a1n.webp"], darkness: 0.8 }],
    levels: [
      { name: "Cantina", elevation: { bottom: -10, top: 0 }, src: "a0.webp", darkness: 1, walls: [wall([0, 0, 10, 10])], lights: [{ x: 1, y: 1 }] },
      { name: "Terra", elevation: { bottom: 0, top: 10 }, src: "a1.webp", foreground: "a1f.webp", walls: [wall([5, 5, 9, 9]), wall([1, 1, 2, 2])],
        lights: [{ x: 2, y: 2, variant: "notte" }, { x: 3, y: 3, off_in: ["notte"] }] }
    ],
    pins: [{ heading: "A1", x: 10, y: 10, label: "A1", code: "A1" }, { heading: "Manca", x: 1, y: 1, label: "?" }],
    tiles: [{ src: "tetto.webp", x: 0, y: 0, width: 200, height: 100, level: 1, roof: true }],
    regions: [{ name: "Scala", kind: "passage", x: 0, y: 0, width: 50, height: 50, to: "b#Ritorno" },
      { name: "Lava", kind: "hazard", x: 60, y: 60, width: 10, height: 10 }]
  }, {
    key: "b", name: "B", heading: "B1", width: 500, height: 500, grid: { size: 50 }, vision: false,
    levels: [{ name: "Unico", elevation: { bottom: 0, top: 20 }, src: "b.webp", walls: [], lights: [] }],
    pins: [], regions: [{ name: "Ritorno", kind: "passage", x: 0, y: 0, width: 50, height: 50, to: "a#Scala" }]
  }]
};
const catalogs = files.length ? files.map(f => JSON.parse(fs.readFileSync(f, "utf8"))) : [SAMPLE];

/* ------------------------- Finto Foundry ------------------------- */

let requests = 0;
let sceneCreates = 0;
let nextId = 0;
const uid = () => `id${String(nextId++).padStart(14, "0")}`;
class Coll extends Array { get contents() { return [...this]; } }
const flagged = doc => Object.assign(doc, { getFlag(scope, key) { return this.flags?.[scope]?.[key]; } });
const COLLECTIONS = { Level: "levels", Wall: "walls", AmbientLight: "lights", Note: "notes", Tile: "tiles", Region: "regions" };

function embed(parent, type, data) {
  const doc = flagged({ ...structuredClone(data), id: data._id ?? uid() });
  doc.uuid = `${parent.uuid}.${type}.${doc.id}`;
  if ( type !== "Region" ) return doc;
  const behavior = b => flagged({ ...structuredClone(b), id: uid(), update: async () => { requests++; }, delete: async () => { requests++; } });
  doc.behaviors = (data.behaviors ?? []).map(behavior);
  doc.createEmbeddedDocuments = async (_type, list) => { requests++; doc.behaviors.push(...list.map(behavior)); };
  doc.deleteEmbeddedDocuments = async () => { requests++; };
  return doc;
}

function fakeScene(data) {
  const { levels, walls, lights, notes, tiles, regions, flags, ...source } = structuredClone(data);
  const scene = flagged({ id: uid(), name: data.name, flags: flags ?? {}, source });
  scene.uuid = `Scene.${scene.id}`;
  for ( const [type, key] of Object.entries(COLLECTIONS) ) scene[key] = Coll.from((data[key] ?? []).map(d => embed(scene, type, d)));
  // Come Scene#_preCreate: senza livelli nei dati nasce quello di default.
  if ( !scene.levels.length ) scene.levels.push(embed(scene, "Level", { _id: "defaultLevel0000", name: "Level", elevation: { bottom: 0 } }));
  scene.getEmbeddedCollection = type => scene[COLLECTIONS[type]];
  scene.update = async ({ flags: f, ...changes }) => { requests++; Object.assign(scene.source, changes); Object.assign(scene.flags, f); };
  scene.createEmbeddedDocuments = async (type, list) => { requests++; scene[COLLECTIONS[type]].push(...list.map(d => embed(scene, type, d))); };
  scene.updateEmbeddedDocuments = async (type, list) => {
    requests++;
    for ( const { _id, ...changes } of list ) Object.assign(scene[COLLECTIONS[type]].find(d => d.id === _id), changes);
  };
  scene.deleteEmbeddedDocuments = async (type, ids) => { requests++; scene[COLLECTIONS[type]] = scene[COLLECTIONS[type]].filter(d => !ids.includes(d.id)); };
  return scene;
}

// I titoli del libro: una pagina sola con tutti i titoli dei cataloghi, tranne «Manca».
const headings = new Set(catalogs.flatMap(c => c.scenes.flatMap(s => [s.heading, ...s.pins.map(p => p.heading)])).filter(h => h && (h !== "Manca")));
const page = { id: "pagina", name: "Libro", type: "text", parent: { id: "diario" }, text: { content: [...headings].map(h => `<h2>${h}</h2>`).join("") } };
const scenes = new Coll();
Object.assign(globalThis, {
  game: {
    user: { isGM: true }, world: { id: "test" }, folders: new Coll(), scenes, journal: Coll.from([flagged({ pages: [page] })]),
    settings: { register() {}, get: () => ({}) }, modules: new Map([[ID, {}]])
  },
  foundry: {
    utils: { randomID: uid, escapeHTML: s => s, parseUuid: uuid => ({ uuid }) },
    documents: { JournalEntryPage: { slugifyHeading: s => s } },
    applications: { api: { DialogV2: { confirm: async () => true } } },
    data: { regionBehaviors: { AdjustDarknessLevelRegionBehaviorType: { MODES: { OVERRIDE: 0 } } } }
  },
  CONST: { GRID_TYPES: { SQUARE: 1 }, FOG_EXPLORATION_MODES: { DISABLED: 0, SHARED: 2 }, OCCLUSION_MODES: { FADE: 1 }, REGION_VISIBILITY: { GAMEMASTER: 2 } },
  ui: { notifications: { info() {}, warn() {}, error() {} } },
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} },
  DOMParser: class {
    parseFromString(html) { return { querySelectorAll: () => [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map(m => ({ textContent: m[1] })) }; }
  },
  fetch: async url => ({ ok: true, json: async () => structuredClone(catalogs[Number(url.match(/cap(\d+)\.json/)[1]) - 1]) }),
  Scene: { implementation: {
    create: async data => { requests++; sceneCreates++; const scene = fakeScene(data); scenes.push(scene); return scene; },
    createDocuments: async list => { requests++; sceneCreates++; const made = list.map(fakeScene); scenes.push(...made); return made; }
  } }
});

/** Una scena senza id: i riferimenti ai livelli diventano la posizione del livello. */
function snapshot(scene) {
  const level = new Map(scene.levels.map((l, i) => [l.id, i]));
  const plain = doc => {
    const { id, _id, uuid, behaviors, ...rest } = JSON.parse(JSON.stringify(doc));
    if ( rest.levels ) rest.levels = rest.levels.map(l => level.get(l));
    if ( behaviors ) rest.behaviors = behaviors.map(({ id: _, system, ...b }) => ({ ...b, mete: system?.destinations?.length ?? 0 }));
    return rest;
  };
  const { thumb, ...source } = scene.source;
  return JSON.parse(JSON.stringify({
    ...source, flags: scene.flags, initialLevel: level.get(source.initialLevel),
    ...Object.fromEntries(Object.values(COLLECTIONS).map(key => [key, scene[key].map(plain)]))
  }));
}

/* ------------------------- Prove ------------------------- */

await import(main);
const { importMapScenes } = game.modules.get(ID).api;
const counts = [];
for ( const pass of ["nuove", "rifatte"] ) {
  for ( const [i, catalog] of catalogs.entries() ) {
    requests = sceneCreates = 0;
    const done = await importMapScenes(i + 1);
    assert.equal(done.length, catalog.scenes.length);
    counts.push({ capitolo: i + 1, scene: done.length, [pass]: requests, creazioniScena: sceneCreates });
  }
  if ( pass === "nuove" ) var fresh = scenes.map(snapshot);
}
console.table(counts);

// Rifare una scena già importata deve dare gli stessi documenti di quando è nata.
assert.deepEqual(scenes.map(snapshot), fresh);

for ( const scene of scenes ) {
  const ids = new Set(scene.levels.map(l => l.id));
  assert.ok(ids.has(scene.source.initialLevel), `${scene.name}: il livello iniziale esiste`);
  for ( const key of ["walls", "lights", "notes", "tiles", "regions"] ) {
    for ( const doc of scene[key] ) assert.ok(doc.levels.every(l => ids.has(l)), `${scene.name}: ${key} su un livello che esiste`);
  }
}

if ( !files.length ) {
  const [a, b] = fresh;
  // Le scene nuove di un capitolo nascono complete in una sola richiesta; il resto sono i due passaggi da collegare.
  assert.deepEqual(counts[0], { capitolo: 1, scene: 2, nuove: 3, creazioniScena: 1 });
  assert.equal(a.thumb, undefined);
  assert.deepEqual(a.levels.map(l => [l.name, l.background.src, l.foreground.src]), [["Cantina", "a0.webp", null], ["Terra", "a1.webp", "a1f.webp"]]);
  assert.equal(a.initialLevel, 1);
  assert.deepEqual(a.walls.map(w => w.levels), [[0], [1], [1]]);
  assert.deepEqual(a.lights.map(l => l.hidden), [false, true, false]);
  assert.deepEqual(a.notes.map(n => [n.text, n.pageId, n.levels]), [["A1", "pagina", [1]]]);
  assert.deepEqual(a.tiles.map(t => [t.x, t.y, t.levels]), [[100, 50, [1]]]);
  assert.deepEqual(a.regions.map(r => [r.name, r.behaviors.map(x => x.type)]),
    [["Scala", ["teleportToken"]], ["Lava", []], ["Buio: Cantina", ["adjustDarknessLevel"]]]);
  assert.deepEqual([b.tokenVision, b.fog.mode, b.regions[0].behaviors[0].mete], [false, 0, 1]);
}
console.log("ok");
