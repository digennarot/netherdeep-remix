// Self-check delle macro senza Foundry: chiamano funzioni che il modulo espone davvero, e il modulo installa ogni file. node test/macros.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { api } from "./foundry-mock.mjs";

const dir = new URL("../macros/", import.meta.url);
const files = fs.readdirSync(dir).sort();
let calls = 0;
for ( const file of files ) {
  // Il controllo a sinistra scarta foundry.applications.api.DialogV2.
  for ( const [, name] of fs.readFileSync(new URL(file, dir), "utf8").matchAll(/(?<![.\w])api\.(\w+)/g) ) {
    assert.equal(typeof api[name], "function", `${file} chiama api.${name}, che il modulo non espone`);
    calls++;
  }
}
assert.ok(calls > 20, `solo ${calls} chiamate trovate: le macro usano ancora «api.nome»?`);
const main = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
const listed = main.slice(main.indexOf("const MACROS = ["), main.indexOf("function installMacros")).match(/\d\d-[\w-]+\.js/g);
assert.deepEqual([...new Set(listed)].sort(), files, "MACROS e la cartella macros/ elencano gli stessi file");
console.log("ok");
