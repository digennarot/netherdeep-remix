// Self-check dell'aggiornamento automatico dei diari senza Foundry: node test/sync-journals.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
const overrides = {};
const chat = [];
const read = file => overrides[file] ?? fs.readFileSync(new URL(`../journal/${file}`, import.meta.url), "utf8");
Object.assign(globalThis, {
  game: { user: { isGM: true }, users: [{ isGM: true, id: "gm" }], settings: { register() {} }, modules, journal: [] },
  ChatMessage: { implementation: { create: async d => { chat.push(d.content); } } },
  foundry: { utils: { escapeHTML: s => s } },
  CONST: { JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OBSERVER: 2 }, SORT_INTEGER_DENSITY: 100000 },
  ui: { notifications: { info() {} } },
  fetch: async url => ({ ok: true, text: async () => read(url.split("/").at(-1)) }),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
const { syncJournals } = modules.get(ID).api;

let writes = 0;
const doc = data => Object.assign(data, {
  getFlag(_, k) { return this.flags[ID][k]; }, async setFlag(_, k, v) { writes++; this.flags[ID][k] = v; }
});
let next = 0;
// Come Foundry: salvando l'HTML toglie l'a capo finale e le barre dei tag vuoti.
const clean = html => html.replace(/\r\n/g, "\n").replace(/<(br|hr) ?\/>/g, "<$1>").trim();
const fakePage = d => doc({ ...d, id: `p${next++}`, text: { content: clean(d.text.content) } });
const page = (file, content) => fakePage({ name: file, sort: next, text: { content }, flags: { [ID]: { file } } });
const entry = doc({ flags: { [ID]: { journal: "Remix: blocco 4" } }, pages: [
  page("13-strada-per-bazzoxan.html", read("13-strada-per-bazzoxan.html")),
  page("14-visione-apotheon.html", "<p>Ritoccata a mano.</p>"),
  page("15-indizi-verso-bazzoxan.html", read("15-indizi-verso-bazzoxan.html")),
  page("16-quaderno-galsariad.html", read("16-quaderno-galsariad.html"))
].map((p, i) => i === 2 ? Object.assign(p, { name: "Indizi verso Bazzoxan", flags: { [ID]: {} } }) : p), async updateEmbeddedDocuments(_, list) {
  writes++;
  for ( const u of list ) {
    const p = this.pages.find(x => x.id === u._id);
    if ( "text.content" in u ) p.text.content = clean(u["text.content"]);
    Object.assign(p.flags[ID], { file: u[`flags.${ID}.file`], synced: u[`flags.${ID}.synced`] });
  }
}, async createEmbeddedDocuments(_, list) { writes++; this.pages.push(...list.map(fakePage)); },
async deleteEmbeddedDocuments(_, ids) { writes++; for ( const id of ids ) this.pages.splice(this.pages.findIndex(p => p.id === id), 1); } });
game.journal.push(entry);
const text = file => entry.pages.find(p => p.flags[ID].file === file)?.text.content;

await syncJournals();
assert.equal(entry.pages.length, 5, "la pagina nuova nasce da sola, quella senza flag file non si duplica");
assert(text("15-indizi-verso-bazzoxan.html"));
assert.equal(text("14-visione-apotheon.html"), "<p>Ritoccata a mano.</p>");
assert.ok((chat.length === 1) && chat[0].includes("<li>14-visione-apotheon.html (Remix: blocco 4)</li>"), "il GM sa quale pagina è rimasta indietro");
writes = 0;
await syncJournals();
assert.equal(writes, 0, "senza novità non scrive niente");
assert.equal(chat.length, 1, "e non ripete l'avviso");

for ( const f of ["13-strada-per-bazzoxan.html", "14-visione-apotheon.html", "16-quaderno-galsariad.html"] ) overrides[f] = "<p>Testo nuovo.</p>\n";
entry.pages.find(p => p.flags[ID].file === "16-quaderno-galsariad.html").text.content += "<p>Nota del DM.</p>";
entry.pages.splice(entry.pages.findIndex(p => p.flags[ID].file === "50-scheda-dm-capitolo-2.html"), 1);
await syncJournals();
assert.equal(text("13-strada-per-bazzoxan.html"), "<p>Testo nuovo.</p>", "il testo nuovo del modulo arriva");
assert.equal(text("14-visione-apotheon.html"), "<p>Ritoccata a mano.</p>", "le modifiche a mano restano");
assert.match(text("16-quaderno-galsariad.html"), /Nota del DM/, "anche quelle fatte dopo");
assert.equal(chat.length, 2, "un testo nuovo: un avviso nuovo");
assert.deepEqual(["13-strada", "14-visione", "16-quaderno"].map(f => chat[1].includes(f)), [false, true, true], "solo per le pagine ritoccate");
assert.equal(text("50-scheda-dm-capitolo-2.html"), undefined, "una pagina cancellata non torna");

// Due pagine ritirate dal modulo (qui hanno preso il posto di due file veri): resta solo quella ritoccata, e per sempre.
for ( const [from, to] of [["13-strada-per-bazzoxan.html", "98-ritirata.html"], ["15-indizi-verso-bazzoxan.html", "99-ritirata.html"]] ) {
  entry.pages.find(p => p.flags[ID].file === from).flags[ID].file = to;
  entry.flags[ID].files = [...entry.flags[ID].files, to];
}
entry.pages.push(page("97-del-gm.html", "<p>Mai elencata dal modulo.</p>"));
entry.pages.find(p => p.flags[ID].file === "99-ritirata.html").text.content += "<p>Nota del DM.</p>";
await syncJournals();
assert.equal(text("98-ritirata.html"), undefined, "una pagina ritirata e intatta se ne va");
assert.match(text("99-ritirata.html"), /Nota del DM/, "se è ritoccata a mano resta");
assert.ok(text("97-del-gm.html"));
writes = 0;
await syncJournals();
assert.equal(writes, 0, "dopo la pulizia non scrive più niente");

// Tabelle: una intatta prende il testo nuovo e tiene cartella e permessi; ritoccata o cancellata resta com'è.
{
  const { syncTables } = modules.get(ID).api;
  const FILE = "tabelle-blocco5.json";
  const source = JSON.parse(read(FILE));
  const tables = new Map();
  const table = d => doc({ ...structuredClone(d), async delete() { tables.delete(d._id); }, toObject() { return JSON.parse(JSON.stringify(this)); } });
  // Nate con una versione vecchia del modulo: senza flag.
  for ( const t of source.slice(0, 2) ) tables.set(t._id, table({ ...t, flags: { [ID]: {} }, folder: { id: "mia" }, ownership: { default: 2 }, sort: 7,
    results: t.results.map((r, i) => ({ description: r, weight: 1, range: [i + 1, i + 1], flags: {} })) }));
  let created = 0;
  game.tables = tables;
  globalThis.RollTable = { implementation: { create: async d => { created++; tables.set(d._id, table(d)); } } };
  await syncTables();
  assert.equal(created, 0);
  writes = 0;
  await syncTables();
  assert.deepEqual([created, writes], [0, 0], "senza novità non scrive niente");
  const [first, second] = source.map(t => t._id);
  tables.get(second).results[0].description = "Ritoccata.";
  for ( const t of source ) t.results[0] = "Nuovo.";
  overrides[FILE] = JSON.stringify(source);
  await syncTables();
  const { results, folder, ownership, sort } = tables.get(first);
  assert.deepEqual([results[0].description, folder, ownership, sort], ["Nuovo.", "mia", { default: 2 }, 7]);
  assert.equal(tables.get(second).results[0].description, "Ritoccata.");
  assert.deepEqual([created, tables.size], [1, 2], "una tabella cancellata non torna");
  assert.ok(chat.at(-1).includes(`<li>${tables.get(second).name} (Remix: blocco 5)</li>`), "il GM sa quale tabella è rimasta indietro");
  const warned = chat.length;
  await syncTables();
  assert.equal(chat.length, warned, "e non ripete l'avviso");

  // La creazione fallisce (un dato non valido in un aggiornamento): la tabella vecchia torna al suo posto, e al giro dopo si aggiorna.
  for ( const t of source ) t.results[0] = "Ancora più nuovo.";
  overrides[FILE] = JSON.stringify(source);
  const { create } = RollTable.implementation;
  let failed = false;
  RollTable.implementation.create = async d => {
    if ( failed ) return create(d);
    failed = true;
    throw new Error("rifiutata");
  };
  await assert.rejects(syncTables(), /rifiutata/);
  assert.deepEqual([tables.size, tables.get(first).results[0].description, tables.get(first).folder], [2, "Nuovo.", "mia"]);
  await syncTables();
  assert.equal(tables.get(first).results[0].description, "Ancora più nuovo.");
}
console.log("ok");
