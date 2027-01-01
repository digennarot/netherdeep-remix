// Self-check dell'ordine dei diari senza Foundry: node test/organize-journals.test.mjs
import assert from "node:assert/strict";

const ID = "netherdeep-remix", START = "N2I4MDI5ZDAwZmYz", INTRO = "YmQxYjRhNzZjM2Zm", CAP1 = "NWJjMDNmMzkwYzg5", TESORO = "YzVhZmYyNGNmYmQ3";
const modules = new Map([[ID, {}]]);
const collection = docs => Object.assign(docs, { get: id => docs.find(d => d.id === id), contents: docs });
let writes = 0;
// L'aggiornamento rifiuta gli id ripetuti nella stessa richiesta; i contenitori diventano riferimenti, come in Foundry.
const factory = list => ({ implementation: {
  create: async d => { writes++; list.push(doc(d)); },
  updateDocuments: async updates => {
    writes++;
    assert.equal(new Set(updates.map(u => u._id)).size, updates.length, "id ripetuti");
    for ( const { _id, folder, [`flags.${ID}.journal`]: flag, ...u } of updates ) {
      const d = list.get(_id);
      Object.assign(d, u, folder ? { folder: folders.get(folder) } : {});
      if ( flag ) d.flags[ID].journal = flag;
    }
  }
} });
function doc({ _id, flags = {}, folder = null, pages = [], ...d }) {
  const self = { ...d, id: _id, uuid: `${d.type === "script" ? "Macro" : "JournalEntry"}.${_id}`, flags: { [ID]: {}, ...flags }, folder: folder && folders.get(folder),
    getFlag(_, k) { return this.flags[ID][k]; }, async setFlag(_, k, v) { writes++; this.flags[ID][k] = v; } };
  self.pages = collection(pages.map((p, i) => ({ ownership: { default: -1 }, getFlag: (_, k) => p[k], ...p, parent: self, uuid: `JournalEntry.${_id}.JournalEntryPage.${i}` })));
  return self;
}
const folders = collection([]), journal = collection([]), macros = collection([]);
Object.assign(globalThis, {
  game: { user: { isGM: true }, settings: { register() {} }, modules, folders, journal, macros },
  foundry: { utils: { escapeHTML: s => s } },
  CONST: { JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OBSERVER: 2 }, SORT_INTEGER_DENSITY: 100000 },
  ui: { notifications: { info() {} } }, Folder: factory(folders), JournalEntry: factory(journal),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
const { organizeJournals } = modules.get(ID).api;

await organizeJournals();
assert.equal(writes, 0, "senza le cartelle dell'avventura non fa niente");
for ( const [_id, name] of [[START, "INIZIA DA QUI"], [INTRO, "Introduzione"], [CAP1, "Capitolo 1"], [TESORO, "Tesoro"], ["mia", "Mia"]] ) folders.push(doc({ _id, name, sort: 0 }));
await organizeJournals();
assert.equal(writes, 0, "né senza i diari del modulo");

journal.push(
  doc({ _id: "b1", name: "Remix: blocco 1", pages: [{ name: "Rivali", file: "01-gestire-i-rivali.html", text: { content: "<h3>Uno</h3>@UUID[JournalEntry.libro]{x}" } }] }), // senza flag, come i più vecchi
  doc({ _id: "b2", name: "Remix: blocco 2", flags: { [ID]: { journal: "Remix: blocco 2" } } }),
  doc({ _id: "b3", name: "Il mio finale", folder: "mia", sort: 7, flags: { [ID]: { journal: "Remix: blocco 3" } } }),
  doc({ _id: "libro", name: "Jigow", folder: CAP1, sort: 0 }), doc({ _id: "altrui", name: "Ionrift: Signature Ledger" })
);
macros.push(doc({ _id: "m", type: "script", name: "Usa", command: "// Macro (script, GM): usa il ruidium.\r\n// Due righe.\r\nawait x();", flags: { [ID]: { file: "01-usa-ruidium.js" } } }));
await organizeJournals();
const at = id => { const j = journal.get(id); return [j.name, j.folder?.id ?? null, j.flags[ID].journal]; };
assert.deepEqual(at("b1"), ["Remix 1 · Rivali, rivelazioni, ruidium", START, "Remix: blocco 1"]);
assert.deepEqual(at("b2"), ["Remix 2 · Jigow e il Festival", CAP1, "Remix: blocco 2"]);
assert.deepEqual([...at("b3"), journal.get("b3").sort], ["Il mio finale", "mia", "Remix: blocco 3", 7], "quello spostato dal GM resta com'è");
assert.deepEqual(at("altrui"), ["Ionrift: Signature Ledger", null, undefined]);
assert.deepEqual([folders.get(START).name, folders.get(INTRO).folder.id, folders.get(TESORO).folder.id, folders.get("mia").folder], ["0 · INIZIA DA QUI", START, "RemixRiferimenti", null]);
assert.equal(journal.get("RemixGuidaDM0001"), undefined, "la guida aspetta tutti i diari");

for ( const n of [4, 5, 6, 7, 8, 9] ) journal.push(doc({ _id: `b${n}`, name: `R${n}`, flags: { [ID]: { journal: `Remix: blocco ${n}` } } }));
journal.push(doc({ _id: "hb", name: "Remix · Homebrew mappe", flags: { [ID]: { journal: "Homebrew mappe" } } }));
folders.get(TESORO).folder = null;
await organizeJournals();
assert.equal(folders.get(TESORO).folder, null, "si ordina una volta sola");
const guide = journal.get("RemixGuidaDM0001").pages.map(p => p.text.content);
assert.equal(guide.length, 3, "pagina iniziale, campagna e l'unico capitolo presente");
assert.match(guide[1], /JournalEntryPage\.0\]\{Rivali\} \(Remix 1\)<br>Uno<\/li>/);
assert.match(guide[1], /@UUID\[Macro\.m\]\{Usa\}: usa il ruidium\. Due righe\.<\/li>/);
assert.match(guide[2], /\{Jigow\} \(nel remix: .*\{Rivali\}\)/);
journal.splice(journal.findIndex(j => j.id === "RemixGuidaDM0001"), 1);
writes = 0;
await organizeJournals();
assert.equal(writes, 0, "se il GM cancella la guida, non torna");
console.log("ok");
