// Self-check senza Foundry dell'aggiornamento a mano di un diario e dell'uso del ruidium: node test/update-and-ruidium.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
let form = null;
Object.assign(globalThis, {
  game: { user: { isGM: true }, settings: { register() {} }, modules, journal: [] },
  foundry: { utils: { escapeHTML: s => s }, applications: { api: { DialogV2: { confirm: async () => true, input: async () => form } } } },
  CONST: { JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2 }, SORT_INTEGER_DENSITY: 100000 },
  ui: { notifications: { info() {}, warn() {}, error: m => assert.fail(m) } },
  ChatMessage: { implementation: { create: async () => {}, getSpeaker: () => ({}) } },
  fetch: async url => ({ ok: true, text: async () => fs.readFileSync(new URL(`../journal/${url.split("/").at(-1)}`, import.meta.url), "utf8") }),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
const { createJournal, promptRuidium } = modules.get(ID).api;

// Aggiornare un diario toglie le pagine del modulo che non servono più, non quelle aggiunte dal GM.
const page = (id, name, type, file) => ({ id, name, type, getFlag: (_, k) => (k === "file" ? file : undefined) });
const deleted = [];
const updated = [];
game.journal.push({
  name: "Remix: blocco 3", ownership: { default: 0 }, sheet: { render() {} },
  pages: [page("a", "La grande finale", "text", "11-grande-finale-squadre.html"), page("b", "Il grande annuncio", "text"),
    page("old", "Pagina ritirata", "text", "99-ritirata.html"), page("n", "Note della sessione", "text"), page("c", "Copia del GM", "text", "11-grande-finale-squadre.html"), page("i", "Mappa", "image")],
  getFlag: (_, k) => (k === "journal" ? "Remix: blocco 3" : undefined),
  async deleteEmbeddedDocuments(_, ids) { deleted.push(...ids); }, async updateEmbeddedDocuments(_, list) { updated.push(...list.map(u => u._id)); },
  async createEmbeddedDocuments() {}, async update() {}
});
await createJournal("Remix: blocco 3");
assert.deepEqual(deleted, ["old"]);
assert.deepEqual(updated, ["a", "b"], "le pagine vecchie senza flag file si riconoscono dal nome");

// CD vuota (il modulo dà null): vale quella normale, non zero. Le once si scalano.
for ( const [dc, expected] of [[null, 20], [12, 12]] ) {
  const item = { getFlag: () => true, system: { quantity: 2 }, async update(c) { this.system.quantity = c["system.quantity"]; } };
  let target;
  const actor = { name: "PG", items: [item], effects: [], async rollSavingThrow(c) { target = c.target; return [{ total: 20 }]; } };
  form = { mode: "component", spellLevel: 1, dc };
  const result = await promptRuidium(actor);
  assert.equal(target, expected);
  assert.equal(result.failures, 0);
  assert.equal(item.system.quantity, 1);
}
console.log("ok");