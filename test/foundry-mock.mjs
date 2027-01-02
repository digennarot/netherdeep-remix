// Il Foundry finto dei test dei capitoli: documenti, raccolte e globali, poi carica il modulo. Ogni test aggiunge le sue scene.
import assert from "node:assert/strict";

export const ID = "netherdeep-remix";
const modules = new Map([[ID, {}]]);
/** Le funzioni registrate con Hooks.once, tranne init che parte subito. */
export const hooks = {};
let next = 0;
export const list = items => Object.defineProperties(items, {
  get: { value: id => items.find(d => d.id === id) }, size: { get: () => items.length }, contents: { get: () => [...items] }
});
export const doc = d => ({ id: `n${next++}`, flags: {}, ...d, toObject() { return { ...this }; }, getFlag(_, k) { return this.flags[ID]?.[k]; },
  async setFlag(_, k, v) { (this.flags[ID] ??= {})[k] = v; } });
export const lists = { Note: "notes", Token: "tokens", Region: "regions", RegionBehavior: "behaviors", Wall: "walls", Tile: "tiles", Level: "levels" };
export const parent = d => doc({
  async updateEmbeddedDocuments(type, all) { for ( const { _id, ...u } of all ) Object.assign(this[lists[type]].get(_id), u); },
  async createEmbeddedDocuments(type, all) {
    const made = all.map(x => type === "Region" ? parent({ ...x, uuid: x.flags[ID].link, behaviors: list([]) }) : doc(x));
    this[lists[type]].push(...made);
    return made;
  },
  async deleteEmbeddedDocuments(type, ids) { const all = this[lists[type]]; for ( const id of ids ) all.splice(all.findIndex(d => d.id === id), 1); },
  async update({ folder }) { this.folder = { id: folder, name: "spostata" }; },
  ...d
});
const factory = all => ({ implementation: {
  create: async d => { const x = doc(d); all.push(x); return x; }, createDocuments: async ds => all.push(...ds.map(({ id, ...d }) => all === actors ? actor(null, d) : doc(d)))
} });
export const actor = (id, d = {}) => doc({ type: "npc", ...d, ...(id && { id }),
  async getTokenDocument(t) { return { toObject: () => ({ ...t, actorId: this.id }) }; } });
export const folders = list([]), actors = list([]), items = list([]), playlists = list([]), journal = list([]);
Object.assign(globalThis, {
  game: { user: { isGM: true }, users: [], settings: { register() {} }, modules, folders, actors, items, playlists, journal },
  foundry: { utils: { escapeHTML: s => s } },
  CONST: { PLAYLIST_MODES: { DISABLED: -1 }, REGION_VISIBILITY: { GAMEMASTER: 1 }, TOKEN_DISPOSITIONS: { HOSTILE: -1, NEUTRAL: 0 } },
  ui: { notifications: { info() {}, warn: m => assert.fail(m) } },
  fetch: async () => ({ ok: true }),
  ChatMessage: { implementation: { create: async () => {} } },
  Folder: factory(folders), Actor: factory(actors), Item: factory(items), Playlist: factory(playlists),
  Hooks: { once: (name, fn) => { if ( name === "init" ) fn(); else hooks[name] = fn; }, on() {}, off() {} }
});
await import("../scripts/main.mjs");
export const { api } = modules.get(ID);
