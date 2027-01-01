// Self-check dell'aggiornamento automatico dei diari senza Foundry: node test/sync-journals.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
const overrides = {};
const read = file => overrides[file] ?? fs.readFileSync(new URL(`../journal/${file}`, import.meta.url), "utf8");
Object.assign(globalThis, {
  game: { user: { isGM: true }, settings: { register() {} }, modules, journal: [] },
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
}, async createEmbeddedDocuments(_, list) { writes++; this.pages.push(...list.map(fakePage)); } });
game.journal.push(entry);
const text = file => entry.pages.find(p => p.flags[ID].file === file)?.text.content;

await syncJournals();
assert.equal(entry.pages.length, 5, "la pagina nuova nasce da sola, quella senza flag file non si duplica");
assert(text("15-indizi-verso-bazzoxan.html"));
assert.equal(text("14-visione-apotheon.html"), "<p>Ritoccata a mano.</p>");
writes = 0;
await syncJournals();
assert.equal(writes, 0, "senza novità non scrive niente");

for ( const f of ["13-strada-per-bazzoxan.html", "14-visione-apotheon.html", "16-quaderno-galsariad.html"] ) overrides[f] = "<p>Testo nuovo.</p>\n";
entry.pages.find(p => p.flags[ID].file === "16-quaderno-galsariad.html").text.content += "<p>Nota del DM.</p>";
entry.pages.splice(entry.pages.findIndex(p => p.flags[ID].file === "50-scheda-dm-capitolo-2.html"), 1);
await syncJournals();
assert.equal(text("13-strada-per-bazzoxan.html"), "<p>Testo nuovo.</p>", "il testo nuovo del modulo arriva");
assert.equal(text("14-visione-apotheon.html"), "<p>Ritoccata a mano.</p>", "le modifiche a mano restano");
assert.match(text("16-quaderno-galsariad.html"), /Nota del DM/, "anche quelle fatte dopo");
assert.equal(text("50-scheda-dm-capitolo-2.html"), undefined, "una pagina cancellata non torna");
console.log("ok");
