/**
 * Call of the Netherdeep: remix.
 * - Corruzione da ruidium: effetto marcatore + 1d10 danni psichici a ogni variazione di indebolimento.
 * - Ruidium come componente materiale (1 oncia = 500 mo) e come metamagia (1 oncia per punto stregoneria).
 */

const MODULE_ID = "netherdeep-remix";
const DEFAULT_DC = 20;
const CORRUPTION_IMG = "icons/commodities/gems/gem-faceted-rough-red.webp";

/** Opzioni di metamagia (Manuale del Giocatore 2014 e Tasha) con il costo in punti stregoneria. */
const METAMAGIC = {
  careful: { label: "Incantesimo Accurato", cost: 1 },
  distant: { label: "Incantesimo Distante", cost: 1 },
  empowered: { label: "Incantesimo Potenziato", cost: 1 },
  extended: { label: "Incantesimo Esteso", cost: 1 },
  heightened: { label: "Incantesimo Intensificato", cost: 3 },
  quickened: { label: "Incantesimo Rapido", cost: 2 },
  seeking: { label: "Incantesimo Cercante", cost: 2 },
  subtle: { label: "Incantesimo Sottile", cost: 1 },
  transmuted: { label: "Incantesimo Trasmutato", cost: 1 },
  twinned: { label: "Incantesimo Gemello", cost: level => Math.max(1, level) }
};

/* -------------------------------------------- */
/*  Utility                                     */
/* -------------------------------------------- */

function exhaustionId() {
  return dnd5e.utils.staticID("dnd5eexhaustion");
}

function isExhaustion(effect) {
  return (effect.id === exhaustionId()) && (effect.parent instanceof Actor);
}

function getCorruptionEffect(actor) {
  return actor.effects.find(e => e.getFlag(MODULE_ID, "corruption"));
}

function isCorrupted(actor) {
  return !!getCorruptionEffect(actor);
}

/** Le pile di ruidium dell'attore (dnd5e non unisce i loot trascinati due volte): gli oggetti marcati dal modulo e i loot che si chiamano «Ruidium…». */
const ruidiumPiles = actor => actor.items.filter(i => i.getFlag(MODULE_ID, "ruidium") || ((i.type === "loot") && /^ruidium/i.test(i.name)));

/** Le once di ruidium in tutte le pile. */
const ruidiumOunces = actor => ruidiumPiles(actor).reduce((n, i) => n + i.system.quantity, 0);

/** Testo libero (nomi scritti dal GM, nomi di attori) da inserire in HTML. */
const esc = s => foundry.utils.escapeHTML(String(s));

/** Un'opzione di <select>, già scelta se value è quello attuale. */
const selectOption = (value, label, current) =>
  `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`;

/** Le opzioni di un <select> da un oggetto { valore: etichetta }. */
const selectOptions = (choices, current = "") => Object.entries(choices).map(([k, l]) => selectOption(k, l, current)).join("");

const queues = new Map();

/**
 * Una operazione alla volta su uno stato salvato (chiave: "cael", "factions", "netherdeep"): chi legge, aspetta
 * dei tiri e poi scrive non sovrascrive chi ha scritto nel frattempo. Un errore arriva al chiamante ma non blocca
 * le operazioni successive.
 */
function queued(key, fn) {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn);
  queues.set(key, run.catch(() => {}));
  return run;
}

/** Callback di un pulsante di DialogV2.wait: restituisce l'azione e i campi del modulo. */
const dialogSubmit = action => (_event, button) => ({ action, form: new foundry.applications.ux.FormDataExtended(button.form).object });

function metamagicCost(key, spellLevel = 0) {
  const cost = METAMAGIC[key]?.cost;
  return typeof cost === "function" ? cost(spellLevel) : (cost ?? 0);
}

/* -------------------------------------------- */
/*  Corruzione e indebolimento                  */
/* -------------------------------------------- */

/** Rende corrotta una creatura, se non lo è già. */
async function corrupt(actor) {
  if ( isCorrupted(actor) ) return getCorruptionEffect(actor);
  return ActiveEffect.implementation.create({
    name: "Corruzione da ruidium",
    img: CORRUPTION_IMG,
    description: "<p>La creatura subisce 1d10 danni psichici ogni volta che il suo livello di indebolimento "
      + "aumenta o diminuisce di 1. Solo un incantesimo <em>desiderio</em> o un intervento divino pongono fine "
      + "alla corruzione: quando succede, elimina questo effetto.</p>",
    showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
    flags: { [MODULE_ID]: { corruption: true } }
  }, { parent: actor });
}

/** Aggiunge livelli di indebolimento passando dall'effetto di condizione di dnd5e, come fa il sistema. */
async function addExhaustion(actor, levels = 1) {
  const effect = actor.effects.get(exhaustionId());
  if ( effect ) return effect.system.increase(levels);
  const base = await ActiveEffect.implementation.fromStatusEffect("exhaustion");
  const data = foundry.utils.mergeObject(base.toObject(), { _id: exhaustionId(), "system.level": levels });
  return ActiveEffect.implementation.create(data, { parent: actor, keepId: true });
}

/**
 * Tiro salvezza su Carisma contro la corruzione.
 * Se fallisce: +1 indebolimento, poi corruzione. L'ordine conta: il primo livello non infligge danni psichici.
 * @returns {Promise<{success: boolean, total: number}|null>}  null se il tiro è stato annullato.
 */
async function corruptionSave(actor, { dc = DEFAULT_DC } = {}) {
  const rolls = await actor.rollSavingThrow({ ability: "cha", target: dc }, { configure: false });
  const roll = rolls?.[0];
  if ( !roll ) return null;
  const success = roll.total >= dc;
  if ( !success ) {
    const wasCorrupted = isCorrupted(actor);
    await addExhaustion(actor, 1);
    if ( !wasCorrupted ) await corrupt(actor);
  }
  return { success, total: roll.total };
}

/** 1d10 danni psichici per ogni livello di indebolimento guadagnato o perso da una creatura corrotta. */
async function onExhaustionChange(actor, delta) {
  if ( !delta || !isCorrupted(actor) ) return;
  const steps = Math.abs(delta);
  const roll = await new Roll(`${steps}d10`).evaluate();
  await roll.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `Corruzione da ruidium: l'indebolimento ${delta > 0 ? "sale" : "scende"} di ${steps}, danni psichici`
  });
  await actor.applyDamage([{ value: roll.total, type: "psychic" }]);
}

/* -------------------------------------------- */
/*  Uso del ruidium                             */
/* -------------------------------------------- */

/**
 * Consuma ruidium e risolve i tiri salvezza.
 * @param {Actor} actor
 * @param {object} config
 * @param {string} config.mode         "component" oppure una chiave di METAMAGIC.
 * @param {number} [config.spellLevel] Livello dell'incantesimo (serve per Incantesimo Gemello).
 * @param {number} [config.dc]
 */
async function useRuidium(actor, { mode = "component", spellLevel = 0, dc = DEFAULT_DC } = {}) {
  const isComponent = mode === "component";
  if ( !isComponent && !(mode in METAMAGIC) ) throw new Error(`${MODULE_ID} | opzione sconosciuta: ${mode}`);
  const ounces = isComponent ? 1 : metamagicCost(mode, spellLevel);
  const label = isComponent ? "componente materiale (500 mo)" : METAMAGIC[mode].label;

  const available = ruidiumOunces(actor);
  if ( available < ounces ) {
    ui.notifications.warn(`${actor.name} ha ${available} once di ruidium, ne servono ${ounces}.`);
    return null;
  }
  let item; // l'ultima pila toccata: lì tornano le once non usate
  let due = ounces;
  for ( const pile of ruidiumPiles(actor) ) {
    const taken = Math.min(pile.system.quantity, due);
    if ( !taken ) continue;
    await pile.update({ "system.quantity": pile.system.quantity - taken });
    item = pile;
    due -= taken;
  }

  // Un tiro salvezza per ogni oncia: la regola base ne chiede uno, la metamagia uno per oncia.
  const results = [];
  try {
    for ( let i = 0; i < ounces; i++ ) {
      const result = await corruptionSave(actor, { dc });
      if ( !result ) break;
      results.push(result);
    }
  } finally {
    // Tiro annullato o andato in errore: le once senza tiro salvezza tornano nell'inventario, che intanto può essere cambiato.
    const unused = ounces - results.length;
    if ( unused ) await item.update({ "system.quantity": item.system.quantity + unused });
  }
  const spent = results.length;
  if ( !spent ) return null;

  const failures = results.filter(r => !r.success).length;
  const list = results.map((r, i) => `<li>Oncia ${i + 1}: ${r.total} ${r.success ? "superato" : "fallito"}</li>`).join("");
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<h3>Ruidium: ${label}</h3>`
      + `<p>Once consumate: <strong>${spent}</strong> (ne restano ${ruidiumOunces(actor)}). CD ${dc}.</p>`
      + (spent < ounces ? `<p><em>Tiro annullato: ${ounces - spent} once restituite.</em></p>` : "")
      + `<ul>${list}</ul>`
      + (failures ? `<p><strong>${failures}</strong> livelli di indebolimento.</p>` : "<p>Nessuna conseguenza.</p>")
  });
  return { ounces: spent, results, failures };
}

/** Finestra per scegliere come usare il ruidium. */
async function promptRuidium(actor) {
  if ( !actor ) return ui.notifications.warn("Seleziona un token o assegna un personaggio al tuo utente.");
  const options = [`<option value="component">Componente materiale: 1 oncia, 1 tiro salvezza</option>`]
    .concat(Object.entries(METAMAGIC).map(([key, { label, cost }]) => {
      const text = typeof cost === "function" ? "once pari al livello dell'incantesimo" : `${cost} once`;
      return `<option value="${key}">${label}: ${text}</option>`;
    })).join("");
  const available = ruidiumOunces(actor);

  const data = await foundry.applications.api.DialogV2.input({
    window: { title: `Usare il ruidium: ${actor.name}` },
    content: `
      <p>Ruidium disponibile: <strong>${available}</strong> once.</p>
      <div class="form-group"><label>Uso</label>
        <div class="form-fields"><select name="mode">${options}</select></div></div>
      <div class="form-group"><label>Livello dell'incantesimo</label>
        <div class="form-fields"><input type="number" name="spellLevel" value="1" min="0" max="9" step="1"></div></div>
      <div class="form-group"><label>CD</label>
        <div class="form-fields"><input type="number" name="dc" value="${DEFAULT_DC}" min="1" step="1"></div></div>
      <p class="hint">Il ruidium aggiunge una sola opzione di metamagia per incantesimo. Uno stregone può
      aggiungerne un'altra, diversa, pagandola con i propri punti stregoneria.</p>`,
    ok: { label: "Usa il ruidium" }
  });
  if ( !data ) return null;
  return useRuidium(actor, { mode: data.mode, spellLevel: Number(data.spellLevel), dc: Number(data.dc) || DEFAULT_DC });
}

/* -------------------------------------------- */
/*  Grande finale dell'Emerald Grotto           */
/* -------------------------------------------- */

/** Nome della squadra dei personaggi: il primo attore di tipo gruppo, se c'è. */
function partyName() {
  return game.actors.find(a => a.type === "group")?.name ?? "I personaggi";
}

const RIVALS_TEAM = "Ayo Jabe e compagni";

const LOTTERY_TEAMS = [
  ["Le compagne di Maryl Bronzefang", 3],
  ["La ciurma del Crooked Tail", 2],
  ["Le Lame del Jumble", 2],
  ["I fratelli Uzga", 1]
];

/**
 * Estrae le due squadre della grande finale. Un biglietto per medaglia.
 * Se truccata, le prime due estratte sono sempre i personaggi e i rivali, in ordine casuale.
 * @param {Array<{name: string, medals: number}>} teams  La prima è i personaggi, la seconda i rivali.
 */
async function finaleLottery(teams, { rigged = true } = {}) {
  // Truccata: personaggi e rivali devono esserci comunque, con un nome e almeno un biglietto.
  if ( rigged ) teams = teams.map((t, i) => (i < 2)
    ? { name: t.name || [partyName(), RIVALS_TEAM][i], medals: Math.max(1, t.medals) } : t);
  const finalists = teams.slice(0, 2);
  teams = teams.filter(t => t.name && (t.medals > 0));
  const total = teams.reduce((n, t) => n + t.medals, 0);
  if ( teams.length < 2 ) return ui.notifications.warn("Servono almeno due squadre con almeno una medaglia.");

  let drawn;
  if ( rigged ) {
    drawn = finalists;
    if ( Math.random() < 0.5 ) drawn.reverse();
  } else {
    // Estrazione pesata senza reimmissione: una squadra uscita non può uscire di nuovo.
    const pool = [...teams];
    drawn = [];
    for ( let k = 0; k < 2; k++ ) {
      let r = Math.random() * pool.reduce((n, t) => n + t.medals, 0);
      const i = pool.findIndex(t => (r -= t.medals) < 0);
      drawn.push(pool.splice(i, 1)[0]);
    }
  }

  const rows = teams.map(t => `<tr><td>${esc(t.name)}</td><td>${t.medals}</td><td>${Math.round(t.medals / total * 100)}%</td></tr>`).join("");
  await ChatMessage.implementation.create({
    speaker: { alias: "Anziano Colbu Kaz" },
    sound: "sounds/drums.wav",
    content: `<h3>La lotteria della grande finale</h3>
      <table><thead><tr><th>Squadra</th><th>Biglietti</th><th>Probabilità</th></tr></thead><tbody>${rows}</tbody></table>
      <p>Colbu Kaz fruga nel vaso e tira fuori il primo gettone: <strong>${esc(drawn[0].name)}</strong>!</p>
      <p>Il secondo gettone è... <strong>${esc(drawn[1].name)}</strong>!</p>`
  });
  // Promemoria solo per il GM.
  if ( rigged ) await whisperGM("<p><em>Estrazione truccata: personaggi e rivali escono sempre.</em></p>");
  return drawn;
}

/** Finestra per impostare le squadre e le medaglie della lotteria. */
async function promptFinaleLottery() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può condurre la lotteria.");
  const teams = [[partyName(), 1], [RIVALS_TEAM, 5], ...LOTTERY_TEAMS];
  const rows = teams.map(([name, medals], i) => `
    <div class="form-group"><label>${i === 0 ? "Personaggi" : i === 1 ? "Rivali" : `Squadra ${i - 1}`}</label>
      <div class="form-fields">
        <input type="text" name="name${i}" value="${esc(name)}">
        <input type="number" name="medals${i}" value="${medals}" min="0" step="1" style="flex: 0 0 4em">
      </div></div>`).join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Grande finale: lotteria" },
    content: `<p>Nome della squadra e medaglie vinte (un biglietto per medaglia).</p>${rows}
      <div class="form-group"><label>Truccata</label>
        <div class="form-fields"><input type="checkbox" name="rigged" checked></div></div>
      <p class="hint">Truccata: personaggi e rivali escono comunque, ma la chat mostra un'estrazione credibile.</p>`,
    ok: { label: "Estrai" }
  });
  if ( !data ) return null;
  const list = teams.map((_, i) => ({ name: String(data[`name${i}`] ?? "").trim(), medals: Number(data[`medals${i}`]) || 0 }));
  return finaleLottery(list, { rigged: !!data.rigged });
}

/** La voce dell'Occhio di Smeraldo proclama i vincitori. */
async function emeraldAnnouncement(winner) {
  await ChatMessage.implementation.create({
    speaker: { alias: "L'Occhio di Smeraldo" },
    sound: "sounds/drums.wav",
    content: `<div style="text-align:center">
      <p style="font-size:1.6em;font-weight:bold;letter-spacing:0.05em;color:#1d7a3a">${esc(winner.toUpperCase())}</p>
      <p style="font-size:2em;font-weight:bold;letter-spacing:0.2em;color:#1d7a3a">VINCITORI</p>
      <p><em>La voce rimbomba nell'acqua fino alla riva. La parete sud della caverna frana: al suo posto, un passaggio inondato di luce dorata.</em></p>
    </div>`
  });
}

async function promptEmeraldAnnouncement() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può dare l'annuncio.");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Occhio di Smeraldo: l'annuncio" },
    content: `<div class="form-group"><label>Chi ha preso l'Occhio?</label>
      <div class="form-fields"><select name="who">
        <option value="party">${esc(partyName())}</option>
        <option value="rivals">I rivali</option>
        <option value="custom">Altro (scrivi sotto)</option>
      </select></div></div>
      <div class="form-group"><label>Nome della squadra</label>
        <div class="form-fields"><input type="text" name="custom" placeholder="Il nome che la voce proclama"></div></div>`,
    ok: { label: "Annuncia" }
  });
  if ( !data ) return;
  const custom = String(data.custom ?? "").trim();
  const winner = custom || ({ party: partyName(), rivals: RIVALS_TEAM })[data.who] || partyName();
  return emeraldAnnouncement(winner);
}

/* -------------------------------------------- */
/*  La visione dell'Apotheon                    */
/* -------------------------------------------- */

/** Ultima battuta di Alyxian: dalla più esplicita alla più enigmatica. */
const VISION_ENDINGS = {
  explicit: ["Esplicita", "Dovete trovarmi! Dovete portare il Gioiello alla Cisti di Avandra, dentro il Betrayers' Rise, sotto Bazzoxan!"],
  rise: ["Senza Bazzoxan", "Dovete trovarmi! Dovete portare il Gioiello alla Cisti di Avandra, dentro il Betrayers' Rise!"],
  cyst: ["Solo la Cisti", "Dovete trovarmi! Dovete portare il Gioiello alla Cisti di Avandra!"],
  jewel: ["Solo il Gioiello", "Dovete trovarmi! Portatemi il mio Gioiello!"]
};

/** Mostra a tutti la visione di E12, con l'ultima battuta scelta. */
async function apotheonVision(ending = "cyst") {
  const line = VISION_ENDINGS[ending]?.[1];
  if ( !line ) throw new Error(`${MODULE_ID} | finale della visione sconosciuto: ${ending}`);
  await ChatMessage.implementation.create({
    speaker: { alias: "Alyxian" },
    content: `<div style="font-style:italic">
      <p>La luce attorno al piedistallo si affievolisce mentre dall'amuleto si leva una figura spettrale, un uomo umano. Indossa un'armatura di cuoio e un mantello rosso a brandelli, e porta uno scudo. Il viso, incorniciato da capelli castani e ricci, ha un'espressione malinconica. Implora: «Sono prigioniero. Vi prego, aiutatemi.»</p>
      <p>All'improvviso il terreno sparisce sotto i vostri piedi e precipitate, rotolando in un vortice di luce dorata. Cadete sempre più giù, più giù, più giù, poi vi fermate di colpo. La luce dorata si spegne e vi ritrovate sospesi in una distesa nera come la pece. Sentite l'acqua che vi sostiene. In lontananza compare una luce vermiglia, che illumina il guerriero malinconico, incatenato al suolo da ripugnanti filamenti di una sostanza carnosa e cremisi.</p>
      <p>Alza lo sguardo al cielo e, tra i singhiozzi, riesce a dire: «Tessitrice della Luna, ti scongiuro. Guida chi ha il potere di salvarmi nel luogo dove ti pregai la prima volta.» Si guarda attorno, e i suoi occhi si posano su di voi. «Oh, dèi, eccovi! Il mio nome è Alyxian. Sono perduto nelle tenebre. <strong>${line}</strong>»</p>
      <p>Sentite la coscienza abbandonarvi, come se la pressione dell'acqua vi schiacciasse la vita fuori dal corpo. La voce di Alyxian è l'ultima cosa che udite prima di svenire. «Salvatemi. Vi prego.»</p>
    </div>`
  });
  // Promemoria solo per il GM.
  await whisperGM("<p><em>Visione universale: la vedono tutti quelli che sono nell'Emerald Grotto, rivali compresi. "
      + "Tutti svengono per 1 minuto; chi è sott'acqua non annega.</em></p>");
}

async function promptApotheonVision() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può mostrare la visione.");
  const options = Object.entries(VISION_ENDINGS).map(([key, [label]]) => selectOption(key, label, "cyst")).join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Visione dell'Apotheon" },
    content: `<div class="form-group"><label>Ultima battuta</label>
      <div class="form-fields"><select name="ending">${options}</select></div></div>
      <p class="hint">Più è enigmatica, più ricerche dovranno fare i personaggi prima di partire per Bazzoxan.</p>`,
    ok: { label: "Mostra la visione" }
  });
  if ( !data ) return;
  return apotheonVision(data.ending);
}

/* -------------------------------------------- */
/*  Gli studiosi di Ank'Harel                   */
/* -------------------------------------------- */

const SCHOLARS = {
  prolix: { name: "Prolix Yusaf", faction: "Allegiance", table: "REMIXPROLIXDOVE1", actor: "ODY3ZTU3NDYxZjY4" },
  question: { name: "Question", faction: "Cobalt Soul", table: "REMIXQUESTDOVE01", actor: "OWE2OWE0ZWUxMTll" },
  aloysia: { name: "Aloysia Telfan", faction: "Consortium", table: "REMIXALOYSDOVE01", actor: "M2NhMTZkYTIwNGI0" }
};

const ATTITUDES = { friendly: "amichevole", indifferent: "indifferente", hostile: "ostile" };

/** Il colpo al Gioiello, un piano per ciascun ricercatore. «Dove» si tira a caso. */
const HEISTS = {
  prolix: {
    where: [
      "Al Ready Room, di notte, mentre i personaggi dormono.",
      "Al ritorno dal Betrayers' Rise, quando i personaggi sono stanchi e feriti."
    ],
    how: "Un furto. Un ordine falso di Verin, con il sigillo copiato, requisisce il Gioiello «per esame arcano»: due soldati in buona fede lo vengono a ritirare.",
    allies: "Soldati ingannati e i fratelli Allerton (Reynard per soldi, Sebastian perché non sa dire di no al fratello).",
    escape: "La sua tavoletta del teletrasporto. Lascia una lettera di scuse, sincere: «Non era niente di personale. Era l'Allegiance.»"
  },
  question: {
    where: [
      "Al tempio fatiscente, dove i personaggi si sentono al sicuro con lei.",
      "Al Wall of the Unforgotten, durante un'offerta per i caduti."
    ],
    how: "Chiede di disegnare il Gioiello un'ultima volta e lo scambia con una copia di carta e ottone. Nell'album, aperto sul tavolo, restano gli schizzi preparatori della copia.",
    allies: "I superstiti della spedizione del Cobalt Soul, se i personaggi li hanno salvati; Foghome, se lo convince; Kalym, che chiude un occhio.",
    escape: "Non ha una tavoletta: ruba quella di Prolix o lo convince a partire con lei. Se non ci riesce, scappa a piedi verso la costa."
  },
  aloysia: {
    where: [
      "Nel Betrayers' Rise, in R16 (la scena «Scontro per il gioiello» del libro).",
      "All'uscita dal Betrayers' Rise, prima che i personaggi tornino in città.",
      "A Bazzoxan in pieno giorno, durante il prossimo attacco delle bocche gorgoglianti, quando tutti guardano altrove."
    ],
    how: "Un assalto, preceduto da un'offerta che non si può rifiutare. Se i personaggi rifiutano, attacca.",
    allies: "Mercenari dello Xhorhas; se il primo tentativo fallisce, una squadra del Consortium da Ank'Harel (due o tre occult initiate).",
    escape: "La terza tavoletta del teletrasporto."
  }
};

/**
 * Che cosa fanno i rivali, a seconda di come stanno con il ricercatore.
 * Come in «Il nemico tra gli studiosi»: chi è indifferente si unisce se ce l'ha con i personaggi, o se viene pagato.
 */
const HEIST_RIVALS = {
  friendly: "I rivali stanno dalla sua parte: partecipano al colpo, o almeno coprono la fuga.",
  indifferent: "I rivali restano a guardare, a meno che non ce l'abbiano con i personaggi o che qualcuno li paghi. "
    + "Chi offre di più se li compra, da una parte o dall'altra.",
  hostile: "I rivali stanno dall'altra parte: possono avvertire i personaggi, o mettersi in mezzo per conto loro."
};

function gmIds() {
  return game.users.filter(u => u.isGM).map(u => u.id);
}

/** Un messaggio in chat visibile solo ai GM; data aggiunge altri campi (per esempio i tiri). */
const whisperGM = (content, data = {}) => ChatMessage.implementation.create({ content, whisper: gmIds(), ...data });

/** Un atteggiamento valido, oppure indifferente. */
const attitudeOr = x => (x in ATTITUDES ? x : "indifferent");

/** Il link a un attore del mondo ({ actor, name }), o solo il nome se l'attore manca. */
const actorLink = ({ actor, name }) => (game.actors.get(actor) ? `@UUID[Actor.${actor}]{${name}}` : name);

function getScholarAttitudes() {
  const saved = game.settings.get(MODULE_ID, "scholarAttitudes") ?? {};
  return Object.fromEntries(Object.keys(SCHOLARS).map(key => [key, {
    party: attitudeOr(saved[key]?.party),
    rivals: attitudeOr(saved[key]?.rivals)
  }]));
}

const scholarLink = key => actorLink(SCHOLARS[key]);

/** Tira le tabelle «Dov'è…?» e manda al GM dove si trova ciascun ricercatore. */
async function scholarsWhereabouts() {
  const entries = Object.entries(SCHOLARS);
  const missing = entries.filter(([, { table }]) => !game.tables.get(table)).map(([, { name }]) => name.split(" ")[0]);
  if ( missing.length ) {
    ui.notifications.warn(`Mancano le tabelle di ${missing.join(", ")}: ${rebuildHint(5)}`);
    return null;
  }
  const rows = await Promise.all(entries.map(async ([key, { table }]) =>
    `<li><strong>${scholarLink(key)}</strong>: ${await drawText(table) ?? "?"}</li>`));
  await whisperGM(`<h3>Studiosi: dove sono adesso</h3><ul>${rows.join("")}</ul>`);
  return rows;
}

/** Riepilogo privato degli atteggiamenti: chi porta i personaggi ad Ank'Harel, chi tenterà il colpo. */
async function scholarAttitudesReport() {
  const attitudes = getScholarAttitudes();
  const rows = Object.entries(attitudes).map(([key, { party, rivals }]) =>
    `<tr><td>${scholarLink(key)} (${SCHOLARS[key].faction})</td><td>${ATTITUDES[party]}</td><td>${ATTITUDES[rivals]}</td></tr>`).join("");
  const keys = Object.keys(attitudes);
  const names = list => list.map(k => SCHOLARS[k].name).join(", ") || "nessuno";
  const friends = keys.filter(k => attitudes[k].party === "friendly");
  const enemies = keys.filter(k => attitudes[k].party === "hostile");
  const rivalFriends = keys.filter(k => attitudes[k].rivals === "friendly");
  await whisperGM(`<h3>Studiosi: atteggiamenti</h3>
      <table><thead><tr><th>Ricercatore</th><th>Personaggi</th><th>Rivali</th></tr></thead><tbody>${rows}</tbody></table>
      <p><strong>Possono portare i personaggi ad Ank'Harel:</strong> ${names(friends)}.</p>
      <p><strong>Possono portare i rivali:</strong> ${names(rivalFriends)}.</p>
      <p><strong>Candidati al colpo al Gioiello:</strong> ${names(enemies)}.</p>`);
}

async function promptScholarAttitudes() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può segnare gli atteggiamenti.");
  const attitudes = getScholarAttitudes();
  const select = (name, value) => `<select name="${name}">${selectOptions(ATTITUDES, value)}</select>`;
  const rows = Object.entries(SCHOLARS).map(([key, { name }]) => `
    <fieldset><legend>${name}</legend>
      <div class="form-group"><label>Verso i personaggi</label>
        <div class="form-fields">${select(`${key}.party`, attitudes[key].party)}</div></div>
      <div class="form-group"><label>Verso i rivali</label>
        <div class="form-fields">${select(`${key}.rivals`, attitudes[key].rivals)}</div></div>
    </fieldset>`).join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Studiosi: atteggiamenti" },
    content: rows,
    ok: { label: "Salva" }
  });
  if ( !data ) return;
  const expanded = foundry.utils.expandObject(data);
  await game.settings.set(MODULE_ID, "scholarAttitudes", Object.fromEntries(Object.keys(SCHOLARS).map(key => [key, {
    party: expanded[key]?.party ?? "indifferent",
    rivals: expanded[key]?.rivals ?? "indifferent"
  }])));
  return scholarAttitudesReport();
}

/** Manda al GM un piano pronto per il colpo al Gioiello del ricercatore nemico. */
async function heistPlan(key) {
  const heist = HEISTS[key];
  if ( !heist ) throw new Error(`${MODULE_ID} | ricercatore sconosciuto: ${key}`);
  const rivals = getScholarAttitudes()[key].rivals;
  const where = heist.where[Math.floor(Math.random() * heist.where.length)];
  await whisperGM(`<h3>Il colpo al Gioiello: ${scholarLink(key)}</h3>
      <p><strong>Dove:</strong> ${where}</p>
      <p><strong>Come:</strong> ${heist.how}</p>
      <p><strong>Con chi:</strong> ${heist.allies}</p>
      <p><strong>I rivali</strong> (${ATTITUDES[rivals]}): ${HEIST_RIVALS[rivals]}</p>
      <p><strong>Come scappa:</strong> ${heist.escape}</p>
      <p class="hint">Se è più naturale, gioca il colpo ad Ank'Harel, appena arrivati.</p>`);
}

async function promptHeistPlan() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può preparare il colpo.");
  const attitudes = getScholarAttitudes();
  // Proposta: il primo ostile ai personaggi, altrimenti Aloysia come nel libro.
  const suggested = Object.keys(SCHOLARS).find(k => attitudes[k].party === "hostile") ?? "aloysia";
  const options = Object.entries(SCHOLARS).map(([key, { name }]) =>
    selectOption(key, `${name} (${ATTITUDES[attitudes[key].party]})`, suggested)).join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Studiosi: il colpo al Gioiello" },
    content: `<div class="form-group"><label>Il nemico</label>
      <div class="form-fields"><select name="enemy">${options}</select></div></div>
      <p class="hint">Tra parentesi l'atteggiamento verso i personaggi, da «Studiosi: atteggiamenti».</p>`,
    ok: { label: "Prepara il piano" }
  });
  if ( !data ) return;
  return heistPlan(data.enemy);
}

/* -------------------------------------------- */
/*  Blocco 6: Betrayers' Rise                   */
/* -------------------------------------------- */

const RISE_TABLE = "REMIXRIVALIRISE1";
const CROSSING_TABLE = "REMIXTRAVERSATA1";

/** Le cinque cose che i rivali possono fare in un dato momento (pagina «Gestire i rivali»). */
const RIVAL_MODES = {
  together: ["Lavorano con i personaggi", "Entrano con loro. Nessuna scena da preparare: fai discutere i rivali a ogni bivio "
    + "e lascia che uno di loro trovi un indizio prima dei personaggi."],
  follow: ["Li seguono per aiutarli", "Entrano dopo, convinti che i personaggi non ce la faranno da soli. "
    + "Si fanno vedere quando le cose si mettono male, e se ne vantano per settimane."],
  own: ["Cercano per conto loro", "Vogliono arrivare per primi al luogo di preghiera e parlare con Alyxian a modo loro. "
    + "Con i personaggi sono una gara, non una guerra."],
  leave: ["Se ne sono andati", "Non sono nel Rise. Al ritorno a Bazzoxan i personaggi trovano un biglietto, o una voce: "
    + "dove sono andati e perché."],
  take: ["Vogliono il Gioiello", "Entrano per prenderlo, con le buone o con le cattive. Tengono d'occhio i personaggi "
    + "e colpiscono quando sono stanchi: dopo un combattimento, o in R16 subito dopo la visione."]
};

/** Modalità in cui i rivali sono nel Rise per conto loro: solo qui servono un incontro e la guerra per procura. */
const RIVALS_APART = ["follow", "own", "take"];

/** Come guida ciascuno studioso nella traversata (opzione «La guida»). */
const GUIDES = {
  prolix: "Ha le mappe copiate all'Aurora Watch, tutte sbagliate in modo diverso, e le consulta a ogni bivio. "
    + "Conta i passi ad alta voce, si ferma a misurare tutto e chiede ai personaggi di fargli luce.",
  question: "Cammina davanti, disegna mentre cammina e sa dove sono morti i suoi compagni. Quando ci passano accanto "
    + "si ferma un momento, poi riparte senza dire niente. Racconta la battaglia dei Barbed Fields come se l'avesse vista.",
  aloysia: "Conosce la strada fino a dove è arrivata da sola, poi improvvisa e non lo ammette. Raccoglie ogni scheggia "
    + "rossa che trova. Tra la strada sicura e quella con il ruidium sceglie sempre la seconda."
};

/**
 * Pesca un risultato da una tabella del modulo, se serve solo tra quelli adatti a una modalità.
 * @returns {Promise<string|null>}  Il testo del risultato, oppure null se la tabella manca.
 */
async function drawText(tableId, { mode } = {}) {
  const table = game.tables.get(tableId);
  if ( !table ) return null;
  let results = table.results.contents;
  if ( mode ) results = results.filter(r => r.getFlag(MODULE_ID, "modes")?.includes(mode) ?? true);
  if ( !results.length ) return null;
  let pick = Math.random() * results.reduce((sum, r) => sum + r.weight, 0);
  const result = results.find(r => (pick -= r.weight) < 0) ?? results.at(-1);
  return result.description;
}

/** Come rimediare quando manca un pezzo di un blocco: rifare il suo diario. */
const rebuildHint = block => `lancia «Remix: crea un diario» e scegli «Remix: blocco ${block}».`;

/** Il testo da mostrare quando manca una tabella del modulo. */
function missingTable(name, block) {
  return `<em>Manca la tabella «${name}»: ${rebuildHint(block)}</em>`;
}

/** Manda al GM chi muove i rivali nel Betrayers' Rise, che cosa vogliono e dove si incontrano. */
async function risePlan(mode, employer) {
  if ( !(mode in RIVAL_MODES) ) throw new Error(`${MODULE_ID} | modalità sconosciuta: ${mode}`);
  const [label, advice] = RIVAL_MODES[mode];
  const lines = [`<p><strong>Che cosa fanno:</strong> ${label}. ${advice}</p>`];
  if ( mode !== "leave" ) {
    if ( employer in SCHOLARS ) {
      lines.push(`<p><strong>Per chi lavorano:</strong> ${scholarLink(employer)} (${SCHOLARS[employer].faction}).</p>`);
      const attitudes = getScholarAttitudes();
      const others = Object.keys(SCHOLARS).filter(k => (k !== employer) && (attitudes[k].party === "friendly"));
      if ( RIVALS_APART.includes(mode) && others.length ) lines.push("<p><strong>Guerra per procura:</strong> "
        + `i personaggi stanno con ${others.map(scholarLink).join(" e ")}. Due squadre, due committenti, un solo Gioiello.</p>`);
    }
    else lines.push("<p><strong>Per chi lavorano:</strong> per nessuno, o almeno così dicono.</p>");
  }
  if ( RIVALS_APART.includes(mode) ) {
    const where = await drawText(RISE_TABLE, { mode });
    lines.push(`<p><strong>Dove li incontrate:</strong> ${where ?? missingTable("Rivali nel Betrayers' Rise", 6)}</p>`);
  }
  await whisperGM(`<h3>Betrayers' Rise: i rivali</h3>${lines.join("")}`);
}

async function promptRisePlan() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const attitudes = getScholarAttitudes();
  // Proposta: chi è amico dei rivali ma non dei personaggi (così c'è la guerra per procura), poi qualunque amico dei rivali.
  const keys = Object.keys(SCHOLARS);
  const suggested = keys.find(k => (attitudes[k].rivals === "friendly") && (attitudes[k].party !== "friendly"))
    ?? keys.find(k => attitudes[k].rivals === "friendly") ?? "";
  const modes = Object.entries(RIVAL_MODES).map(([k, [label]]) => selectOption(k, label, "follow")).join("");
  const employers = [selectOption("", "Nessuno", suggested), ...Object.entries(SCHOLARS).map(([k, { name }]) =>
    selectOption(k, `${name} (${ATTITUDES[attitudes[k].rivals]} con i rivali)`, suggested))].join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Betrayers' Rise: i rivali" },
    content: `<div class="form-group"><label>Che cosa fanno</label>
        <div class="form-fields"><select name="mode">${modes}</select></div></div>
      <div class="form-group"><label>Per chi lavorano</label>
        <div class="form-fields"><select name="employer">${employers}</select></div></div>
      <p class="hint">Gli atteggiamenti vengono da «Studiosi: atteggiamenti».</p>`,
    ok: { label: "Prepara la scena" }
  });
  if ( !data ) return;
  return risePlan(data.mode, data.employer);
}

/** La traversata del Rise con una guida: tappe del montaggio pescate senza ripetizioni, mandate al GM. */
async function riseCrossing(guide, stops = 3) {
  const lines = [];
  if ( guide in GUIDES ) lines.push(`<p><strong>La guida:</strong> ${scholarLink(guide)}. ${GUIDES[guide]}</p>`);
  else lines.push("<p><strong>Senza guida:</strong> i personaggi si orientano con gli appunti rubati a uno studioso. "
    + "A ogni tappa, una prova di Saggezza (Sopravvivenza) con CD 15: se fallisce, la tappa costa un incontro in più "
    + "(tabella «Incontri nel Betrayers' Rise» del libro).</p>");
  const table = game.tables.get(CROSSING_TABLE);
  if ( table ) {
    const pool = table.results.contents.map(r => r.description);
    const picked = [];
    for ( let i = Math.clamp(stops, 1, pool.length); i > 0; i-- ) {
      picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    lines.push(`<ol>${picked.map(t => `<li>${t}</li>`).join("")}</ol>`);
  }
  else lines.push(`<p>${missingTable("Traversata del Betrayers' Rise", 6)}</p>`);
  lines.push("<p>Alla fine del montaggio si torna al tempo reale: i personaggi sono sul ponte di R1, "
    + "all'ingresso della Cisti di Avandra.</p>");
  await whisperGM(`<h3>Betrayers' Rise: la traversata</h3>${lines.join("")}`);
}

async function promptRiseCrossing() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const attitudes = getScholarAttitudes();
  // Proposta: il primo studioso amichevole verso i personaggi.
  const suggested = Object.keys(SCHOLARS).find(k => attitudes[k].party === "friendly") ?? "";
  const guides = [...Object.entries(SCHOLARS).map(([k, { name }]) =>
    selectOption(k, `${name} (${ATTITUDES[attitudes[k].party]})`, suggested)),
    selectOption("", "Nessuno: usano appunti rubati", suggested)].join("");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Betrayers' Rise: la traversata" },
    content: `<div class="form-group"><label>La guida</label>
        <div class="form-fields"><select name="guide">${guides}</select></div></div>
      <div class="form-group"><label>Tappe</label>
        <div class="form-fields"><input type="number" name="stops" value="3" min="1" max="8" step="1"></div></div>`,
    ok: { label: "Prepara la traversata" }
  });
  if ( !data ) return;
  return riseCrossing(data.guide, Number(data.stops) || 3);
}

/* -------------------------------------------- */
/*  Blocco 7: Cael Morrow                       */
/* -------------------------------------------- */

const CAEL_TABLE = "REMIXCAELINCONT1";
const TRACES_TABLE = "REMIXCAELTRACCE1";
const CAEL_PAGE = "Mappa a punti di Cael Morrow";

/** Livelli di allerta dell'Allegiance (pagina «Accesso a Cael Morrow e sicurezza»). */
const ALERT_LEVELS = [
  ["Calma", "Chi ha il distintivo passa con poche domande."],
  ["Sospetto", "Distintivi controllati anche nelle gallerie, nessuno scavatore da solo."],
  ["Allerta", "Pattuglie nelle gallerie e sui percorsi segnalati, rinforzi dal Crystal Chateau entro un giorno."],
  ["Serrata", "Gallerie spente tranne quelle del campo base e dell'Avamposto, Pozzo chiuso, Cryon all'Avamposto."]
];

/**
 * Un file del modulo letto una sola volta. Se la lettura fallisce si riprova alla chiamata successiva.
 * @returns {() => Promise<any>}
 */
function cachedText(path, transform = text => text) {
  let cache;
  return () => cache ??= fetchText(path).then(transform).catch(err => {
    cache = null;
    throw err;
  });
}

/** Come cachedText, per un file JSON. */
const cachedJson = (path, transform = data => data) => cachedText(path, text => transform(JSON.parse(text)));

/** Nodi, percorsi e fazioni del pointcrawl, letti una volta da journal/cael-morrow.json. */
const caelMap = cachedJson("journal/cael-morrow.json", data => {
  data.nodeById = new Map(data.nodes.map(n => [n.id, n]));
  const keys = new Set(data.paths.map(pathKey));
  for ( const n of data.nodes ) {
    for ( const k of n.hazard?.flood ?? [] ) if ( !keys.has(k) ) console.warn(`${MODULE_ID} | ${n.id}: il percorso ${k} non esiste`);
  }
  return data;
});

const pathKey = p => `${p.a}|${p.b}`;
const touches = (p, id) => (p.a === id) || (p.b === id);
const otherEnd = (p, id) => (p.a === id ? p.b : p.a);
const hoursText = h => (h === 1 ? "1 ora" : `${h} ore`);

/** Lo stato salvato, completato con i valori iniziali del file dati dove manca. */
async function getCaelState() {
  const data = await caelMap();
  const saved = game.settings.get(MODULE_ID, "caelMorrow") ?? {};
  const nodes = Object.fromEntries(data.nodes.map(n => {
    const s = saved.nodes?.[n.id] ?? {};
    return [n.id, {
      control: ("control" in s) ? (s.control in data.factions ? s.control : "") : n.control,
      known: Array.isArray(s.known) ? s.known.filter(k => k in data.factions) : [...n.known]
    }];
  }));
  const paths = Object.fromEntries(data.paths.map(p => {
    const type = saved.paths?.[pathKey(p)];
    return [pathKey(p), type in data.pathTypes ? type : p.type];
  }));
  const party = saved.party ?? {};
  const traveled = party.traveled ?? [];
  return {
    nodes, paths,
    party: {
      node: party.node in nodes ? party.node : data.start,
      hours: Number(party.hours) || 0,
      visited: party.visited ?? [data.start],
      traveled,
      // Un percorso nascosto già seguito è per forza scoperto.
      discovered: [...new Set([...(party.discovered ?? []), ...traveled])]
    },
    alert: Math.clamp(Number(saved.alert) || 0, 0, ALERT_LEVELS.length - 1)
  };
}

/** Salva solo ciò che differisce dal file dati, così le correzioni al JSON valgono anche a partita iniziata. */
async function setCaelState(state) {
  const data = await caelMap();
  const nodes = {};
  for ( const n of data.nodes ) {
    const s = state.nodes[n.id];
    const diff = {};
    if ( s.control !== n.control ) diff.control = s.control;
    const known = [...s.known].sort();
    if ( known.join() !== [...n.known].sort().join() ) diff.known = known;
    if ( !foundry.utils.isEmpty(diff) ) nodes[n.id] = diff;
  }
  const paths = {};
  for ( const p of data.paths ) {
    const type = state.paths[pathKey(p)];
    if ( type !== p.type ) paths[pathKey(p)] = type;
  }
  return game.settings.set(MODULE_ID, "caelMorrow", { nodes, paths, party: state.party, alert: state.alert });
}

/** Un percorso nascosto si può seguire solo dopo averlo scoperto. */
const pathUsable = (p, state) => !p.hidden || state.party.discovered.includes(pathKey(p));

/** Il tipo di un percorso adesso: quello salvato, salvo le gallerie spente dalla serrata (restano accese quelle dei punti sealedExempt). */
function effectiveType(data, p, state) {
  const type = state.paths[pathKey(p)];
  if ( (type === "galleria") && (state.alert >= 3) && !data.nodeById.get(p.a).sealedExempt && !data.nodeById.get(p.b).sealedExempt ) return "sommerso";
  return type;
}

/** La CD della prova di orientamento, oppure null se non serve. */
function navigationDC(p, type, state) {
  if ( type === "galleria" ) return null;
  if ( type === "segnalato" ) {
    if ( !p.marker ) return null;
    const ends = [state.nodes[p.a].control, state.nodes[p.b].control];
    return ends.includes(p.marker) ? null : 10;
  }
  return (p.hidden && !state.party.traveled.includes(pathKey(p))) ? 15 : 13;
}

/** Il numero massimo su 1d6 che dà un incontro, per ogni ora di viaggio. */
function encounterThreshold(data, type, state, { light }) {
  let n = data.pathTypes[type].encounter;
  if ( (state.alert >= 2) && (type !== "sommerso") ) n += 1;
  if ( light && (type !== "galleria") ) n += 1;
  return n;
}

function pathHours(p, from, type, { noSwim }) {
  const hours = ((from === p.b) && p.hoursBack) ? p.hoursBack : p.hours;
  return (noSwim && (type === "sommerso")) ? hours * 2 : hours;
}

/** La pagina «Mappa a punti di Cael Morrow» del blocco 7, se il diario esiste. */
const caelPage = () => modulePage("28-mappa-a-punti.html");

/** Il titolo di un punto nella pagina «Mappa a punti»: link e note della scena puntano lì. */
const nodeTitle = node => `${node.code}: ${node.name}`;

/** Link alla descrizione di un punto nella pagina «Mappa a punti», se il diario del blocco 7 esiste. */
function nodeLink(node) {
  const title = nodeTitle(node);
  const page = caelPage();
  if ( !page ) return title;
  return `@UUID[${page.uuid}#${foundry.documents.JournalEntryPage.slugifyHeading(title)}]{${title}}`;
}

/**
 * Un tratto di viaggio dal punto in cui si trova il gruppo a un punto vicino.
 * @param {object} options
 * @param {string} options.to                 Id del punto di destinazione.
 * @param {string} [options.navigator]        Id dell'attore che guida: tira Saggezza (Sopravvivenza).
 * @param {string} [options.outcome]          Senza guida: "success" o "fail", deciso dal GM.
 * @param {boolean} [options.noSwim]          Qualcuno non ha velocità di nuotare: i tratti sommersi durano il doppio.
 * @param {boolean} [options.light]           Il gruppo viaggia con una luce accesa.
 * @param {boolean} [options.advanceTime]     Fa avanzare l'orologio del mondo.
 * @param {boolean} [options.trace]           Pesca una traccia delle fazioni all'arrivo.
 */
function caelTravel(options) {
  return queued("cael", () => travelLeg(options));
}

async function travelLeg({ to, navigator, outcome = "success", noSwim = false, light = true, advanceTime = false, trace = false }) {
  const data = await caelMap();
  const state = await getCaelState();
  const from = state.party.node;
  const nodes = data.nodeById;
  const path = data.paths.find(p => touches(p, from) && touches(p, to) && (from !== to));
  if ( !path ) throw new Error(`${MODULE_ID} | nessun percorso da ${from} a ${to}`);
  if ( !pathUsable(path, state) ) {
    ui.notifications.warn(`Il percorso ${path.a}-${path.b} è nascosto e il gruppo non l'ha ancora scoperto.`);
    return null;
  }
  const lines = [];
  const rolls = [];
  const intended = nodes.get(to);

  // Orientamento: il tiro resta al GM, perché chi si perde non se ne accorge
  const type = effectiveType(data, path, state);
  const dc = navigationDC(path, type, state);
  let success = true;
  if ( dc ) {
    const actor = game.actors.get(navigator);
    if ( actor ) {
      const result = await actor.rollSkill({ skill: "sur", target: dc }, { configure: false }, { create: false });
      const roll = Array.isArray(result) ? result[0] : result;
      if ( !roll ) return null;
      rolls.push(roll);
      success = roll.total >= dc;
      lines.push(`<p><strong>Orientamento:</strong> ${esc(actor.name)} fa ${roll.total} contro CD ${dc}: ${success ? "riuscita" : "fallita"}.</p>`);
    } else {
      success = outcome !== "fail";
      lines.push(`<p><strong>Orientamento:</strong> CD ${dc}, ${success ? "riuscita" : "fallita"} (deciso dal GM).</p>`);
    }
  }

  // Il tratto percorso davvero. Chi si perde segue un altro percorso sommerso che parte dallo stesso punto,
  // oppure gira in tondo per un'ora e torna dove era partito (path null).
  const legOf = p => {
    const t = effectiveType(data, p, state);
    return { path: p, dest: otherEnd(p, from), type: t, hours: pathHours(p, from, t, { noSwim }) };
  };
  let leg = legOf(path);
  if ( !success ) {
    const others = data.paths.filter(p => (p !== path) && touches(p, from)
      && (effectiveType(data, p, state) === "sommerso") && pathUsable(p, state));
    if ( others.length ) {
      leg = legOf(others[Math.floor(Math.random() * others.length)]);
      lines.push(`<p><strong>Si perdono.</strong> Credono di andare verso ${intended.code}, invece arrivano a ${nodes.get(leg.dest).code}. `
        + "Descrivi l'arrivo come se fosse il posto giusto, finché i giocatori non se ne accorgono.</p>");
    } else {
      leg = { path: null, dest: from, type, hours: 1 };
      lines.push("<p><strong>Si perdono.</strong> Girano in tondo per un'ora e tornano al punto di partenza.</p>");
    }
  }
  const { dest, hours } = leg;
  lines.unshift(`<p><strong>Da</strong> ${nodes.get(from).code} <strong>verso</strong> ${intended.code}: `
    + `${data.pathTypes[leg.type].name.toLowerCase()}, ${hoursText(hours)}.</p>`);

  // Incontri, ora per ora: un dado per ogni ora
  const threshold = encounterThreshold(data, leg.type, state, { light });
  const encounterRoll = await new Roll(`${hours}d6`).evaluate();
  rolls.push(encounterRoll);
  const faces = encounterRoll.dice[0].results.map(r => r.result);
  const encounters = [];
  for ( const [i, face] of faces.entries() ) {
    if ( face > threshold ) continue;
    const text = await drawText(CAEL_TABLE, { mode: leg.type }) ?? missingTable("Incontri nel pointcrawl di Cael Morrow", 7);
    encounters.push(`<li><strong>Ora ${i + 1}:</strong> ${text}</li>`);
  }
  const rule = `1-${threshold} su 1d6 a ogni ora; dadi: ${faces.join(", ")}`;
  lines.push(encounters.length ? `<p><strong>Incontri</strong> (${rule}):</p><ul>${encounters.join("")}</ul>`
    : `<p><strong>Incontri:</strong> nessuno (${rule}).</p>`);

  // Pericoli del punto d'arrivo (la chiave di volta di M5a): un tiro a ogni arrivo, finché i percorsi non sono già allagati
  const arrival = nodes.get(dest);
  const hazard = arrival.hazard;
  if ( hazard?.flood.some(k => state.paths[k] !== "sommerso") ) {
    const roll = await new Roll(hazard.roll).evaluate();
    rolls.push(roll);
    if ( roll.total <= hazard.on ) {
      for ( const k of hazard.flood ) state.paths[k] = "sommerso";
      lines.push(`<p><strong>${hazard.name}:</strong> ${roll.total} su ${hazard.roll}. ${hazard.text}</p>`);
    } else {
      lines.push(`<p><strong>${hazard.name}:</strong> ${roll.total} su ${hazard.roll}, regge.</p>`);
    }
  }

  // Arrivo
  const control = state.nodes[dest].control;
  lines.push(`<p><strong>Arrivo:</strong> ${nodeLink(arrival)}. Controllo: ${control ? data.factions[control].name : "nessuno"}.</p>`);
  const firstVisit = !state.party.visited.includes(dest);
  if ( firstVisit ) lines.push("<p>È la prima volta che i personaggi ci arrivano.</p>");
  if ( trace ) {
    const text = await drawText(TRACES_TABLE) ?? missingTable("Tracce delle fazioni a Cael Morrow", 7);
    lines.push(`<p><strong>Traccia:</strong> ${text}</p>`);
  }
  if ( state.alert ) lines.push(`<p><strong>Allerta ${state.alert}, ${ALERT_LEVELS[state.alert][0]}:</strong> ${ALERT_LEVELS[state.alert][1]}</p>`);

  state.party.node = dest;
  state.party.hours += hours;
  if ( firstVisit ) state.party.visited.push(dest);
  // Si tiene traccia solo dei percorsi nascosti: getCaelState li conta anche come scoperti.
  if ( leg.path?.hidden && !state.party.traveled.includes(pathKey(leg.path)) ) state.party.traveled.push(pathKey(leg.path));
  await setCaelState(state);
  if ( advanceTime ) await game.time.advance(hours * 3600);

  lines.push(`<p class="hint">Ore passate a Cael Morrow dall'ultimo azzeramento: ${state.party.hours}.</p>`);
  await whisperGM(`<h3>Cael Morrow: viaggio</h3>${lines.join("")}`, { rolls });
  return { from, to, dest, hours, success };
}

async function promptCaelTravel() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const data = await caelMap();
  const state = await getCaelState();
  const from = state.party.node;
  const nodes = data.nodeById;
  const usable = data.paths.filter(p => touches(p, from) && pathUsable(p, state));
  if ( !usable.length ) {
    ui.notifications.warn(`Da ${nodes.get(from).code} non parte nessun percorso conosciuto: segna come scoperto un percorso `
      + "nascosto, o sposta il gruppo, in «Cael Morrow: fazioni e allerta».");
    return null;
  }
  const exits = usable.map(p => {
    const type = effectiveType(data, p, state);
    const hours = pathHours(p, from, type, {});
    const other = nodes.get(otherEnd(p, from));
    let tag = "";
    if ( p.hidden ) tag = state.party.traveled.includes(pathKey(p)) ? " [nascosto]" : " [nascosto, mai percorso]";
    return selectOption(other.id, `${other.code} ${other.name} (${data.pathTypes[type].name.toLowerCase()}, ${hoursText(hours)})${tag}`);
  }).join("");
  const navigators = game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner)
    .map(a => selectOption(a.id, a.name)).join("");
  const data2 = await foundry.applications.api.DialogV2.input({
    window: { title: `Cael Morrow: viaggio da ${nodes.get(from).code}` },
    content: `<p>Il gruppo è a <strong>${nodes.get(from).code} ${nodes.get(from).name}</strong>. Per spostarlo altrove senza viaggiare usa «Cael Morrow: fazioni e allerta».</p>
      <div class="form-group"><label>Verso</label><div class="form-fields"><select name="to">${exits}</select></div></div>
      <div class="form-group"><label>Chi guida</label><div class="form-fields"><select name="navigator">
        <option value="">Nessuno: decido io</option>${navigators}</select></div></div>
      <div class="form-group"><label>Se decido io</label><div class="form-fields"><select name="outcome">
        <option value="success">La prova riesce</option><option value="fail">La prova fallisce</option></select></div></div>
      <div class="form-group"><label>Qualcuno non sa nuotare</label><div class="form-fields"><input type="checkbox" name="noSwim"></div></div>
      <div class="form-group"><label>Viaggiano con una luce</label><div class="form-fields"><input type="checkbox" name="light" checked></div></div>
      <div class="form-group"><label>Traccia delle fazioni all'arrivo</label><div class="form-fields"><input type="checkbox" name="trace"></div></div>
      <div class="form-group"><label>Fai avanzare l'orologio del mondo</label><div class="form-fields"><input type="checkbox" name="advanceTime"></div></div>
      <p class="hint">La prova di orientamento serve solo sui percorsi sommersi e sui segnalati senza segni. Il tiro arriva solo al GM.
        I percorsi nascosti compaiono qui dopo che li hai segnati come scoperti in «Cael Morrow: fazioni e allerta».</p>`,
    ok: { label: "Parti" }
  });
  if ( !data2 ) return;
  return caelTravel(data2);
}

/** Resoconto privato: dove sono i personaggi, l'allerta, chi controlla che cosa, i percorsi cambiati. */
async function caelReport() {
  const data = await caelMap();
  const state = await getCaelState();
  const nodes = data.nodeById;
  const rows = Object.entries(data.factions).map(([key, { name }]) => {
    const held = data.nodes.filter(n => state.nodes[n.id].control === key).map(n => n.code);
    const known = data.nodes.filter(n => state.nodes[n.id].known.includes(key)).length;
    return `<tr><td>${name}</td><td>${held.join(", ") || "niente"}</td><td>${known}</td></tr>`;
  }).join("");
  const changed = data.paths.filter(p => state.paths[pathKey(p)] !== p.type)
    .map(p => `<li>${p.a}-${p.b}: ${data.pathTypes[state.paths[pathKey(p)]].name.toLowerCase()}</li>`);
  const found = data.paths.filter(p => p.hidden && pathUsable(p, state)).map(p => `${p.a}-${p.b}`);
  if ( found.length ) changed.push(`<li>Percorsi nascosti scoperti: ${found.join(", ")}</li>`);
  const [alertName, alertText] = ALERT_LEVELS[state.alert];
  await whisperGM(`<h3>Cael Morrow: stato</h3>
      <p><strong>Il gruppo</strong> è a ${nodeLink(nodes.get(state.party.node))}, dopo ${state.party.hours} ore in città. Punti visti: ${state.party.visited.length} su ${data.nodes.length}.</p>
      <p><strong>Allerta ${state.alert}, ${alertName}:</strong> ${alertText}</p>
      <table><thead><tr><th>Fazione</th><th>Controlla</th><th>Punti noti</th></tr></thead><tbody>${rows}</tbody></table>
      ${changed.length ? `<p><strong>Percorsi:</strong></p><ul>${changed.join("")}</ul>` : ""}`);
}

async function promptCaelControl() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const data = await caelMap();
  const state = await getCaelState();
  const factions = Object.entries(data.factions);
  const nodeRows = data.nodes.map(n => {
    const s = state.nodes[n.id];
    const control = [selectOption("", "nessuno", s.control), ...factions.map(([k, f]) => selectOption(k, f.name, s.control))].join("");
    const known = factions.map(([k]) => `<td><input type="checkbox" name="known.${n.id}.${k}"${s.known.includes(k) ? " checked" : ""}></td>`).join("");
    return `<tr><td>${n.code} ${n.name}</td><td><select name="control.${n.id}">${control}</select></td>${known}</tr>`;
  }).join("");
  const pathRows = data.paths.map(p => {
    const types = Object.entries(data.pathTypes).map(([k, t]) => selectOption(k, t.name, state.paths[pathKey(p)])).join("");
    const discovered = p.hidden ? `<label><input type="checkbox" name="found.${pathKey(p)}"`
      + `${state.party.discovered.includes(pathKey(p)) ? " checked" : ""}> scoperto</label>` : "";
    return `<tr><td>${p.a}-${p.b}${p.hidden ? " (nascosto)" : ""}</td><td><select name="path.${pathKey(p)}">${types}</select></td><td>${discovered}</td></tr>`;
  }).join("");
  const position = data.nodes.map(n => selectOption(n.id, `${n.code} ${n.name}`, state.party.node)).join("");
  const alerts = ALERT_LEVELS.map(([name], i) => selectOption(String(i), `${i}. ${name}`, String(state.alert))).join("");
  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: "Cael Morrow: fazioni e allerta", resizable: true },
    position: { width: 720, height: 760 },
    content: `<div style="max-height:600px;overflow-y:auto">
      <fieldset><legend>Il gruppo e l'Allegiance</legend>
        <div class="form-group"><label>Dove sono i personaggi</label><div class="form-fields"><select name="partyNode">${position}</select></div></div>
        <div class="form-group"><label>Ore passate in città</label><div class="form-fields"><input type="number" name="partyHours" value="${state.party.hours}" min="0" step="1"></div></div>
        <div class="form-group"><label>Allerta</label><div class="form-fields"><select name="alert">${alerts}</select></div></div>
      </fieldset>
      <fieldset><legend>Punti: chi li controlla, chi li conosce</legend>
        <table><thead><tr><th>Punto</th><th>Controllo</th>${factions.map(([k]) => `<th>${data.factions[k].short ?? k}</th>`).join("")}</tr></thead>
        <tbody>${nodeRows}</tbody></table></fieldset>
      <fieldset><legend>Percorsi</legend><table><tbody>${pathRows}</tbody></table></fieldset></div>`,
    buttons: [
      { action: "save", label: "Salva", icon: "fa-solid fa-check", default: true, callback: dialogSubmit("save") },
      { action: "reset", label: "Torna allo stato iniziale", icon: "fa-solid fa-rotate-left", type: "button" }
    ]
  });
  if ( !result ) return;
  if ( result === "reset" ) {
    const ok = await DialogV2.confirm({
      window: { title: "Cael Morrow: stato iniziale" },
      content: "<p>Controllo dei punti, percorsi, allerta, posizione del gruppo, ore e percorsi scoperti tornano come all'inizio. Non si può annullare.</p>"
    });
    if ( !ok ) return;
    await queued("cael", () => game.settings.set(MODULE_ID, "caelMorrow", {}));
    return caelReport();
  }
  const form = foundry.utils.expandObject(result.form);
  // Il dialogo non è modale: mentre era aperto un viaggio può aver spostato il gruppo o allagato percorsi.
  // Si riparte dallo stato attuale e si applica solo quello che il GM ha cambiato rispetto a ciò che vedeva.
  const sameList = (a, b) => [...a].sort().join() === [...b].sort().join();
  const pick = (shown, sent, now, same = (x, y) => x === y) => (same(shown, sent) ? now : sent);
  await queued("cael", async () => {
    const now = await getCaelState();
    for ( const n of data.nodes ) {
      const shown = state.nodes[n.id];
      const control = form.control?.[n.id] ?? "";
      const known = Object.keys(data.factions).filter(k => form.known?.[n.id]?.[k]);
      now.nodes[n.id] = { control: pick(shown.control, control, now.nodes[n.id].control),
        known: pick(shown.known, known, now.nodes[n.id].known, sameList) };
    }
    for ( const p of data.paths ) {
      const k = pathKey(p);
      now.paths[k] = pick(state.paths[k], form.path?.[k] ?? p.type, now.paths[k]);
    }
    now.alert = pick(state.alert, Number(form.alert) || 0, now.alert);
    const party = now.party;
    party.node = pick(state.party.node, form.partyNode, party.node);
    party.hours = pick(state.party.hours, Number(form.partyHours) || 0, party.hours);
    if ( !party.visited.includes(party.node) ) party.visited.push(party.node);
    const shownFound = data.paths.filter(p => p.hidden && state.party.discovered.includes(pathKey(p))).map(pathKey);
    const sentFound = data.paths.filter(p => p.hidden && form.found?.[pathKey(p)]).map(pathKey);
    party.discovered = pick(shownFound, sentFound, party.discovered, sameList);
    // Togliere la spunta a un percorso già seguito lo fa dimenticare anche come percorso seguito.
    party.traveled = party.traveled.filter(k => party.discovered.includes(k));
    await setCaelState(now);
  });
  return caelReport();
}

/* -------------------------------------------- */
/*  Blocco 8: missioni di fazione               */
/* -------------------------------------------- */

const MOVES_TABLE = "REMIXMOSSEANKH01";

/** Chi può avere un orologio: nome, colore dello spicchio pieno, nome corto per il dialogo. */
const CLOCK_OWNERS = {
  allegiance: ["Allegiance of Allsight", "#d68910", "Allegiance"],
  consortium: ["Consortium of the Vermilion Dream", "#c0392b", "Consortium"],
  cobalt: ["Cobalt Soul", "#2471a3", "Cobalt Soul"],
  sentinels: ["Sentinels of Memory", "#5d6d7e", "Sentinels"],
  aboleth: ["Aboleth Alyxian", "#7d3c98", "Aboleth"],
  party: ["I personaggi", "#1e8449", "Personaggi"],
  rivals: ["I rivali", "#b7950b", "Rivali"]
};

/** Le fazioni in cui possono entrare personaggi e rivali. */
const JOINABLE = ["allegiance", "consortium", "cobalt"];

const PLACES = { ankharel: "Ank'Harel", cael: "Cael Morrow" };

/** Chi fa una mossa al turno delle fazioni in ciascun luogo. I rivali si aggiungono se hanno una fazione o orologi loro. */
const MOVERS = {
  ankharel: ["allegiance", "consortium", "cobalt", "sentinels"],
  cael: ["allegiance", "consortium", "cobalt", "sentinels", "aboleth"]
};

/** Le contese con i loro orologi, lette una volta da journal/contese.json. */
const contests = cachedJson("journal/contese.json");

/** Il libro: se i personaggi entrano nel Consortium i rivali vanno nell'Allegiance, altrimenti nel Consortium. */
const bookRivals = party => (party === "consortium" ? "allegiance" : (party ? "consortium" : ""));

/** Un numero intero tra lo e hi; se il valore non è un numero, fallback. */
const intIn = (x, fallback, lo, hi) => Math.clamp(Math.round(Number(x)) || fallback, lo, hi);

/** Gli spicchi di un orologio: da 2 a 12. */
const clockSize = (x, fallback) => intIn(x, fallback, 2, 12);

/** Un orologio nuovo: vuoto e nascosto ai giocatori. */
const newClock = ({ name, owner, size, full = "", contest = "" }) =>
  ({ id: foundry.utils.randomID(), name, owner, size, value: 0, full, contest, visible: false });

/** Lo stato salvato, ripulito: fazione dei personaggi, dei rivali («split» se divisi) e orologi. */
function getFactionState() {
  const saved = game.settings.get(MODULE_ID, "factionMissions") ?? {};
  const joinable = v => (JOINABLE.includes(v) ? v : "");
  const clocks = (saved.clocks ?? []).filter(c => c?.id && (c.owner in CLOCK_OWNERS)).map(c => {
    const size = clockSize(c.size, 4);
    return {
      id: c.id, name: String(c.name ?? ""), owner: c.owner, size,
      value: intIn(c.value, 0, 0, size),
      full: String(c.full ?? ""), contest: c.contest ?? "", visible: !!c.visible
    };
  });
  return { party: joinable(saved.party), rivals: saved.rivals === "split" ? "split" : joinable(saved.rivals), clocks };
}

const setFactionState = state => game.settings.set(MODULE_ID, "factionMissions", state);

function factionName(key) {
  if ( key === "split" ) return "divisi tra due fazioni";
  return CLOCK_OWNERS[key]?.[0] ?? "nessuna";
}

/**
 * Un orologio disegnato come cerchio a spicchi: un div con due gradienti conici, le righe degli spicchi sopra
 * e la parte piena sotto. La chat di Foundry toglie gli <svg> dai messaggi, ma tiene gli stili.
 */
function clockDial({ size, value, owner }, px = 44) {
  const color = CLOCK_OWNERS[owner][1];
  const slice = 360 / size;
  const filled = slice * value;
  return `<div style="width:${px}px;height:${px}px;flex:none;box-sizing:border-box;border-radius:50%;border:2px solid #222;`
    + `background:repeating-conic-gradient(#222 0deg 1.5deg, transparent 1.5deg ${slice}deg),`
    + `conic-gradient(${color} 0deg ${filled}deg, #f4f1e8 ${filled}deg 360deg)"></div>`;
}

function clockRow(clock) {
  const name = esc(clock.name);
  return `<div style="display:flex;gap:8px;align-items:center;margin:4px 0">${clockDial(clock)}`
    + `<div><strong>${name}</strong><br>${CLOCK_OWNERS[clock.owner][0]}, ${clock.value} su ${clock.size}</div></div>`;
}

/** Gli orologi appena riempiti, con quello che succede adesso. */
function fullClocksHtml(clocks) {
  if ( !clocks.length ) return "";
  return `<h4>Orologi pieni</h4>${clocks.map(c => `${clockRow(c)}<p>${esc(c.full) || "Decidi tu che cosa succede."}</p>`).join("")}`;
}

/** Manda al GM gli orologi appena riempiti, se ce ne sono. */
async function whisperFullClocks(clocks) {
  if ( clocks.length ) await whisperGM(fullClocksHtml(clocks));
}

/** Sposta un orologio di delta spicchi, senza uscire dai limiti. Restituisce true se si è appena riempito. */
function tickClock(clock, delta = 1) {
  const before = clock.value;
  clock.value = Math.clamp(before + delta, 0, clock.size);
  return (before < clock.size) && (clock.value === clock.size);
}

/** Riepilogo degli orologi per contesa: privato per il GM, oppure pubblico con i soli orologi visibili. */
async function clocksReport({ players = false } = {}) {
  const state = getFactionState();
  let body;
  if ( players ) {
    const visible = state.clocks.filter(c => c.visible);
    if ( !visible.length ) {
      ui.notifications.warn("Nessun orologio è visibile ai giocatori: spunta «Visibile» in «Fazioni: orologi e contese».");
      return null;
    }
    // Ai giocatori niente titoli delle contese: direbbero più di quanto il GM ha scelto di mostrare.
    body = visible.map(clockRow).join("");
  } else {
    const list = await contests();
    const title = id => list.find(x => x.id === id)?.name ?? "Altri orologi";
    body = `<p><strong>Personaggi:</strong> ${factionName(state.party)}. <strong>Rivali:</strong> ${factionName(state.rivals)}.</p>`
      + ([...Map.groupBy(state.clocks, c => c.contest)].map(([id, cs]) => `<h4>${title(id)}</h4>${cs.map(clockRow).join("")}`).join("")
        || "<p>Nessun orologio aperto.</p>");
  }
  return ChatMessage.implementation.create({
    content: `<h3>Orologi delle fazioni</h3>${body}`,
    whisper: players ? [] : gmIds()
  });
}

/**
 * Il turno delle fazioni: per ciascuna una mossa pescata dalla tabella del luogo e uno spicchio in più
 * a uno dei suoi orologi aperti. Gli orologi delle contese dell'altro luogo restano fermi.
 */
async function factionTurn({ place = "ankharel", advance = true } = {}) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può muovere le fazioni.");
  if ( !(place in PLACES) ) throw new Error(`${MODULE_ID} | luogo sconosciuto: ${place}`);
  return queued("factions", () => runFactionTurn(place, advance));
}

async function runFactionTurn(place, advance) {
  const state = getFactionState();
  const placeOf = new Map((await contests()).map(x => [x.id, x.place]));
  const movers = [...MOVERS[place]];
  // I rivali muovono se hanno una fazione, oppure se hanno orologi loro anche senza fazione.
  if ( state.rivals || state.clocks.some(c => c.owner === "rivals") ) movers.push("rivals");
  const lines = [];
  const filled = [];
  for ( const owner of movers ) {
    const parts = [];
    if ( place === "ankharel" ) {
      const move = await drawText(MOVES_TABLE, { mode: owner === "rivals" ? "rivali" : owner });
      parts.push(move ?? missingTable("Mosse delle fazioni ad Ank'Harel", 8));
    }
    if ( advance ) {
      // I rivali lavorano per la loro fazione: fanno avanzare i propri orologi o i suoi.
      const owners = (owner === "rivals") ? ["rivals", state.rivals] : [owner];
      const open = state.clocks.filter(c => owners.includes(c.owner) && (c.value < c.size)
        && (!c.contest || (placeOf.get(c.contest) ?? place) === place));
      if ( open.length ) {
        const clock = open[Math.floor(Math.random() * open.length)];
        if ( tickClock(clock) ) filled.push(clock);
        parts.push(`<em>${esc(clock.name)}: ${clock.value} su ${clock.size}.</em>`);
      }
    }
    if ( !parts.length ) continue;
    const who = owner !== "rivals" ? CLOCK_OWNERS[owner][0]
      : (state.rivals ? `I rivali (${factionName(state.rivals)})` : "I rivali");
    lines.push(`<li><strong>${who}:</strong> ${parts.join(" ")}</li>`);
  }
  if ( advance ) await setFactionState(state);
  let trace = "";
  if ( place === "cael" ) {
    trace = `<p><strong>Una traccia:</strong> ${await drawText(TRACES_TABLE) ?? missingTable("Tracce delle fazioni a Cael Morrow", 7)}</p>`;
  }
  // A Cael Morrow, se il GM non fa avanzare gli orologi, le righe mancano per scelta e non c'è niente da segnalare.
  const empty = advance ? "<p>Nessun orologio aperto da far avanzare.</p>" : "";
  await whisperGM(`<h3>Il turno delle fazioni: ${PLACES[place]}</h3>${trace}`
      + `${lines.length ? `<ul>${lines.join("")}</ul>` : empty}${fullClocksHtml(filled)}`);
  return filled;
}

async function promptFactionTurn() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const places = selectOptions(PLACES);
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Il turno delle fazioni" },
    content: `<div class="form-group"><label>Dove sono i personaggi</label>
        <div class="form-fields"><select name="place">${places}</select></div></div>
      <div class="form-group"><label>Fai avanzare gli orologi</label>
        <div class="form-fields"><input type="checkbox" name="advance" checked></div></div>
      <p class="hint">Uno spicchio per ogni fazione; ad Ank'Harel anche una mossa, a Cael Morrow una traccia. Il resoconto arriva solo a te.</p>`,
    ok: { label: "Muovi le fazioni" }
  });
  if ( !data ) return;
  return factionTurn({ place: data.place, advance: !!data.advance });
}

async function promptFactionClocks() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const state = getFactionState();
  const list = await contests();
  const joinable = current => [selectOption("", "nessuna", current), ...JOINABLE.map(k => selectOption(k, CLOCK_OWNERS[k][0], current))].join("");
  const owners = current => Object.entries(CLOCK_OWNERS).map(([k, [, , short]]) => selectOption(k, short, current)).join("");
  const rows = state.clocks.map(c => `<tr>
      <td>${clockDial(c, 28)}</td>
      <td style="width:100%"><input type="text" name="clock.${c.id}.name" value="${esc(c.name)}" style="width:100%"></td>
      <td><select name="clock.${c.id}.owner" style="min-width:9em">${owners(c.owner)}</select></td>
      <td style="white-space:nowrap"><input type="number" name="clock.${c.id}.value" value="${c.value}" min="0" max="12" step="1" style="width:3.5em">
        su <input type="number" name="clock.${c.id}.size" value="${c.size}" min="2" max="12" step="1" style="width:3.5em"></td>
      <td><input type="checkbox" name="clock.${c.id}.visible"${c.visible ? " checked" : ""}></td>
      <td><input type="checkbox" name="clock.${c.id}.remove"></td></tr>`).join("");
  const present = new Set(state.clocks.map(c => c.contest));
  const contestOptions = [selectOption("", "nessuna", ""), ...list.filter(x => !present.has(x.id))
    .map(x => selectOption(x.id, `${x.name} (${PLACES[x.place]})`, ""))].join("");
  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: "Fazioni: orologi e contese", resizable: true },
    position: { width: 900 },
    content: `<div style="max-height:600px;overflow-y:auto">
      <fieldset><legend>Chi sta con chi</legend>
        <div class="form-group"><label>I personaggi</label><div class="form-fields"><select name="party">${joinable(state.party)}</select></div></div>
        <div class="form-group"><label>I rivali</label><div class="form-fields"><select name="rivals">${joinable(state.rivals)}${selectOption("split", "divisi tra due fazioni", state.rivals)}</select></div></div>
        ${state.party ? "" : '<p class="hint">Quando scegli la fazione dei personaggi, se lasci i rivali su «nessuna» entrano in quella prevista dal libro. Dopo, la tua scelta resta.</p>'}
      </fieldset>
      ${rows ? `<fieldset><legend>Orologi</legend><table>
        <thead><tr><th></th><th>Nome</th><th>Di chi</th><th>Spicchi</th><th>Visibile</th><th>Togli</th></tr></thead>
        <tbody>${rows}</tbody></table></fieldset>` : ""}
      <fieldset><legend>Aggiungi</legend>
        <div class="form-group"><label>Una contesa</label><div class="form-fields"><select name="contest">${contestOptions}</select></div></div>
        <div class="form-group"><label>Oppure un orologio</label><div class="form-fields">
          <input type="text" name="newName" placeholder="Nome dell'orologio">
          <select name="newOwner">${owners("party")}</select>
          <input type="number" name="newSize" value="6" min="2" max="12" step="1" style="width:3.5em"></div></div>
      </fieldset></div>`,
    buttons: [
      { action: "save", label: "Salva", icon: "fa-solid fa-check", default: true, callback: dialogSubmit("save") },
      { action: "players", label: "Salva e mostra ai giocatori", icon: "fa-solid fa-eye", callback: dialogSubmit("players") }
    ]
  });
  if ( !result?.form ) return;
  const form = foundry.utils.expandObject(result.form);
  // Il dialogo non è modale: mentre era aperto un turno delle fazioni può aver mosso gli orologi.
  // Si riparte dallo stato attuale e gli spicchi cambiati dal GM si applicano come differenza.
  const shown = new Map(state.clocks.map(c => [c.id, c]));
  const filled = [];
  await queued("factions", async () => {
    const clocks = [];
    for ( const c of getFactionState().clocks ) {
      const old = shown.get(c.id);
      if ( !old ) {
        clocks.push(c);
        continue;
      }
      const f = form.clock?.[c.id] ?? {};
      if ( f.remove ) continue;
      // Non basta il risultato di tickClock: anche ridurre gli spicchi può riempire l'orologio.
      const wasFull = c.value >= c.size;
      const size = clockSize(f.size, old.size);
      const clock = { ...c, name: String(f.name ?? c.name).trim() || c.name, owner: f.owner in CLOCK_OWNERS ? f.owner : c.owner,
        size, value: Math.min(c.value, size), visible: !!f.visible };
      tickClock(clock, intIn(f.value, 0, 0, size) - old.value);
      if ( !wasFull && (clock.value === clock.size) ) filled.push(clock);
      clocks.push(clock);
    }
    const contest = list.find(x => x.id === form.contest);
    if ( contest && !clocks.some(c => c.contest === contest.id) ) for ( const c of contest.clocks ) {
      clocks.push(newClock({ name: c.name, owner: c.faction, size: c.size, full: c.full, contest: contest.id }));
    }
    const newName = String(form.newName ?? "").trim();
    if ( newName ) clocks.push(newClock({ name: newName, owner: form.newOwner in CLOCK_OWNERS ? form.newOwner : "party",
      size: clockSize(form.newSize, 6) }));
    // La fazione del libro si propone una volta sola, quando i personaggi scelgono la loro: poi «nessuna» resta nessuna.
    const rivals = form.rivals || (state.party ? "" : bookRivals(form.party));
    await setFactionState({ party: form.party ?? "", rivals, clocks });
  });
  await whisperFullClocks(filled);
  await clocksReport();
  if ( result.action === "players" ) await clocksReport({ players: true });
}

/* -------------------------------------------- */
/*  Il Netherdeep                               */
/* -------------------------------------------- */

/** Il modello della dispensa dei ricordi: createJournal lo riempie con le visioni viste (vedi DYNAMIC_PAGES). */
const MEMORY_FILE = "43-dispensa-ricordi.html";
const MEMORY_EMPTY = "<p><em>Ancora nessun ricordo.</em></p>";
const NETHER_TABLE = "REMIXNETHRIVAL01";

/** Nella dispensa le visioni hanno una lettera nell'ordine di comparsa: sono al massimo venti. */
const LETTERS = "ABCDEFGHIJKLMNOPQRST";

const TRIGGERS = {
  rest: "un riposo del gruppo",
  shard: "un Frammento di Sofferenza",
  down: "un personaggio privo di sensi",
  event: "un evento del dungeon"
};

/** Le tre scelte del finale, con le stesse chiavi degli esiti in epiloghi.json. */
const CHOICES = { killed: "ucciderlo", unleashed: "liberarlo", redeemed: "redimerlo" };

/** I rivali al finale: attore di fascia 3, ordine delle preferenze, che cosa li smuove e un argomento per scelta. */
const RIVALS = {
  ayo: {
    name: "Ayo Jabe", actor: "YTEwODQxNmU1YzM1", prefs: ["unleashed", "killed", "redeemed"],
    moves: "chi parla chiaro e decide; la paura per Dermot e Maggie",
    args: {
      killed: "Un colpo, e finisce. Per lui e per tutti. Decidere in fretta, a volte, è l'unica pietà che resta.",
      unleashed: "Ha pagato abbastanza. Apriamo questa gabbia, e chi ha paura si faccia da parte.",
      redeemed: "Se c'è anche solo una possibilità di riportarlo indietro intero, io voglio esserci quando succede."
    }
  },
  dermot: {
    name: "Dermot Wurder", actor: "OWVmNzQwZTlhOGZl", prefs: ["redeemed", "unleashed", "killed"],
    moves: "il pericolo per i suoi amici e per Jigow; qualcuno che gli chieda che cosa vuole lui",
    args: {
      killed: "Se lo liberiamo e arriva a Jigow... da mia madre... no. Mi dispiace. Non posso rischiare.",
      unleashed: "Una prigione non ha mai guarito nessuno. Diamogli la luce, e il resto verrà.",
      redeemed: "Nessuno è soltanto la cosa peggiore che ha fatto. La luce torna sempre, se qualcuno le apre la porta."
    }
  },
  galsariad: {
    name: "Galsariad Ardyth", actor: "OTcwMjVkYjI5YmUz", prefs: ["killed", "redeemed", "unleashed"],
    moves: "il rispetto per quello che sa; chi condivide con lui i segreti del Netherdeep",
    args: {
      killed: "Ormai nessuno può aiutarlo. Il potere lo ha marcito dentro, e l'unica cosa sensata è finirlo.",
      unleashed: "Chi siamo noi per giudicare un semidio? Abbiamo visto venti ricordi. Lui ne ha secoli.",
      redeemed: "Un eroe della Calamità che parla, ricorda e ringrazia. Avete idea di quanto vale per la storia? Non si butta via."
    }
  },
  irvan: {
    name: "Irvan Wastewalker", actor: "ODkwNmQxOWIxNjAw", prefs: ["redeemed", "killed", "unleashed"],
    moves: "la rinascita, che lui conosce; l'opinione di Galsariad; fare qualcosa di grande da solo",
    args: {
      killed: "Le grandi imprese non sono sempre belle. Questa è una di quelle brutte, e qualcuno deve farla.",
      unleashed: "Tutti meritano una seconda vita. Anche lui. Forse lui più di tutti.",
      redeemed: "Si può rinascere. Fidatevi, lo so. Non devi per forza restare quello che eri."
    }
  },
  maggie: {
    name: "Maggie Keeneyes", actor: "ZjMzOGNkNDczNDEz", prefs: ["unleashed", "redeemed", "killed"],
    moves: "gli argomenti, non le etichette; un dettaglio preciso delle visioni, detto bene",
    args: {
      killed: "Ho visto bestie soffrire così. A volte la cosa gentile da fare è una sola.",
      unleashed: "Ma soffre! Non potete ammazzarlo e basta. Merita di essere libero.",
      redeemed: "Non è un mostro. È un uomo a cui tutti hanno detto che era un presagio, finché ci ha creduto."
    }
  }
};

/** Come si oppongono i rivali, secondo l'atteggiamento verso i personaggi. */
const RIVAL_TONES = {
  friendly: "Un dibattito, anche acceso, tra persone che si rispettano. Se perdono, accettano e combattono con i personaggi.",
  indifferent: "Una lite che può finire in qualunque modo. Chi non è convinto può agire da solo.",
  hostile: "Una trattativa con la mano sull'elsa. Se non ottengono la loro strada, attaccano."
};

/** Che cosa chiede ai rivali la missione 6 della loro fazione. */
const RIVAL_MISSIONS = {
  allegiance: "La loro missione 6 è trattare con l'«intelligenza dolente»: vogliono almeno parlare con Alyxian prima di decidere, e liberarlo li tenta.",
  consortium: "La loro missione 6 è catturare la fonte del ruidium o farsela alleata: ogni finale che distrugge il ruidium per loro è una sconfitta.",
  cobalt: "La loro missione 6 è distruggere il Netherdeep: ucciderlo o redimerlo va bene, liberarlo mai.",
  split: "Lavorano per due fazioni diverse: anche nel dibattito ognuno tira dalla sua parte."
};

const memories = cachedJson("journal/ricordi-apotheon.json", data => new Map(data.visions.map(v => [v.n, v])));
const epilogues = cachedJson("journal/epiloghi.json");
const memoryTemplate = cachedText(`journal/${MEMORY_FILE}`);

/**
 * Lo stato ripulito. Le visioni sono in ordine di comparsa: { n, early, letter }, early se il gruppo la conosceva
 * già prima del Netherdeep. La lettera resta quella data alla comparsa, anche se si toglie una visione prima;
 * i salvataggi senza lettere le ricevono in ordine. I rivali: atteggiamento, chi partecipa e chi è morto.
 */
function normalizeNether(saved = {}) {
  const seen = [];
  const isLetter = l => (typeof l === "string") && (l.length === 1) && LETTERS.includes(l);
  for ( const v of saved.seen ?? [] ) {
    const n = Number(v?.n);
    if ( !Number.isInteger(n) || (n < 1) || (n > 20) || seen.some(s => s.n === n) ) continue;
    const letter = isLetter(v.letter) && !seen.some(s => s.letter === v.letter) ? v.letter : null;
    seen.push({ n, early: !!v.early, letter });
  }
  const rivalKeys = list => (list ?? []).filter(k => k in RIVALS);
  const rivals = {
    attitude: attitudeOr(saved.rivals?.attitude),
    present: rivalKeys(saved.rivals?.present ?? Object.keys(RIVALS)),
    dead: rivalKeys(saved.rivals?.dead)
  };
  // lastLetter: l'indice dell'ultima lettera mai data, anche se quella visione è stata tolta.
  const savedLast = Number.isInteger(saved.lastLetter) ? Math.clamp(saved.lastLetter, -1, LETTERS.length - 1) : -1;
  const state = { seen, rivals, lastLetter: Math.max(savedLast, ...seen.map(s => (s.letter ? LETTERS.indexOf(s.letter) : -1))) };
  for ( const s of seen ) s.letter ??= nextLetter(state);
  return state;
}

const getNetherState = () => normalizeNether(game.settings.get(MODULE_ID, "netherdeep") ?? {});

/**
 * La lettera per una visione nuova: quella dopo l'ultima mai data, così una lettera tolta non torna in giro.
 * Solo quando sono finite tutte e venti si riusa una lettera libera.
 */
function nextLetter(state) {
  const used = state.seen.map(s => s.letter).filter(Boolean);
  const letter = LETTERS[state.lastLetter + 1] ?? [...LETTERS].find(l => !used.includes(l));
  state.lastLetter = Math.max(state.lastLetter, LETTERS.indexOf(letter));
  return letter;
}

/** Aggiunge una visione in coda, con la sua lettera. */
function addVision(state, n, early = false) {
  const entry = { n, early, letter: nextLetter(state) };
  state.seen.push(entry);
  return entry;
}

/** I rivali che contano al finale: chi partecipa, meno i morti. */
const activeRivals = ({ present, dead }) => present.filter(k => !dead.includes(k));

/**
 * L'unico modo di scrivere lo stato: legge, applica la modifica, ripulisce e salva, una operazione alla volta.
 * Con due lanci ravvicinati della macro il secondo aspetta il primo invece di sovrascriverlo. Se non cambia niente
 * non scrive; se cambiano le visioni, aggiorna la dispensa dei giocatori.
 * @param {(state: object) => any} mutate   Modifica lo stato sul posto; quello che restituisce torna al chiamante.
 * @returns {Promise<{ result: any, after: object }>}
 */
function updateNetherState(mutate) {
  return inNetherQueue(async () => {
    const before = getNetherState();
    const draft = foundry.utils.deepClone(before);
    const result = await mutate(draft);
    const after = normalizeNether(draft);
    if ( foundry.utils.objectsEqual(before, after) ) return { result, after };
    await game.settings.set(MODULE_ID, "netherdeep", after);
    for ( const [file, { deps }] of Object.entries(DYNAMIC_PAGES) ) {
      if ( !foundry.utils.objectsEqual(deps(before), deps(after)) ) await refreshDynamicPage(file, after);
    }
    return { result, after };
  });
}

/** Una operazione alla volta sullo stato del Netherdeep e sulle pagine che ne dipendono. */
const inNetherQueue = fn => queued("netherdeep", fn);

/** Atteggiamento, presenti o morti dei rivali: salva solo quello che arriva e restituisce i rivali aggiornati. */
async function saveRivals({ attitude, present, dead }) {
  const { after } = await updateNetherState(s => {
    if ( attitude ) s.rivals.attitude = attitude;
    if ( present ) s.rivals.present = present;
    if ( dead ) s.rivals.dead = dead;
  });
  return after.rivals;
}

/** La dispensa dei giocatori: il modello in journal/ con le visioni viste. */
async function renderMemoryHandout({ seen } = getNetherState()) {
  const [template, visions] = await Promise.all([memoryTemplate(), memories()]);
  if ( !seen.length ) return template;
  const items = seen.map(s => `<li><strong>${s.letter}.</strong> `
    + `${s.early ? "<em>(un ricordo di prima del Netherdeep)</em> " : ""}${visions.get(s.n).text}</li>`).join("");
  const list = `<ul style="list-style:none;padding-left:0">${items}</ul>`;
  // Funzione come sostituto: i $ nel testo delle visioni non diventano schemi di replace.
  if ( template.includes(MEMORY_EMPTY) ) return template.replace(MEMORY_EMPTY, () => list);
  // Il modello è stato modificato e il segnaposto non c'è più: le visioni vanno in fondo, non si perdono.
  console.warn(`${MODULE_ID} | ${MEMORY_FILE}: manca il segnaposto ${MEMORY_EMPTY}, le visioni vanno in fondo alla pagina.`);
  return template + list;
}

/**
 * Una visione del binario 2: il d20 sceglie quale, e se è già uscita si passa alla prima libera dopo.
 * Tutti vedono il testo con la sua lettera; il GM riceve il numero vero e il segno per metterla in ordine.
 */
async function apotheonMemory({ n = null, trigger = "rest" } = {}) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può mostrare i ricordi dell'Apotheon.");
  const visions = await memories();
  if ( n && !visions.has(n) ) return ui.notifications.warn(`Le visioni vanno da 1 a 20: la ${n} non esiste.`);
  let rolled = null;
  let entry = null;
  const { result: warning, after } = await updateNetherState(async state => {
    const used = new Set(state.seen.map(s => s.n));
    if ( used.size >= visions.size ) return "Il gruppo ha già visto tutte e venti le visioni.";
    if ( n && used.has(n) ) return `La visione ${n} è già stata vista.`;
    let pick = n;
    if ( !pick ) {
      rolled = (await new Roll("1d20").evaluate()).total;
      pick = rolled;
      while ( used.has(pick) ) pick = (pick % 20) + 1;
    }
    entry = addVision(state, pick);
  });
  if ( warning ) return ui.notifications.warn(warning);
  const { n: pick, letter } = entry;
  const vision = visions.get(pick);
  await ChatMessage.implementation.create({
    speaker: { alias: "Un ricordo dell'Apotheon" },
    content: `<h3>Ricordo ${letter}</h3><p style="font-style:italic">${vision.text}</p>`
  });
  let how = "scelta da te";
  if ( rolled === pick ) how = `d20: ${rolled}`;
  else if ( rolled !== null ) how = `d20: ${rolled}, già vista: si passa alla ${pick}`;
  await whisperGM(`<p><strong>Ricordo ${letter} = visione ${pick}ª</strong> (${how}; ${TRIGGERS[trigger] ?? trigger}).</p>
    <p><em>Segno per l'ordine:</em> ${vision.sign}</p>
    <p>Visioni viste: ${after.seen.length} su 20.</p>`);
  return { n: pick, letter };
}

async function promptApotheonMemory() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Un ricordo dell'Apotheon" },
    content: `<div class="form-group"><label>Che cosa la provoca</label>
        <div class="form-fields"><select name="trigger">${selectOptions(TRIGGERS)}</select></div></div>
      <div class="form-group"><label>Una visione precisa</label>
        <div class="form-fields"><input type="number" name="n" min="1" max="20" step="1" placeholder="d20"></div></div>
      <p class="hint">Lascia vuoto per tirare il d20. Tutti vedono la visione; il numero vero arriva solo a te.</p>`,
    ok: { label: "Mostra il ricordo" }
  });
  if ( !data ) return;
  return apotheonMemory({ n: Math.round(Number(data.n)) || null, trigger: data.trigger });
}

/** Visioni da mettere in fila per la ricompensa proposta nella pagina «Visioni fuori ordine». */
const REWARD_VISIONS = 15;

/**
 * Le lettere di una proposta: solo quelle isolate, così «poi» o «prima» non diventano visioni. Se il GM scrive
 * qualche maiuscola contano solo le maiuscole, e le parole di una lettera («e», «a», «o») restano fuori.
 */
function proposalLetters(proposal) {
  const tokens = String(proposal).split(/[^\p{L}]+/u).filter(t => t.length === 1);
  const upper = tokens.filter(t => t !== t.toLowerCase());
  return (upper.length ? upper : tokens).map(t => t.toUpperCase());
}

/**
 * Confronta l'ordine proposto dai giocatori (lettere della dispensa) con quello vero. La sottosequenza crescente
 * più lunga dice quante visioni sono già in fila; le altre sono quelle da spostare.
 */
function checkMemoryOrder(seen, proposal) {
  const byLetter = new Map(seen.map(s => [s.letter, s.n]));
  const letters = proposalLetters(proposal);
  const unknown = [...new Set(letters.filter(l => !byLetter.has(l)))];
  const list = [...new Set(letters.filter(l => byLetter.has(l)))];
  const missing = [...byLetter.keys()].filter(l => !list.includes(l));
  const nums = list.map(l => byLetter.get(l));
  const len = nums.map(() => 1);
  const prev = nums.map(() => -1);
  for ( let i = 0; i < nums.length; i++ ) {
    for ( let j = 0; j < i; j++ ) {
      if ( (nums[j] < nums[i]) && (len[j] + 1 > len[i]) ) {
        len[i] = len[j] + 1;
        prev[i] = j;
      }
    }
  }
  const keep = new Set();
  if ( nums.length ) for ( let i = len.indexOf(Math.max(...len)); i >= 0; i = prev[i] ) keep.add(i);
  const misplaced = list.filter((_l, i) => !keep.has(i));
  const solved = !!list.length && !misplaced.length && !missing.length && !unknown.length;
  return { list, unknown, missing, inOrder: keep.size, misplaced, solved, reward: solved && (seen.length >= REWARD_VISIONS) };
}

async function memoryOrderReport(proposal) {
  const { seen } = getNetherState();
  const r = checkMemoryOrder(seen, proposal);
  const truth = seen.toSorted((a, b) => a.n - b.n).map(s => `${s.letter} (${s.n})`).join(", ");
  let verdict = "";
  if ( r.reward ) verdict = " <strong>Sequenza giusta: vale la ricompensa!</strong>";
  else if ( r.solved ) verdict = ` <strong>Sequenza giusta</strong>, ma per la ricompensa servono almeno ${REWARD_VISIONS} visioni.`;
  const lines = [
    `<p><strong>Proposta:</strong> ${r.list.join(", ") || "nessuna lettera valida"}.</p>`,
    `<p>In fila: <strong>${r.inOrder} su ${seen.length}</strong>.${verdict}</p>`
  ];
  if ( r.misplaced.length ) lines.push(`<p><strong>Fuori posto:</strong> ${r.misplaced.join(", ")}.</p>`);
  if ( r.missing.length ) lines.push(`<p><strong>Mancano:</strong> ${r.missing.join(", ")}.</p>`);
  if ( r.unknown.length ) lines.push(`<p><strong>Lettere che non esistono:</strong> ${r.unknown.join(", ")}.</p>`);
  lines.push(`<p><em>Ordine vero:</em> ${truth || "nessuna visione vista"}.</p>`);
  await whisperGM(`<h3>Ricordi: l'ordine dei giocatori</h3>${lines.join("")}`);
  return r;
}

async function promptMemoryState() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const state = getNetherState();
  const visions = await memories();
  const status = new Map(state.seen.map(s => [s.n, s]));
  const states = { "": "no", seen: "vista", early: "vista prima" };
  const rows = [...visions.values()].map(v => {
    const s = status.get(v.n);
    const current = s ? (s.early ? "early" : "seen") : "";
    const short = v.text.replace(/<[^>]+>/g, "").slice(0, 70);
    return `<tr><td>${v.n}ª</td><td>${s?.letter ?? ""}</td><td style="width:100%">${short}…</td>
      <td><select name="v${v.n}">${selectOptions(states, current)}</select></td></tr>`;
  }).join("");
  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: "Netherdeep: i ricordi visti", resizable: true },
    position: { width: 760 },
    content: `<div style="max-height:600px;overflow-y:auto">
      <table><thead><tr><th>Visione</th><th>Lettera</th><th>Inizio</th><th>Stato</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="form-group"><label>Ordine dei giocatori</label>
        <div class="form-fields"><input type="text" name="proposal" placeholder="es. C A F B E D"></div></div>
      <p class="hint">«Vista prima» vale per le visioni seminate prima del Netherdeep. Le visioni aggiunte qui prendono
        una lettera nuova; quelle già viste tengono la loro.</p></div>`,
    buttons: [
      { action: "save", label: "Salva", icon: "fa-solid fa-check", default: true, callback: dialogSubmit("save") },
      { action: "check", label: "Controlla l'ordine", icon: "fa-solid fa-list-ol", callback: dialogSubmit("check") },
      { action: "reset", label: "Azzera", icon: "fa-solid fa-trash", callback: dialogSubmit("reset") }
    ]
  });
  if ( !result?.form ) return;
  const form = result.form;
  if ( result.action === "reset" ) {
    const ok = await DialogV2.confirm({
      window: { title: "Azzera i ricordi" },
      content: "<p>Tolgo tutte le visioni viste e svuoto la dispensa dei giocatori?</p>"
    });
    if ( !ok ) return;
    await updateNetherState(s => { s.seen = []; s.lastLetter = -1; });
    return ui.notifications.info("Ricordi azzerati.");
  }
  // Una visione uscita a dialogo aperto non era nel modulo: resta com'è. Le altre seguono il modulo.
  const pick = n => form[`v${n}`] ?? "";
  await updateNetherState(s => {
    s.seen = s.seen.filter(x => !status.has(x.n) || pick(x.n));
    for ( const x of s.seen ) if ( status.has(x.n) ) x.early = pick(x.n) === "early";
    for ( const n of visions.keys() ) if ( pick(n) && !s.seen.some(x => x.n === n) ) addVision(s, n, pick(n) === "early");
  });
  if ( result.action === "check" ) return memoryOrderReport(form.proposal ?? "");
}

/**
 * Le posizioni dei rivali nel dibattito: ognuno la sua preferita tra le scelte diverse da quella dei personaggi.
 * Se i rivali sono almeno due, entrambe le altre scelte devono avere una voce.
 */
function rivalStances(present, lean) {
  const stance = new Map(present.map(k => [k, RIVALS[k].prefs.find(p => p !== lean)]));
  if ( !lean || (present.length < 2) ) return stance;
  const count = c => [...stance.values()].filter(x => x === c).length;
  for ( const c of Object.keys(CHOICES).filter(x => (x !== lean) && !count(x)) ) {
    const movable = present.filter(k => count(stance.get(k)) > 1)
      .sort((a, b) => RIVALS[a].prefs.indexOf(c) - RIVALS[b].prefs.indexOf(c));
    if ( movable.length ) stance.set(movable[0], c);
  }
  return stance;
}

/** Caselle dei cinque rivali, spuntate quelle in checked. */
const rivalChecks = (prefix, checked, note = () => "") => Object.entries(RIVALS).map(([k, r]) =>
  `<label style="white-space:nowrap"><input type="checkbox" name="${prefix}.${k}"${checked.includes(k) ? " checked" : ""}> ${r.name}${note(k)}</label>`).join(" ");

/** Le chiavi dei rivali spuntati in un modulo con le caselle di rivalChecks. */
const checkedRivals = (form, prefix) => Object.keys(RIVALS).filter(k => form[`${prefix}.${k}`]);

/** Manda al GM le posizioni dei rivali, i loro argomenti e, se richiesto, una traccia o un trucco dell'Apotheon. */
async function rivalsFinale({ lean = "", attitude, present, draw = "" } = {}) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  if ( !(lean in CHOICES) ) lean = "";
  const rivals = await saveRivals({ attitude, present });
  const active = activeRivals(rivals);
  const stances = rivalStances(active, lean);
  const items = active.map(k => {
    const c = stances.get(k);
    return `<li><strong>${actorLink(RIVALS[k])}</strong> vuole <strong>${CHOICES[c]}</strong>: «${RIVALS[k].args[c]}» <em>Lo smuove:</em> ${RIVALS[k].moves}.</li>`;
  }).join("");
  const faction = getFactionState().rivals;
  let extra = "";
  if ( draw ) {
    const mode = (draw === "tracce") ? "tracce"
      : ({ friendly: "amici", hostile: "nemici" }[rivals.attitude] ?? (Math.random() < 0.5 ? "amici" : "nemici"));
    extra = `<p><strong>${draw === "tracce" ? "Una traccia" : "Un trucco dell'Apotheon"}:</strong> `
      + `${await drawText(NETHER_TABLE, { mode }) ?? missingTable("Il Netherdeep e i rivali", 9)}</p>`;
  }
  await whisperGM(`<h3>I rivali al finale</h3>
    <p><strong>I personaggi pendono per:</strong> ${CHOICES[lean] ?? "nessuna scelta, sono divisi"}.
      <strong>Atteggiamento:</strong> ${ATTITUDES[rivals.attitude]}. ${RIVAL_TONES[rivals.attitude]}</p>
    ${items ? `<ul>${items}</ul>` : "<p>Nessun rivale presente.</p>"}
    ${RIVAL_MISSIONS[faction] ? `<p>${RIVAL_MISSIONS[faction]}</p>` : ""}${extra}`);
  return stances;
}

async function promptRivalsFinale() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const { rivals } = getNetherState();
  const draws = { "": "niente", tracce: "una traccia dei rivali", trucco: "un trucco dell'Apotheon" };
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Netherdeep: rivali al finale" },
    position: { width: 520 },
    content: `<div class="form-group"><label>I personaggi vogliono</label>
        <div class="form-fields"><select name="lean">${selectOptions({ "": "sono divisi", ...CHOICES })}</select></div></div>
      <div class="form-group"><label>Atteggiamento dei rivali</label>
        <div class="form-fields"><select name="attitude">${selectOptions(ATTITUDES, rivals.attitude)}</select></div></div>
      <div class="form-group"><label>Presenti</label><div class="form-fields" style="flex-wrap:wrap">
        ${rivalChecks("present", rivals.present, k => (rivals.dead.includes(k) ? " (morto)" : ""))}</div></div>
      <div class="form-group"><label>Dalla tabella</label>
        <div class="form-fields"><select name="draw">${selectOptions(draws)}</select></div></div>
      <p class="hint">Ogni rivale sostiene una scelta diversa da quella dei personaggi. I morti restano fuori. Il resoconto arriva solo a te.</p>`,
    ok: { label: "Prepara il dibattito" }
  });
  if ( !data ) return;
  return rivalsFinale({ lean: data.lean, attitude: data.attitude, present: checkedRivals(data, "present"), draw: data.draw });
}

/** A finale avvenuto: che cosa fanno i rivali e come reagiscono le fazioni dei due gruppi. */
async function netherdeepEpilogue({ outcome, attitude, dead }) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const data = await epilogues();
  if ( !(outcome in data.outcomes) ) throw new Error(`${MODULE_ID} | esito sconosciuto: ${outcome}`);
  const r = await saveRivals({ attitude, dead });
  const { name, book, ruidium } = data.outcomes[outcome];
  const { party, rivals: rivalFaction } = getFactionState();
  const factionLine = (key, who) => {
    const f = data.factions[key]?.[outcome];
    return f ? `<p><strong>${CLOCK_OWNERS[key][0]}, ${who}:</strong> <em>missione 6 ${f.mission}.</em> ${f.text}</p>` : "";
  };
  let rivals;
  let factions = factionLine(party, "fazione dei personaggi");
  // Tutti morti solo se lo sono davvero: chi non era al finale è vivo da qualche parte e saprà com'è andata.
  if ( Object.keys(RIVALS).every(k => r.dead.includes(k)) ) rivals = `<p><strong>I rivali sono tutti morti.</strong> ${data.rivals.dead}</p>`;
  else {
    rivals = `<p><strong>I rivali (${ATTITUDES[r.attitude]}):</strong> ${data.rivals[r.attitude][outcome]}</p>`;
    if ( !activeRivals(r).length ) rivals += "<p><em>Al finale non c'era nessuno di loro: lo vengono a sapere dopo, "
      + "da voci e racconti, e reagiscono comunque così.</em></p>";
    if ( r.dead.length ) rivals += `<p><strong>Caduti:</strong> ${r.dead.map(k => RIVALS[k].name).join(", ")}. `
      + "Per qualche settimana compaiono nei sogni dei personaggi; l'ultima notte salutano.</p>";
    if ( rivalFaction === "split" ) {
      factions += "<p><strong>I rivali erano divisi tra due fazioni:</strong> ognuno fa rapporto alla sua. "
        + "Usa le righe di quelle fazioni nella pagina «Epiloghi: fazioni e rivali».</p>";
    }
    else if ( rivalFaction !== party ) factions += factionLine(rivalFaction, "fazione dei rivali");
  }
  if ( !factions ) factions = "<p>Nessuna fazione registrata: aggiornala con «Fazioni: orologi e contese».</p>";
  // Nessuno può farne parte, ma reagiscono a ogni finale.
  factions += `<p><strong>${CLOCK_OWNERS.sentinels[0]}:</strong> ${data.sentinels[outcome]}</p>`;
  await whisperGM(`<h3>Epilogo: ${name}</h3>
    <p><em>Nel libro è ${book}. ${ruidium ? "Il ruidium resta nel mondo." : "Tutto il ruidium smette di esistere."}</em></p>
    ${rivals}${factions}`);
}

async function promptNetherdeepEpilogue() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può usare questa macro.");
  const { rivals } = getNetherState();
  const data = await epilogues();
  const outcomes = Object.fromEntries(Object.entries(data.outcomes).map(([k, o]) => [k, o.name]));
  const form = await foundry.applications.api.DialogV2.input({
    window: { title: "Netherdeep: epilogo" },
    position: { width: 520 },
    content: `<div class="form-group"><label>Il finale</label><div class="form-fields"><select name="outcome">${selectOptions(outcomes)}</select></div></div>
      <div class="form-group"><label>Atteggiamento dei rivali</label><div class="form-fields"><select name="attitude">${selectOptions(ATTITUDES, rivals.attitude)}</select></div></div>
      <div class="form-group"><label>Rivali morti</label><div class="form-fields" style="flex-wrap:wrap">${rivalChecks("dead", rivals.dead)}</div></div>
      <p class="hint">Le fazioni dei due gruppi vengono da «Fazioni: orologi e contese». Il resoconto arriva solo a te.</p>`,
    ok: { label: "Mostra l'epilogo" }
  });
  if ( !form ) return;
  return netherdeepEpilogue({ outcome: form.outcome, attitude: form.attitude, dead: checkedRivals(form, "dead") });
}

/* -------------------------------------------- */
/*  Diari e tabelle dei blocchi                 */
/* -------------------------------------------- */

/**
 * Pagine generate: il file in journal/ è solo il modello, e render(state) restituisce il testo da mostrare.
 * deps(state) è la parte dello stato del Netherdeep da cui dipende la pagina: quando cambia, la pagina si rigenera.
 * block è il blocco il cui diario contiene la pagina.
 */
const DYNAMIC_PAGES = {
  [MEMORY_FILE]: { render: renderMemoryHandout, deps: s => s.seen, block: 9, label: "Dispensa dei ricordi" }
};

/** Un diario del modulo, cercato per il nome con cui createJournal l'ha segnato; i più vecchi non hanno il flag e vale il nome. */
const moduleJournal = name => game.journal.find(j => j.getFlag(MODULE_ID, "journal") === name)
  ?? game.journal.find(j => !j.getFlag(MODULE_ID, "journal") && (j.name === name));

/** Una pagina dei diari del modulo, cercata per il file da cui è nata. */
function modulePage(file) {
  for ( const entry of game.journal ) {
    if ( !entry.getFlag(MODULE_ID, "journal") ) continue;
    const page = entry.pages.find(p => p.getFlag(MODULE_ID, "file") === file);
    if ( page ) return page;
  }
  return null;
}

/**
 * Rigenera una pagina di DYNAMIC_PAGES nel suo diario, dallo stato dato. Non fallisce mai: lo stato è già salvato
 * e chi chiama (per esempio un ricordo da mostrare in chat) deve poter andare avanti; se non riesce, avvisa il GM.
 */
async function refreshDynamicPage(file, state = getNetherState()) {
  const { render, block, label } = DYNAMIC_PAGES[file];
  const page = modulePage(file);
  let ok = false;
  try {
    if ( page ) {
      await page.update({ "text.content": await render(state) });
      ok = true;
    }
  } catch(err) {
    console.error(err);
  }
  if ( !ok ) ui.notifications.warn(`${label} non aggiornata: ${rebuildHint(block)}`);
}

/** La cartella del modulo per un tipo di documento, creata se manca. */
async function moduleFolder(type) {
  const folder = game.folders.find(f => (f.type === type) && f.getFlag(MODULE_ID, "folder"));
  return folder ?? Folder.implementation.create({
    name: "Remix Netherdeep", type, color: "#8b1a1a", flags: { [MODULE_ID]: { folder: true } }
  });
}

/**
 * Importa le tabelle di un file JSON con id fissi, così i link @UUID[RollTable.…] delle pagine funzionano.
 * Ogni risultato è un testo oppure { text, weight, modes }: il peso allarga l'intervallo sul dado,
 * modes (facoltativo) dice in quali modalità una macro può pescarlo.
 * @param {(table: RollTable|undefined, synced: string) => boolean} [wanted]  Quali tabelle scrivere, dato l'originale nel mondo e
 *   l'impronta del testo nuovo. Chi è già nel mondo tiene cartella, permessi e ordine.
 * @returns {Promise<number>}  Quante ne ha scritte.
 */
async function importTables(file, wanted = () => true) {
  let written = 0;
  const tables = JSON.parse(await fetchText(`journal/${file}`));
  for ( const { _id, name, formula, description, results } of tables ) {
    let next = 1;
    const data = {
      _id, name, formula, description, flags: {},
      img: "icons/sundries/gaming/dice-runed-brown.webp",
      results: results.map(r => {
        const { text, weight = 1, modes } = typeof r === "string" ? { text: r } : r;
        const range = [next, next + weight - 1];
        next += weight;
        return { type: "text", description: text, weight, range, flags: modes ? { [MODULE_ID]: { modes } } : {} };
      })
    };
    const faces = Number(formula.match(/^1d(\d+)$/)?.[1]);
    if ( faces && (faces !== next - 1) ) console.warn(`${MODULE_ID} | ${name}: ${formula} ma i risultati coprono 1-${next - 1}`);
    const synced = tableHash(data);
    data.flags[MODULE_ID] = { synced };
    const old = game.tables.get(_id);
    if ( !wanted(old, synced) ) continue;
    Object.assign(data, old ? { folder: old.folder?.id ?? null, ownership: old.ownership, sort: old.sort }
      : { folder: (await moduleFolder("RollTable")).id });
    const backup = old?.toObject();
    await old?.delete();
    try {
      await RollTable.implementation.create(data, { keepId: true });
    } catch(err) {
      // La vecchia torna al suo posto: all'avvio syncTables non ricrea le tabelle che mancano.
      if ( backup ) await RollTable.implementation.create(backup, { keepId: true });
      throw err;
    }
    written++;
  }
  return written;
}

/** Impronta di una tabella: nome, dado, descrizione e risultati. Vale per i dati del modulo e per il documento nel mondo. */
function tableHash({ name, formula, description, results }) {
  const rows = [...results].sort((a, b) => a.range[0] - b.range[0])
    .map(r => [r.description, r.weight, r.flags?.[MODULE_ID]?.modes ?? null]);
  return textHash(JSON.stringify([name, formula, description, rows]));
}

/** Dice al GM, in privato, che cosa è rimasto al testo vecchio perché non è più come l'aveva scritto il modulo, e come rimediare. */
async function whisperStale(what, names) {
  if ( names.length ) await whisperGM(`<h3>Remix Netherdeep: ${what} non aggiornate</h3>
    <p>Il modulo ha un testo nuovo, ma queste non sono più come le aveva scritte lui (di solito perché le hai ritoccate a mano) e restano come sono:</p>
    <ul>${names.map(n => `<li>${esc(n)}</li>`).join("")}</ul>
    <p>Per riprendere il testo del modulo lancia «Remix: crea un diario» e scegli il diario tra parentesi: le sue pagine e le sue tabelle tornano
    alla versione del modulo, e le modifiche fatte a mano si perdono. Le pagine aggiunte da te restano.</p>`);
}

/**
 * All'avvio porta nel mondo le tabelle cambiate nel modulo, con la regola di syncJournals: solo se sono ancora come le ha
 * scritte il modulo (flag synced). Quelle ritoccate a mano non si toccano (se il modulo ne ha una versione nuova il GM riceve
 * un avviso, una volta per versione), quelle cancellate non tornano.
 */
async function syncTables() {
  let changed = 0;
  const stale = [];
  for ( const [name, { tables }] of Object.entries(JOURNALS) ) {
    if ( !tables ) continue;
    const same = []; // tabelle già uguali ma senza flag: nate prima che il modulo lo scrivesse
    changed += await importTables(tables, (old, synced) => {
      if ( !old ) return false;
      const now = tableHash(old);
      const known = old.getFlag(MODULE_ID, "synced");
      if ( (now === synced) && (known !== synced) ) same.push([old, synced]);
      if ( ![synced, known].includes(now) && (known !== synced) && (old.getFlag(MODULE_ID, "skipped") !== synced) ) stale.push([old, synced, name]);
      return (now !== synced) && (now === known);
    });
    for ( const [table, synced] of same ) await table.setFlag(MODULE_ID, "synced", synced);
  }
  if ( changed ) ui.notifications.info(`Remix Netherdeep: ${changed} tabelle casuali aggiornate.`);
  for ( const [table, synced] of stale ) await table.setFlag(MODULE_ID, "skipped", synced);
  await whisperStale("tabelle casuali", stale.map(([table, , name]) => `${table.name} (${name})`));
}

/** I diari del modulo: [nome della pagina, file in journal/, livello di proprietà] e le tabelle da importare. */
const JOURNALS = {
  "Remix: blocco 1": { pages: [
    ["Gestire i rivali", "01-gestire-i-rivali.html", "NONE"],
    ["Lista delle rivelazioni", "02-lista-delle-rivelazioni.html", "NONE"],
    ["Storia di Alyxian: dove seminarla", "03-storia-di-alyxian.html", "NONE"],
    ["Ruidium: le modifiche del remix", "04-ruidium-remix.html", "NONE"],
    ["Dispensa: il ruidium e la magia", "05-dispensa-ruidium-giocatori.html", "OBSERVER"]
  ] },
  "Remix: blocco 2": { tables: "tabelle-blocco2.json", pages: [
    ["Jigow: la città che si muove", "06-jigow-citta-in-movimento.html", "NONE"],
    ["Il Festival del Merito: due strutture", "07-festival-del-merito.html", "NONE"],
    ["Eventi in più e indizi", "08-eventi-e-indizi-festival.html", "NONE"],
    ["Labirinto e indovinelli", "09-labirinto-e-indovinelli.html", "NONE"],
    ["Dispensa: gli indovinelli di Colbu Kaz", "10-dispensa-indovinelli.html", "OBSERVER"],
    ["Scheda del DM: capitolo 1", "56-scheda-dm-capitolo-1.html", "NONE"]
  ] },
  "Remix: blocco 3": { pages: [
    ["La grande finale: perché due squadre?", "11-grande-finale-squadre.html", "NONE"],
    ["Il grande annuncio", "12-grande-annuncio.html", "NONE"],
    ["Scheda del DM: la grotta per quattro", "49-scheda-dm-grotta.html", "NONE"]
  ] },
  "Remix: blocco 4": { pages: [
    ["La strada per Bazzoxan", "13-strada-per-bazzoxan.html", "NONE"],
    ["La visione dell'Apotheon", "14-visione-apotheon.html", "NONE"],
    ["Indizi verso Bazzoxan", "15-indizi-verso-bazzoxan.html", "NONE"],
    ["Dispensa: il quaderno di Galsariad", "16-quaderno-galsariad.html", "NONE"],
    ["Scheda del DM: capitolo 2", "50-scheda-dm-capitolo-2.html", "NONE"]
  ] },
  "Remix: blocco 5": { tables: "tabelle-blocco5.json", pages: [
    ["Gli studiosi di Ank'Harel", "17-studiosi-di-ankharel.html", "NONE"],
    ["Scheda: Prolix Yusaf", "18-scheda-prolix.html", "NONE"],
    ["Scheda: Question", "19-scheda-question.html", "NONE"],
    ["Scheda: Aloysia Telfan", "20-scheda-aloysia.html", "NONE"],
    ["Intrecci, luoghi e indizi", "21-intrecci-luoghi-indizi.html", "NONE"],
    ["Il nemico tra gli studiosi", "22-il-nemico-tra-gli-studiosi.html", "NONE"],
    ["Scheda del DM: capitolo 3", "51-scheda-dm-capitolo-3.html", "NONE"]
  ] },
  "Remix: blocco 6": { tables: "tabelle-blocco6.json", pages: [
    ["Betrayers' Rise: il remix", "23-betrayers-rise-remix.html", "NONE"],
    ["Alyxian nel Betrayers' Rise", "24-alyxian-nel-rise.html", "NONE"],
    ["Dispensa: il bassorilievo dei Barbed Fields", "25-dispensa-bassorilievo.html", "OBSERVER"],
    ["Dispensa: la statua di Torog", "26-dispensa-statua-torog.html", "OBSERVER"]
  ] },
  "Remix: blocco 7": { tables: "tabelle-blocco7.json", pages: [
    ["Cael Morrow: il remix", "27-cael-morrow-remix.html", "NONE"],
    ["Mappa a punti di Cael Morrow", "28-mappa-a-punti.html", "NONE"],
    ["Accesso a Cael Morrow e sicurezza", "29-accesso-e-sicurezza.html", "NONE"],
    ["Controllo territoriale", "30-controllo-territoriale.html", "NONE"],
    ["Dispensa: rilievo dell'Allegiance", "31-dispensa-rilievo.html", "OBSERVER"],
    ["Scheda del DM: capitolo 5", "53-scheda-dm-capitolo-5.html", "NONE"]
  ] },
  "Remix: blocco 8": { tables: "tabelle-blocco8.json", pages: [
    ["Missioni di fazione: il remix", "32-missioni-di-fazione-remix.html", "NONE"],
    ["Ank'Harel: posta in gioco e rivelazioni", "33-ankharel-posta-e-rivelazioni.html", "NONE"],
    ["Le contese di Ank'Harel", "34-contese-di-ankharel.html", "NONE"],
    ["Le contese di Cael Morrow", "35-contese-di-cael-morrow.html", "NONE"],
    ["Squadre, orologi e mosse delle fazioni", "36-squadre-orologi-mosse.html", "NONE"],
    ["Dispensa: le fazioni di Ank'Harel", "37-dispensa-fazioni-ankharel.html", "OBSERVER"],
    ["Scheda del DM: capitolo 4", "52-scheda-dm-capitolo-4.html", "NONE"]
  ] },
  "Remix: blocco 9": { tables: "tabelle-blocco9.json", pages: [
    ["Il Netherdeep: il remix", "38-netherdeep-remix.html", "NONE"],
    ["Ricordi dell'Apotheon: visioni fuori ordine", "39-ricordi-fuori-ordine.html", "NONE"],
    ["I rivali al finale", "40-rivali-al-finale.html", "NONE"],
    ["Le missioni 6: entrare nel Netherdeep", "41-missioni-6.html", "NONE"],
    ["Epiloghi: fazioni e rivali", "42-epiloghi.html", "NONE"],
    ["Dispensa: ricordi dell'Apotheon", "43-dispensa-ricordi.html", "OBSERVER"],
    ["Scheda del DM: capitolo 6", "54-scheda-dm-capitolo-6.html", "NONE"],
    ["Scheda del DM: capitolo 7", "55-scheda-dm-capitolo-7.html", "NONE"]
  ] },
  "Homebrew mappe": { pages: [
    ["Ruins of Sorrow", "45-ruins-of-sorrow.html", "NONE"],
    ["Stanze extra del Betrayers' Rise", "44-stanze-extra-rise.html", "NONE"],
    ["On a Red Rock Trail", "46-red-rock-trail.html", "NONE"],
    ["Guida al Guided District e ai templi", "48-guided-district.html", "NONE"],
    ["Il Cuore della Disperazione, rivisto", "47-cuore-rivisto.html", "NONE"]
  ] }
};

/** Impronta del testo di una pagina; ignora le differenze che introduce Foundry quando salva l'HTML. */
function textHash(html) {
  let h = 5381;
  for ( const c of html.replace(/\r\n/g, "\n").replace(/<(br|hr) ?\/>/g, "<$1>").trim() ) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
  return h.toString(36);
}

/** Impronte dei testi della v1.2.5 cambiati dopo: le pagine nate allora non hanno ancora il flag synced. */
const LEGACY_HASHES = {
  "11-grande-finale-squadre.html": "1lpwto5",
  "12-grande-annuncio.html": "1ixj7mw",
  "13-strada-per-bazzoxan.html": "bx5i8c"
};

/** I dati di una pagina di diario nata da un file del modulo. */
const pageData = ([name, file, level], content, sort) => ({
  name, type: "text", sort,
  text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
  ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS[level] },
  flags: { [MODULE_ID]: { file, synced: textHash(content) } }
});

/**
 * All'avvio porta nei diari già creati i testi nuovi del modulo e le pagine che mancano. Una pagina si aggiorna solo
 * se il suo testo è ancora quello scritto dal modulo (flag synced): quelle ritoccate a mano non si toccano, e una
 * pagina cancellata dal GM non torna (flag files del diario). Le pagine che il modulo non usa più se ne vanno, se
 * nessuno le ha ritoccate. Nome, permessi e ordine restano quelli del mondo. Se una pagina ritoccata a mano resta indietro
 * rispetto a un testo nuovo del modulo, il GM riceve un avviso, una volta per testo (flag skipped).
 */
async function syncJournals() {
  let changed = 0;
  const skipped = [];
  for ( const [name, { pages }] of Object.entries(JOURNALS) ) {
    const entry = moduleJournal(name);
    if ( !entry ) continue;
    const known = entry.getFlag(MODULE_ID, "files") ?? [];
    const updates = [];
    const creates = [];
    let sort = Math.max(0, ...entry.pages.map(p => p.sort));
    const texts = await Promise.all(pages.map(([, file]) => fetchText(`journal/${file}`)));
    for ( const [i, def] of pages.entries() ) {
      const [pageName, file] = def;
      if ( file in DYNAMIC_PAGES ) continue;
      // Le pagine più vecchie non hanno il flag file: si riconoscono dal nome.
      const page = entry.pages.find(p => p.getFlag(MODULE_ID, "file") === file)
        ?? entry.pages.find(p => !p.getFlag(MODULE_ID, "file") && (p.name === pageName));
      if ( !page && known.includes(file) ) continue;
      const content = texts[i];
      if ( !page ) {
        creates.push(pageData(def, content, sort += CONST.SORT_INTEGER_DENSITY));
        continue;
      }
      const next = textHash(content);
      const now = textHash(page.text.content ?? "");
      const synced = page.getFlag(MODULE_ID, "synced");
      const flags = { [`flags.${MODULE_ID}.file`]: file, [`flags.${MODULE_ID}.synced`]: next };
      if ( now === next ) {
        if ( synced !== next ) updates.push({ _id: page.id, ...flags });
      }
      else if ( now === (synced ?? LEGACY_HASHES[file]) ) {
        updates.push({ _id: page.id, "text.content": content, ...flags });
        changed++;
      }
      else if ( (synced !== next) && (page.getFlag(MODULE_ID, "skipped") !== next) ) {
        await page.setFlag(MODULE_ID, "skipped", next);
        skipped.push(`${page.name} (${name})`);
      }
    }
    if ( updates.length ) await entry.updateEmbeddedDocuments("JournalEntryPage", updates);
    if ( creates.length ) await entry.createEmbeddedDocuments("JournalEntryPage", creates);
    changed += creates.length;
    const files = pages.map(([, file]) => file);
    const retired = known.filter(f => !files.includes(f));
    const leftovers = entry.pages.filter(p => retired.includes(p.getFlag(MODULE_ID, "file"))
      && (textHash(p.text.content ?? "") === p.getFlag(MODULE_ID, "synced"))).map(p => p.id);
    if ( leftovers.length ) await entry.deleteEmbeddedDocuments("JournalEntryPage", leftovers);
    changed += leftovers.length;
    if ( retired.length || files.some(f => !known.includes(f)) ) await entry.setFlag(MODULE_ID, "files", files);
  }
  if ( changed ) ui.notifications.info(`Remix Netherdeep: ${changed} pagine di diario aggiornate o tolte.`);
  await whisperStale("pagine di diario", skipped);
}

/**
 * Crea il diario di un blocco con le pagine HTML del modulo, oppure lo aggiorna se esiste già.
 * Aggiornare tiene l'id del diario (i link restano validi) ma sostituisce le pagine del modulo.
 * @param {string} name                               Nome del diario.
 * @param {Array<[string, string, string]>} [pages]   Come in JOURNALS, da cui si prendono se mancano.
 * @param {object} [options]
 * @param {string} [options.tables]                   File JSON di tabelle da importare prima delle pagine.
 */
async function createJournal(name, pages = JOURNALS[name].pages, { tables } = JOURNALS[name] ?? {}) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può creare il diario.");
  const existing = moduleJournal(name);
  if ( existing ) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: name },
      content: `<p>Il diario «${name}» esiste già. Lo aggiorno con il testo del modulo?</p>
        <p>Le modifiche fatte a mano alle pagine del modulo andranno perse; le pagine aggiunte da te restano.</p>
        ${tables ? "<p>Anche le tabelle casuali del blocco tornano alla versione del modulo.</p>" : ""}`
    });
    if ( !ok ) return existing;
  }

  let data;
  try {
    if ( tables ) await importTables(tables);
    data = await Promise.all(pages.map(async (def, i) => {
      const content = await (DYNAMIC_PAGES[def[1]]?.render() ?? fetchText(`journal/${def[1]}`));
      return pageData(def, content, (i + 1) * CONST.SORT_INTEGER_DENSITY);
    }));
  } catch(err) {
    console.error(err);
    return ui.notifications.error(`Non riesco a leggere i file del diario «${name}», vedi la console (F12).`);
  }

  // Con delle dispense il diario dev'essere almeno Limitato, o i giocatori non lo vedono nella barra laterale;
  // le pagine del GM restano nascoste dalla loro proprietà Nessuna.
  const { LIMITED, NONE } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const entryLevel = data.some(p => p.ownership.default > LIMITED) ? LIMITED : NONE;
  let entry = existing;
  if ( entry ) await updateJournalPages(entry, data, {
    [`flags.${MODULE_ID}.journal`]: name,
    "ownership.default": Math.max(entry.ownership.default ?? NONE, entryLevel)
  });
  else entry = await JournalEntry.implementation.create({
    ...journalPlace(name), pages: data, ownership: { default: entryLevel }, flags: { [MODULE_ID]: { journal: name } }
  });

  // Le pagine generate sono state lette fuori dalla coda: un ricordo arrivato nel frattempo le avrebbe rese vecchie.
  // Rigenerarle in coda le allinea all'ultimo stato salvato.
  for ( const [, file] of pages ) {
    if ( file in DYNAMIC_PAGES ) await inNetherQueue(() => refreshDynamicPage(file));
  }
  entry.sheet.render({ force: true });
  return entry;
}

/** Finestra per scegliere quale diario del modulo creare o aggiornare. */
async function promptCreateJournal() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può creare il diario.");
  const choices = Object.fromEntries(Object.entries(JOURNALS).map(([name, { pages }]) => [name, `${name} · ${pages[0][0]}`]));
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Crea o aggiorna un diario" },
    content: `<div class="form-group"><label>Diario</label>
      <div class="form-fields"><select name="name">${selectOptions(choices)}</select></div></div>`,
    ok: { label: "Crea il diario" }
  });
  if ( data ) return createJournal(data.name);
}

/**
 * Aggiorna sul posto le pagine già presenti, così i link @UUID alle pagine restano validi: abbina prima per file,
 * poi per nome (pagine create prima che il modulo segnasse il file); crea le mancanti e cancella quelle del modulo che
 * non servono più. Le pagine aggiunte dal GM e le copie che ha fatto restano.
 */
async function updateJournalPages(entry, data, entryChanges) {
  const free = entry.pages.filter(p => p.type === "text");
  const claim = test => {
    const i = free.findIndex(test);
    return (i < 0) ? null : free.splice(i, 1)[0];
  };
  const matched = data.map(d => claim(p => p.getFlag(MODULE_ID, "file") === d.flags[MODULE_ID].file));
  data.forEach((d, i) => matched[i] ??= claim(p => p.name === d.name));
  const updates = data.flatMap(({ type, ...changes }, i) => (matched[i] ? [{ _id: matched[i].id, ...changes }] : []));
  const creates = data.filter((d, i) => !matched[i]);
  const files = new Set(data.map(d => d.flags[MODULE_ID].file));
  const leftovers = entry.pages.filter(p => {
    const file = p.getFlag(MODULE_ID, "file");
    return file && !files.has(file);
  }).map(p => p.id);
  if ( leftovers.length ) await entry.deleteEmbeddedDocuments("JournalEntryPage", leftovers);
  if ( updates.length ) await entry.updateEmbeddedDocuments("JournalEntryPage", updates);
  if ( creates.length ) await entry.createEmbeddedDocuments("JournalEntryPage", creates);
  await entry.update(entryChanges);
}

/* -------------------------------------------- */
/*  Ordine dei diari e guida del DM             */
/* -------------------------------------------- */

/** Cartelle dei diari dell'avventura, riconosciute dagli id dell'importazione. */
const BOOK_FOLDERS = {
  start: "N2I4MDI5ZDAwZmYz",
  intro: "YmQxYjRhNzZjM2Zm",
  chapters: [null, "NWJjMDNmMzkwYzg5", "M2M0ODJhMDFlYmYz", "ZGJjMzI5MmUxZTQ5", "M2Y3ZmM1OGFhMmQ0", "NjZiZjA5NDNmYzQ2",
    "ZTk2OGUyNWFlZWI1", "MjZiNjY0MWE0NDVm"],
  paths: ["NmY3NWFlMTZiMzQx", "ZTE0MzlhZjY1Mjlk", "Y2NiZTc1ZWMwM2E2"],             // i tre percorsi di fazione del capitolo 4
  // Riquadri, Appendici, Dispense supplementari, Tesoro, Creature, Dispense illustrate
  references: ["ZTU3NTI0MGM3ZDc5", "NDVjMjk4NGUyOTVl", "MTg2MmQ3ZjJmZDBm", "YzVhZmYyNGNmYmQ3", "YjJjODg3ZWQ3NjA1", "NzBmYThhMTA0ZDJl"]
};
const REFERENCES_FOLDER = "RemixRiferimenti";
const GUIDE_ID = "RemixGuidaDM0001";
const CREDITS_ENTRY = "YjY2YTI0NjE0ZTFl";

/** Nome, cartella e ordine di ogni diario di JOURNALS: in cima al suo capitolo. */
const { start: START, intro: INTRO, chapters: CHAPTERS } = BOOK_FOLDERS;
const JOURNAL_PLACES = {
  "Remix: blocco 1": ["Remix 1 · Rivali, rivelazioni, ruidium", START, -20000],
  "Remix: blocco 2": ["Remix 2 · Jigow e il Festival", CHAPTERS[1], -20000],
  "Remix: blocco 3": ["Remix 3 · Finale dell'Emerald Grotto", CHAPTERS[1], -10000],
  "Remix: blocco 4": ["Remix 4 · Verso Bazzoxan, la visione", CHAPTERS[2], -10000],
  "Remix: blocco 5": ["Remix 5 · Gli studiosi a Bazzoxan", CHAPTERS[3], -20000],
  "Remix: blocco 6": ["Remix 6 · Betrayers' Rise", CHAPTERS[3], -10000],
  "Remix: blocco 7": ["Remix 7 · Cael Morrow a punti", CHAPTERS[5], -10000],
  "Remix: blocco 8": ["Remix 8 · Missioni di fazione", CHAPTERS[4], -10000],
  "Remix: blocco 9": ["Remix 9 · Netherdeep e finale", CHAPTERS[6], -10000],
  "Homebrew mappe": ["Remix · Homebrew mappe", START, -10000]
};
function journalPlace(name) {
  const [title, folder, sort] = JOURNAL_PLACES[name] ?? [];
  return game.folders.get(folder) ? { name: title, folder, sort } : { name };
}

/** Le pagine della guida: numeri dei file in journal/ (remix ed extra) e delle macro, nell'ordine in cui servono. */
const GUIDE_PAGES = [
  { title: "Campagna: sempre a portata di mano", folder: INTRO, remix: [1, 2, 3, 4, 5], macros: [1, 2, 3, 29, 31, 32, 34] },
  { folder: CHAPTERS[1], remix: [56, 6, 7, 8, 9, 10, 11, 12, 49], macros: [6, 7, 37] },
  { folder: CHAPTERS[2], remix: [50, 13, 14, 15, 16], macros: [9] },
  { folder: CHAPTERS[3], remix: [51, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26], extra: [44, 45, 46], macros: [11, 12, 13, 15, 17] },
  { folder: CHAPTERS[4], remix: [52, 32, 33, 34, 36, 37], extra: [48], macros: [21, 22] },
  { folder: CHAPTERS[5], remix: [53, 27, 28, 29, 30, 31, 35, 36], macros: [30, 18, 19, 21, 22] },
  { folder: CHAPTERS[6], remix: [54, 38, 41, 39, 43], macros: [24, 25] },
  { folder: CHAPTERS[7], remix: [55, 40, 42], extra: [47], macros: [26, 27] }
];

const GUIDE_INTRO = `<p>Una pagina per capitolo, da tenere aperta durante la sessione. In ognuna trovi, in quest'ordine:</p>
<ol>
<li>le pagine del remix, che dicono come giocare il capitolo: è la versione che conduci e, quando remix e libro si contraddicono, vale il remix;</li>
<li>gli extra del pacchetto di mappe (missioni secondarie, stanze in più, scontri rivisti), dove ce ne sono;</li>
<li>le macro da lanciare al tavolo;</li>
<li>le sezioni del libro nell'ordine di gioco, da aprire quando serve il dettaglio: stanze, testi da leggere, statistiche. Accanto a ognuna sono indicate le pagine del remix che ne parlano.</li>
</ol>
<h2>Dove sono i diari</h2>
<ul>
<li>Ogni cartella di capitolo si apre con il suo diario del remix; sotto ci sono le sezioni del libro, nell'ordine in cui si giocano.</li>
<li>I diari «Remix N» sono i blocchi del modulo. Dove un testo dice «blocco 7», apri «Remix 7 · Cael Morrow a punti».</li>
<li>Quello che attraversa più capitoli sta in questa cartella: la guida, «Remix 1» e «Remix · Homebrew mappe».</li>
<li>Appendici, tesori, dispense illustrate e riquadri del libro sono nella cartella «Riferimenti».</li>
</ul>`;

/** I testi della guida, [nome, html]: i collegamenti a pagine, macro e sezioni che mancano nel mondo si saltano. */
function guideContents() {
  const entries = Object.keys(JOURNALS).map(moduleJournal);
  const pages = entries.flatMap(e => e.pages.contents);
  const byNumber = (docs, n) => docs.find(d => Number.parseInt(d.getFlag(MODULE_ID, "file")) === n);
  const list = (tag, items) => `<${tag}>\n${items.filter(Boolean).join("\n")}\n</${tag}>`;
  const link = doc => `@UUID[${doc.uuid}]{${doc.name}}`;
  const bySort = (a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, "it");

  const pageItem = (n, where = true) => {
    const page = byNumber(pages, n);
    if ( !page ) return "";
    const heads = [...page.text.content.matchAll(/<h3[^>]*>(.*?)<\/h3>/gs)]
      .map(m => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    return `<li>${link(page)}${where ? ` (${esc(page.parent.name.split(" · ")[0])})` : ""}${
      page.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER ? ", dispensa per i giocatori" : ""}${
      heads.length ? `<br>${heads.slice(0, 6).join(" · ")}${heads.length > 6 ? " · …" : ""}` : ""}</li>`;
  };
  const macroItem = n => {
    const macro = byNumber(game.macros, n);
    if ( !macro ) return "";
    const text = macro.command.match(/^(?:\/\/.*\r?\n)*/)[0].replace(/^\/\/ */gm, "").replace(/\s+/g, " ").trim()
      .replace(/^Macro \([^)]*\): */, "");
    return `<li>${link(macro)}: ${esc(text)}</li>`;
  };
  const bookItem = entry => {
    const refs = pages.filter(p => p.text.content?.includes(`@UUID[JournalEntry.${entry.id}`));
    return `<li>${link(entry)}${refs.length ? ` (nel remix: ${refs.map(link).join(", ")})` : ""}</li>`;
  };
  const bookItems = folder => game.journal.filter(j => (j.folder?.id === folder) && !entries.includes(j)).sort(bySort).map(bookItem);

  const chapters = GUIDE_PAGES.filter(c => game.folders.get(c.folder)).map(({ title, folder, remix, extra, macros }) => {
    const paths = game.folders.filter(f => f.folder?.id === folder).sort(bySort);
    return [title ?? game.folders.get(folder).name, [
      "<h2>Prima il remix</h2>", list("ol", remix.map(n => pageItem(n))),
      ...(extra ? ["<h2>Extra homebrew</h2>", list("ul", extra.map(n => pageItem(n, false)))] : []),
      "<h2>Macro al tavolo</h2>", list("ul", macros.map(macroItem)),
      "<h2>Dal libro, quando serve il dettaglio</h2>",
      list("ol", [...bookItems(folder), ...paths.map(f => `<li>${esc(f.name)}\n${list("ol", bookItems(f.id))}</li>`)])
    ].join("\n")];
  });
  const where = entries.map(e => `<li>${link(e)}${e.folder ? `, nella cartella «${esc(e.folder.name)}»` : ""}</li>`);
  return [["Come usare la guida", `${GUIDE_INTRO}\n<h2>I diari del remix</h2>\n${list("ul", where)}`], ...chapters];
}

/**
 * All'avvio mette in ordine i diari, una volta sola: il remix in cima a ogni capitolo, i materiali di consultazione in
 * «Riferimenti» e, quando ci sono tutti i diari del modulo, la guida del DM. Cambia solo nome, cartella e ordine, e solo
 * di quello che è ancora dove l'hanno lasciato importazione e modulo: ciò che il GM ha già spostato resta lì.
 */
async function organizeJournals() {
  const start = game.folders.get(START);
  const names = Object.keys(JOURNALS);
  if ( !start || !names.some(n => moduleJournal(n)) ) return;

  if ( !start.getFlag(MODULE_ID, "organized") ) {
    const { chapters, paths, references } = BOOK_FOLDERS;
    const loose = ids => ids.map(id => game.folders.get(id)).filter(f => f && !f.folder);
    const refs = loose(references);
    if ( refs.length && !game.folders.get(REFERENCES_FOLDER) ) await Folder.implementation.create({
      _id: REFERENCES_FOLDER, name: "Riferimenti", type: "JournalEntry", sorting: "a",
      sort: (game.folders.get(chapters[7])?.sort ?? 0) + CONST.SORT_INTEGER_DENSITY
    }, { keepId: true });
    await Folder.implementation.updateDocuments([
      // Lo zero la tiene prima anche con la barra laterale in ordine alfabetico.
      { _id: START, sorting: "m", ...(start.name === "INIZIA DA QUI" ? { name: "0 · INIZIA DA QUI" } : {}) },
      ...[INTRO, ...chapters, ...paths].map(id => game.folders.get(id)).filter(Boolean)
        .map(f => ({ _id: f.id, sorting: "m", ...((f.id === INTRO) && !f.folder ? { folder: START } : {}) })),
      ...refs.map(f => ({ _id: f.id, folder: REFERENCES_FOLDER }))
    ]);
    await JournalEntry.implementation.updateDocuments([
      ...names.flatMap(name => {
        const entry = moduleJournal(name);
        if ( !entry ) return [];
        const { name: title, ...place } = journalPlace(name);
        // Il flag va scritto prima di cambiare nome: i diari più vecchi si riconoscono solo da quello.
        return [{ _id: entry.id, [`flags.${MODULE_ID}.journal`]: name,
          ...(entry.name === name ? { name: title } : {}), ...(entry.folder ? {} : place) }];
      }),
      ...(game.journal.get(CREDITS_ENTRY)?.folder?.id === START ? [{ _id: CREDITS_ENTRY, sort: 30000 }] : [])
    ]);
    await start.setFlag(MODULE_ID, "organized", true);
    ui.notifications.info("Remix Netherdeep: diari in ordine, il remix è in cima a ogni capitolo.");
  }

  if ( start.getFlag(MODULE_ID, "guide") || !names.every(n => moduleJournal(n)) ) return;
  if ( !game.journal.get(GUIDE_ID) ) await JournalEntry.implementation.create({
    _id: GUIDE_ID, name: "Guida del DM: scalette dei capitoli", folder: START, sort: -30000,
    pages: guideContents().map(([name, content], i) => ({
      name, type: "text", sort: (i + 1) * CONST.SORT_INTEGER_DENSITY, text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML }
    }))
  }, { keepId: true });
  await start.setFlag(MODULE_ID, "guide", true);
}

/* -------------------------------------------- */
/*  Blocco 10: scene, note e incontri           */
/* -------------------------------------------- */

/**
 * Le note delle aree portano il titolo che devono aprire (flag heading, per esempio «E3: Bivio nella caverna»),
 * scelto quando la nota è stata creata: qui basta trasformarlo nell'ancora, con la stessa regola dell'indice.
 */
function onActivateNote(note, options) {
  const heading = note.document.getFlag(MODULE_ID, "heading");
  if ( heading && note.document.page ) options.anchor = foundry.documents.JournalEntryPage.slugifyHeading(heading);
}

/** Aspetta il prossimo clic sinistro sulla mappa e ne restituisce la posizione. Esc o un cambio di scena annullano. */
function pickCanvasPoint() {
  return new Promise(resolve => {
    const stage = canvas.stage;
    const done = point => {
      stage.off("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
      Hooks.off("canvasTearDown", onTearDown);
      resolve(point);
    };
    const onDown = event => { if ( event.button === 0 ) done(event.getLocalPosition(stage)); };
    const onKey = event => {
      if ( event.key !== "Escape" ) return;
      event.stopPropagation(); // l'Esc annulla solo la scelta, non chiude finestre né deseleziona
      done(null);
    };
    const onTearDown = () => done(null);
    stage.on("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    Hooks.on("canvasTearDown", onTearDown);
  });
}

/**
 * Fa partire un incontro sulla scena attuale: rivela i token, li mette nel combattimento della scena
 * (creato se manca), aggiunge se richiesto i personaggi giocanti e tira l'iniziativa dei PNG.
 * @param {TokenDocument[]} tokens
 * @param {object} [options]
 * @param {boolean} [options.reveal=true]       Rende visibili i token nascosti.
 * @param {boolean} [options.addPCs=true]       Aggiunge anche i token dei giocatori presenti sulla scena.
 * @param {boolean} [options.rollNPCs=true]     Tira l'iniziativa dei PNG appena aggiunti.
 */
async function activateEncounter(tokens, { reveal = true, addPCs = true, rollNPCs = true } = {}) {
  const scene = canvas.scene;
  if ( !tokens.length ) return ui.notifications.warn("Nessun token da attivare.");
  const hidden = tokens.filter(t => t.hidden);
  // Il combattimento in corso su questa scena, o senza scena come quelli creati dal tracker in v14; quelli vecchi o non attivi restano dove sono.
  // (game.combat no: è quello che il tracker mostra, anche se vecchio e non attivo)
  const [combat] = await Promise.all([
    game.combats.find(c => c.active && (!c.scene || (c.scene.id === scene.id))) ?? Combat.implementation.create({ scene: scene.id, active: true }),
    (reveal && hidden.length) ? scene.updateEmbeddedDocuments("Token", hidden.map(t => ({ _id: t.id, hidden: false }))) : null
  ]);
  const fighting = new Set(combat.combatants.map(c => c.tokenId));
  const selected = new Set(tokens);
  const foes = tokens.filter(t => !fighting.has(t.id));
  const pcs = addPCs ? scene.tokens.filter(t => t.actor?.hasPlayerOwner && !selected.has(t) && !fighting.has(t.id)) : [];
  // Il combattente eredita hidden dal token: senza rivelare, resta nascosto anche nel tracker dei giocatori.
  const created = await TokenDocument.implementation.createCombatants([...foes, ...pcs], { combat });
  const npcs = created.filter(c => c.isNPC && (c.initiative === null));
  if ( rollNPCs && npcs.length ) await combat.rollInitiative(npcs.map(c => c.id), { messageMode: "gm" });
  const names = Object.entries(Object.groupBy(tokens, t => t.name))
    .map(([n, l]) => esc(n) + (l.length > 1 ? ` ×${l.length}` : ""));
  await whisperGM(`<h3>Incontro attivato</h3><p>${names.join(", ")}</p>`
    + `<p><em>${reveal ? `Rivelati ${hidden.length}. ` : ""}Nel combattimento: ${foes.length} nuovi`
    + `${pcs.length ? `, più ${pcs.length} personaggi giocanti` : ""}.</em></p>`);
  return combat;
}

/** Raggio proposto, in quadretti, quando l'incontro si sceglie cliccando sulla mappa. */
const ENCOUNTER_RADIUS = 8;

/**
 * Macro «Attiva incontro»: usa i token selezionati; senza selezione chiede di cliccare il centro dell'area
 * e prende i token nascosti di quel piano entro il raggio scelto.
 */
async function promptActivateEncounter() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può attivare un incontro.");
  if ( !canvas.scene ) return ui.notifications.warn("Apri prima una scena.");
  let tokens = canvas.tokens.controlled.map(t => t.document);
  const pickArea = !tokens.length;
  const intro = pickArea
    ? `<p>Nessun token selezionato: dopo aver confermato, clicca sulla mappa al centro dell'area (Esc annulla).</p>
      <div class="form-group"><label>Raggio (quadretti)</label><div class="form-fields">
        <input type="number" name="radius" value="${ENCOUNTER_RADIUS}" min="1" max="60" step="1"></div></div>`
    : `<p>Uso i <strong>${tokens.length}</strong> token selezionati.</p>`;
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Attiva incontro" },
    content: `${intro}
      <div class="form-group"><label>Rivela i token nascosti</label><input type="checkbox" name="reveal" checked></div>
      <div class="form-group"><label>Aggiungi i personaggi giocanti</label><input type="checkbox" name="addPCs" checked></div>
      <div class="form-group"><label>Tira l'iniziativa dei PNG</label><input type="checkbox" name="rollNPCs" checked></div>`,
    ok: { label: pickArea ? "Scegli l'area" : "Attiva" }
  });
  if ( !data ) return;
  if ( pickArea ) {
    ui.notifications.info("Clicca sulla mappa al centro dell'area dell'incontro.");
    const point = await pickCanvasPoint();
    if ( !point ) return;
    const radius = (Number(data.radius) || ENCOUNTER_RADIUS) * canvas.grid.size;
    tokens = canvas.scene.tokens.filter(t => {
      if ( !t.hidden || (t.level !== canvas.level.id) ) return false; // solo il piano che il GM sta guardando
      const c = t.getCenterPoint();
      return Math.hypot(c.x - point.x, c.y - point.y) <= radius;
    });
    if ( !tokens.length ) return ui.notifications.warn("Nessun token nascosto in quel raggio, su questo piano.");
    canvas.tokens.releaseAll();
    for ( const t of tokens ) t.object?.control({ releaseOthers: false });
  }
  return activateEncounter(tokens, { reveal: !!data.reveal, addPCs: !!data.addPCs, rollNPCs: !!data.rollNPCs });
}

// La mappa del GM ha width/height doppi del viewBox: la scena la ridimensiona a size (cael-morrow.json)
// e resta nitida anche ingrandita. Le coordinate dei punti sono nel viewBox, cioè già in coordinate di scena.
const CAEL_SCENE_IMG = `modules/${MODULE_ID}/img/cael-morrow-gm.svg`;
const CAEL_SCENE_NAME = "Cael Morrow: mappa a punti";
const CAEL_SCENE_FLAG = "cael-morrow";
const CAEL_NOTE_OFFSET = 22; // icona in alto a destra del cerchio, così il codice disegnato resta leggibile

/**
 * Crea (o aggiorna) la scena «Cael Morrow: mappa a punti» con una nota per ogni punto del pointcrawl.
 * Ogni nota apre la pagina «Mappa a punti di Cael Morrow» del blocco 7 sul titolo del punto.
 */
async function createCaelScene() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può creare la scena.");
  const page = caelPage();
  if ( !page ) return ui.notifications.warn(`Manca la pagina «${CAEL_PAGE}»: ${rebuildHint(7)}`);
  const { nodes, size } = await caelMap();
  let scene = game.scenes.find(s => s.getFlag(MODULE_ID, "scene") === CAEL_SCENE_FLAG);
  if ( scene?.getFlag(MODULE_ID, "locked") ) {
    return ui.notifications.warn(`La scena «${scene.name}» è bloccata: sbloccala per rifare le note.`);
  }
  if ( scene ) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: CAEL_SCENE_NAME },
      content: "<p>La scena esiste già. Aggiorno la mappa e rifaccio le note dei punti (le altre note restano)?</p>"
    });
    if ( !ok ) return;
    await scene.update(size);
  }
  else {
    const folder = game.folders.find(f => (f.type === "Scene") && f.name.startsWith("Capitolo 5"));
    scene = await Scene.implementation.create({
      name: CAEL_SCENE_NAME, folder: folder?.id ?? null, navigation: false, ...size, padding: 0,
      grid: { type: CONST.GRID_TYPES.GRIDLESS, size: 100 },
      tokenVision: false, fog: { mode: CONST.FOG_EXPLORATION_MODES.DISABLED },
      journal: page.parent.id, journalEntryPage: page.id,
      flags: { [MODULE_ID]: { scene: CAEL_SCENE_FLAG } }
    });
  }
  // In v14 lo sfondo sta sul livello della scena: il vecchio campo background in create viene ignorato.
  await scene.levels.contents[0]?.update({ background: { src: CAEL_SCENE_IMG, color: "#050d16" } });
  const old = scene.notes.filter(n => n.getFlag(MODULE_ID, "area")).map(n => n.id);
  if ( old.length ) await scene.deleteEmbeddedDocuments("Note", old);
  await scene.createEmbeddedDocuments("Note", nodes.map(n => ({
    entryId: page.parent.id, pageId: page.id, x: n.x + CAEL_NOTE_OFFSET, y: n.y - CAEL_NOTE_OFFSET,
    text: nodeTitle(n), iconSize: 32, texture: { src: "icons/svg/book.svg" },
    flags: { [MODULE_ID]: { area: n.code, heading: nodeTitle(n) } }
  })));
  ui.notifications.info(`Scena «${scene.name}»: ${nodes.length} note sui punti.`);
  return scene;
}

/**
 * Blocca o sblocca una scena: gli script del remix (scenefix, createCaelScene) non toccano le scene bloccate,
 * così i ritocchi fatti a mano su note e token restano.
 * @param {boolean} locked
 * @param {Scene} [scene]      Di default la scena che stai guardando.
 */
async function lockScene(locked, scene = canvas.scene) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può bloccare le scene.");
  if ( !scene ) return ui.notifications.warn("Nessuna scena aperta.");
  if ( !!scene.getFlag(MODULE_ID, "locked") === locked ) {
    return ui.notifications.info(`La scena «${scene.name}» è già ${locked ? "bloccata" : "sbloccata"}.`);
  }
  if ( locked ) await scene.setFlag(MODULE_ID, "locked", true);
  else await scene.unsetFlag(MODULE_ID, "locked");
  ui.notifications.info(locked
    ? `Scena «${scene.name}» bloccata: gli script del remix non la toccano più.`
    : `Scena «${scene.name}» sbloccata.`);
  return scene;
}

/* -------------------------------------------- */
/*  Battle map del pacchetto CalloftheNetherdeep */
/* -------------------------------------------- */

// mappack.py (cor-cotn-traduzione) prepara immagini e worlds/<mondo>/netherdeep-maps/capN.json con muri, luci
// e pin già in pixel di scena; qui si creano le scene. Tutto quello che crea l'import porta il flag MAP_FLAG:
// rilanciando si rifà solo quello, i ritocchi a mano (token, muri disegnati, note tue) restano.
const MAP_FLAG = "map";
const MAP_PIN_ICONS = { book: "icons/svg/book.svg", remix: "icons/svg/sun.svg" };
const MAP_REGION_COLORS = { passage: "#2aa7d6", hazard: "#d6332a" };
// Sopra questa oscurità la luce globale si spegne da sola: le varianti notturne non vanno toccate a mano.
const MAP_GLOBAL_LIGHT_MAX = 0.3;
// Una luce della battle map è spenta nella variante «v» se ne ha un'altra («variant») o se «v» è tra le sue «offIn».
const mapLightOff = ({ variant, offIn }, v) => variant ? variant !== v : !!offIn?.includes(v);

/** Titoli dei diari del libro (non di quelli del remix) indicizzati per slug: le pagine che li hanno, in ordine. */
function bookHeadings() {
  const index = new Map();
  const parser = new DOMParser();
  for ( const entry of game.journal ) {
    if ( entry.getFlag(MODULE_ID, "journal") ) continue;
    for ( const page of entry.pages ) {
      if ( (page.type !== "text") || !page.text.content ) continue;
      const doc = parser.parseFromString(page.text.content, "text/html");
      for ( const h of doc.querySelectorAll("h1, h2, h3, h4, h5, h6") ) {
        const key = foundry.documents.JournalEntryPage.slugifyHeading(h.textContent);
        if ( !index.has(key) ) index.set(key, []);
        if ( !index.get(key).includes(page) ) index.get(key).push(page);
      }
    }
  }
  return index;
}

const byElevation = (a, b) => (a.elevation.bottom ?? -Infinity) - (b.elevation.bottom ?? -Infinity);

/** I dati dei livelli di una scena dal catalogo, dal basso verso l'alto. */
const mapLevelData = levels => levels.map((l, i) => ({
  name: l.name, elevation: l.elevation, sort: i,
  background: { src: l.src, color: "#000000" }, foreground: { src: l.foreground ?? null }
}));

/** Allinea i livelli della scena a quelli del catalogo (dal basso verso l'alto) e li restituisce in ordine. */
async function syncMapLevels(scene, levels) {
  const current = scene.levels.contents.sort(byElevation);
  const docs = mapLevelData(levels);
  const updates = docs.slice(0, current.length).map((d, i) => ({ _id: current[i].id, ...d }));
  if ( updates.length ) await scene.updateEmbeddedDocuments("Level", updates);
  const surplus = current.slice(docs.length).map(l => l.id);
  if ( surplus.length ) await scene.deleteEmbeddedDocuments("Level", surplus);
  if ( docs.length > current.length ) await scene.createEmbeddedDocuments("Level", docs.slice(current.length));
  return scene.levels.contents.sort(byElevation);
}

/**
 * Rifà una scena già importata, oppure prepara i dati completi di una scena nuova: quelle le crea importMapScenes,
 * tutte insieme. Creare la scena vuota e riempirla costava fino a 9 richieste al server per scena.
 * @returns {Promise<Scene|object>}  La scena rifatta, oppure i dati con cui creare quella nuova.
 */
async function importMapScene(data, scene, folder, headings, missing) {
  // Lo stesso titolo può stare in più pagine (First Eclipse: guida del bazar e missione): il pin può sceglierla per nome.
  const bookPage = (heading, pageName) => {
    const pages = headings.get(foundry.documents.JournalEntryPage.slugifyHeading(heading)) ?? [];
    const page = pages.find(p => p.name === pageName) ?? pages[0];
    if ( !page ) missing.add(heading);
    return page;
  };
  const page = bookPage(data.heading);
  const variants = data.variants ?? [];
  const firstVariant = variants[0]?.name ?? null;
  const sceneData = {
    name: data.name, width: data.width, height: data.height, padding: 0,
    grid: { type: CONST.GRID_TYPES.SQUARE, ...data.grid },
    // v14: fog.exploration non esiste più (verrebbe scartato in silenzio), si usa fog.mode.
    // Nebbia condivisa: un solo documento di esplorazione per scena invece di uno per giocatore.
    tokenVision: data.vision,
    fog: { mode: data.vision ? CONST.FOG_EXPLORATION_MODES.SHARED : CONST.FOG_EXPLORATION_MODES.DISABLED },
    // Senza luce globale un PG con visione 0 vede solo i cerchi delle luci, anche di giorno.
    environment: {
      ...(data.darkness != null ? { darknessLevel: data.darkness } : {}),
      globalLight: { enabled: data.vision && (data.globalLight !== false), darkness: { max: MAP_GLOBAL_LIGHT_MAX } }
    },
    journal: page?.parent.id ?? null, journalEntryPage: page?.id ?? null,
    flags: { [MODULE_ID]: { [MAP_FLAG]: data.key, variants, variant: firstVariant } }
  };
  // Passaggi che il GM ha già attivato o spento: le regioni rinascono, il loro stato no.
  const passageState = new Map();
  if ( scene ) {
    for ( const region of scene.regions ) {
      const behavior = region.behaviors.find(b => b.getFlag(MODULE_ID, MAP_FLAG));
      if ( behavior ) passageState.set(region.getFlag(MODULE_ID, "link"), behavior.disabled);
    }
    await scene.update(sceneData);
    for ( const type of ["Wall", "AmbientLight", "Note", "Tile", "Region"] ) {
      const ids = scene.getEmbeddedCollection(type).filter(d => d.getFlag(MODULE_ID, MAP_FLAG)).map(d => d.id);
      if ( ids.length ) await scene.deleteEmbeddedDocuments(type, ids);
    }
  }

  // I livelli di una scena nuova nascono con lei: i loro id si scelgono qui, così muri, luci e pin li possono citare.
  const levelIds = scene ? (await syncMapLevels(scene, data.levels)).map(l => l.id)
    : data.levels.map(() => foundry.utils.randomID());
  const flags = { [MODULE_ID]: { [MAP_FLAG]: true } };
  const walls = data.levels.flatMap((l, i) => l.walls.map(w => ({ ...w, levels: [levelIds[i]], flags })));
  // Luci legate a una variante: accese solo con quella; «off_in»: spente solo in quelle (applyMapVariant le scambia).
  const lights = data.levels.flatMap((l, i) => l.lights.map(({ variant, off_in: offIn, ...light }) => ({
    ...light, elevation: l.elevation.bottom, levels: [levelIds[i]],
    hidden: mapLightOff({ variant, offIn }, firstVariant),
    flags: { [MODULE_ID]: { ...flags[MODULE_ID], ...(variant && { variant }), ...(offIn && { offIn }) } }
  })));
  // I pin stanno sul livello di partenza: senza, Foundry li mostra su tutti i piani.
  const start = data.start ?? 0;
  const notes = data.pins.flatMap(pin => {
    const target = pin.remix ? modulePage(pin.remix) : bookPage(pin.heading, pin.page);
    if ( !target ) {
      if ( pin.remix ) missing.add(`pagina del remix ${pin.remix} (crea prima il diario del suo blocco)`);
      return [];
    }
    return [{
      entryId: target.parent.id, pageId: target.id, x: pin.x, y: pin.y, text: pin.label, iconSize: 40,
      elevation: data.levels[start].elevation.bottom, levels: [levelIds[start]],
      texture: { src: pin.remix ? MAP_PIN_ICONS.remix : MAP_PIN_ICONS.book },
      flags: { [MODULE_ID]: { [MAP_FLAG]: true, area: pin.code ?? null, heading: pin.heading ?? null } }
    }];
  });
  // I tetti sfumano quando un token ci passa sotto; i cataloghi vecchi non hanno level/elevation sulle tile.
  // Il catalogo dà l'angolo in alto a sinistra, in v14 x/y della tile sono il punto d'ancoraggio (il centro).
  const tiles = (data.tiles ?? []).map(({ src, level = 0, roof, ...t }) => ({
    ...t, x: t.x + (t.width / 2), y: t.y + (t.height / 2), texture: { src }, elevation: t.elevation ?? data.levels[level].elevation.bottom, levels: [levelIds[level]],
    occlusion: { modes: roof ? [CONST.OCCLUSION_MODES.FADE] : [] }, flags
  }));
  // Regioni solo per il GM: i passaggi verso un'altra scena li collega linkMapPassages, i pericoli sono segnati e basta.
  const regions = (data.regions ?? []).map(r => ({
    name: r.name, color: MAP_REGION_COLORS[r.kind] ?? MAP_REGION_COLORS.passage,
    shapes: [{ type: "rectangle", x: r.x, y: r.y, width: r.width, height: r.height }],
    levels: [levelIds[start]], visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
    flags: { [MODULE_ID]: { [MAP_FLAG]: true, link: `${data.key}#${r.name}`, to: r.to ?? null,
      disabled: passageState.get(`${data.key}#${r.name}`) ?? !!r.disabled } }
  }));
  // I livelli v14 non hanno un buio proprio: una cantina sotto una scena di giorno prenderebbe la luce globale.
  // Una regione «Adjust Darkness Level» legata al livello alza il buio lì; la soglia della luce globale è
  // controllata punto per punto (EffectsCanvasGroup#testInsideLight), quindi sopra 0.3 la cantina resta buia.
  const dark = data.levels.flatMap((l, i) => (l.darkness == null) ? [] : [{
    name: `Buio: ${l.name}`, color: MAP_REGION_COLORS.hazard,
    shapes: [{ type: "rectangle", x: 0, y: 0, width: data.width, height: data.height }],
    levels: [levelIds[i]], visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
    behaviors: [{ type: "adjustDarknessLevel", name: "Buio del livello",
      system: { mode: foundry.data.regionBehaviors.AdjustDarknessLevelRegionBehaviorType.MODES.OVERRIDE, modifier: l.darkness } }],
    flags: { [MODULE_ID]: { [MAP_FLAG]: true, darkness: true } }
  }]);
  regions.push(...dark);
  // thumb: null perché con lo sfondo già nei dati Foundry lo caricherebbe intero per farne la miniatura
  // (Scene#_preCreate); le scene importate non l'hanno mai avuta.
  if ( !scene ) return {
    ...sceneData, walls, lights, notes, tiles, regions, thumb: null, folder: folder?.id ?? null, navigation: false,
    levels: mapLevelData(data.levels).map((l, i) => ({ ...l, _id: levelIds[i] })), initialLevel: levelIds[start]
  };
  if ( walls.length ) await scene.createEmbeddedDocuments("Wall", walls);
  if ( lights.length ) await scene.createEmbeddedDocuments("AmbientLight", lights);
  if ( notes.length ) await scene.createEmbeddedDocuments("Note", notes);
  if ( tiles.length ) await scene.createEmbeddedDocuments("Tile", tiles);
  if ( regions.length ) await scene.createEmbeddedDocuments("Region", regions);
  // Sempre: un reimport può spostare il livello di partenza o eliminare quello vecchio.
  await scene.update({ initialLevel: levelIds[start] });
  return scene;
}

/**
 * Collega i passaggi delle battle map (regione «to» = chiave scena#nome) con un comportamento Teleport Token.
 * Si controlla su tutte le scene a ogni import: un capitolo reimportato ricrea le sue regioni, e i passaggi che
 * puntavano lì vanno aggiornati. Si cambia solo la meta: se il GM ha attivato o spento un passaggio, resta così.
 * Il teletrasporto chiede conferma a chi muove (choice) senza svelare la meta; quelli che il libro fa scattare
 * solo in certi momenti nascono disattivati e li attiva il GM.
 * @returns {Promise<string[]>}  Mete non ancora importate.
 */
async function linkMapPassages() {
  const regions = game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)).flatMap(s => s.regions.contents)
    .filter(r => r.getFlag(MODULE_ID, MAP_FLAG));
  const byLink = new Map(regions.map(r => [r.getFlag(MODULE_ID, "link"), r]));
  const missing = [];
  for ( const region of regions ) {
    const to = region.getFlag(MODULE_ID, "to");
    if ( !to ) continue;
    const [behavior, ...extra] = region.behaviors.filter(b => b.getFlag(MODULE_ID, MAP_FLAG));
    if ( extra.length ) await region.deleteEmbeddedDocuments("RegionBehavior", extra.map(b => b.id));
    const target = byLink.get(to);
    if ( !target ) {
      missing.push(to);
      if ( behavior ) await behavior.delete();
      continue;
    }
    // Le mete nella stessa scena sono salvate come uuid relativi.
    const destinations = [...(behavior?.system.destinations ?? [])]
      .map(uuid => foundry.utils.parseUuid(uuid, { relative: behavior })?.uuid);
    if ( behavior && (destinations.length === 1) && (destinations[0] === target.uuid) ) continue;
    if ( behavior ) await behavior.update({ "system.destinations": [target.uuid] });
    else await region.createEmbeddedDocuments("RegionBehavior", [{
      type: "teleportToken", name: "Passaggio", disabled: !!region.getFlag(MODULE_ID, "disabled"),
      system: { destinations: [target.uuid], choice: true, revealed: false },
      flags: { [MODULE_ID]: { [MAP_FLAG]: true } }
    }]);
  }
  return missing;
}

/**
 * Crea (o rifà) le scene di un capitolo dal catalogo preparato da mappack.py. Le scene bloccate si saltano; se è bloccata
 * quella che porta il segno del capitolo preparato non si rifà niente, perché la preparazione non potrebbe rimettere i pin.
 * @param {number} chapter
 */
async function importMapScenes(chapter) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può importare le mappe.");
  const path = `worlds/${game.world.id}/netherdeep-maps/cap${chapter}.json`;
  const response = await fetch(path, { cache: "no-store" });
  if ( !response.ok ) return ui.notifications.warn(`Manca ${path}: prepara il capitolo con mappack.py.`);
  const { folder: folderName, scenes } = await response.json();
  const folder = game.folders.find(f => (f.type === "Scene") && f.name.startsWith(folderName));
  const existing = new Map(game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)).map(s => [s.getFlag(MODULE_ID, MAP_FLAG), s]));
  const locked = scenes.filter(d => existing.get(d.key)?.getFlag(MODULE_ID, "locked"));
  const todo = scenes.filter(d => !locked.includes(d));
  const redo = todo.filter(d => existing.has(d.key)).length;
  const prepared = redo ? game.scenes.filter(s => s.getFlag(MODULE_ID, `chapter${chapter}`)) : [];
  const blocked = prepared.find(s => s.getFlag(MODULE_ID, "locked"));
  if ( blocked ) return ui.notifications.warn(`«${blocked.name}» è bloccata e il capitolo ${chapter} non si può preparare di nuovo: sbloccala, poi reimporta.`);
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: `Mappe del capitolo ${chapter}` },
    content: `<p>Creo <strong>${todo.length - redo}</strong> scene nuove${redo
      ? ` e rifaccio sfondi, muri, luci, pin e regioni di <strong>${redo}</strong> già importate (token e aggiunte tue restano)` : ""}.</p>
      ${prepared.length ? `<p>Poi il modulo prepara di nuovo il capitolo: porte, passaggi e pin tornano a posto, ma tornano anche i token,
        i PNG, gli oggetti e la playlist del modulo che avevi cancellato.</p>` : ""}
      ${locked.length ? `<p>Salto le scene bloccate: ${locked.map(d => esc(d.name)).join(", ")}.</p>` : ""}`
  });
  if ( !ok ) return;
  // Rifare muri e pin toglie anche quelli della preparazione del capitolo: via il segno, così se l'import si interrompe ci pensa l'avvio.
  for ( const s of prepared ) await s.unsetFlag(MODULE_ID, `chapter${chapter}`);
  const headings = bookHeadings();
  const missing = new Set();
  const done = [];
  const fresh = [];
  for ( const data of todo ) {
    const scene = existing.get(data.key);
    (scene ? done : fresh).push(await importMapScene(data, scene, folder, headings, missing));
  }
  // Le scene nuove nascono complete (livelli, muri, luci, pin, tile, regioni) in una sola richiesta per capitolo.
  if ( fresh.length ) done.push(...await Scene.implementation.createDocuments(fresh));
  if ( missing.size ) ui.notifications.warn(`Titoli non trovati nei diari: ${[...missing].join("; ")}`);
  const unlinked = await linkMapPassages();
  if ( unlinked.length ) ui.notifications.info(`Passaggi da collegare quando importi la scena di arrivo: ${unlinked.join("; ")}`);
  ui.notifications.info(`Capitolo ${chapter}: ${done.length} scene pronte nella cartella «${folder?.name ?? "senza cartella"}».`);
  if ( prepared.length ) await PREPARE_CHAPTERS[chapter - 1]();
  return done;
}

/**
 * Cambia la variante della battle map (giorno/notte, con o senza carro…): sostituisce lo sfondo di ogni livello.
 * @param {string} name
 * @param {Scene} [scene]
 */
async function applyMapVariant(name, scene = canvas.scene) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può cambiare la mappa.");
  const variant = scene?.getFlag(MODULE_ID, "variants")?.find(v => v.name === name);
  if ( !variant ) return ui.notifications.warn(`La scena non ha la variante «${name}».`);
  // Luci e buio prima dello sfondo: cambiare lo sfondo ricarica il canvas.
  // Si toccano solo le luci che cambiano stato tra la variante uscente e quella entrante: le altre spente a mano
  // restano spente.
  const previous = scene.getFlag(MODULE_ID, "variant");
  const lights = scene.lights.contents.flatMap(l => {
    const tags = l.flags[MODULE_ID] ?? {};
    const hidden = mapLightOff(tags, name);
    return (hidden !== mapLightOff(tags, previous)) && (hidden !== l.hidden) ? [{ _id: l.id, hidden }] : [];
  });
  await Promise.all([
    lights.length ? scene.updateEmbeddedDocuments("AmbientLight", lights) : null,
    scene.update({
      ...(variant.darkness != null ? { "environment.darknessLevel": variant.darkness } : {}),
      [`flags.${MODULE_ID}.variant`]: name
    })
  ]);
  const levels = scene.levels.contents.sort(byElevation);
  const updates = variant.srcs.flatMap((src, i) => levels[i] ? [{ _id: levels[i].id, "background.src": src }] : []);
  await scene.updateEmbeddedDocuments("Level", updates);
  ui.notifications.info(`«${scene.name}»: ${name}.`);
  return scene;
}

async function promptMapVariant() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può cambiare la mappa.");
  const scene = canvas.scene;
  const variants = scene?.getFlag(MODULE_ID, "variants") ?? [];
  if ( variants.length < 2 ) return ui.notifications.warn("Questa scena non ha varianti da scegliere.");
  const current = scene.getFlag(MODULE_ID, "variant");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: scene.name },
    content: `<div class="form-group"><label>Variante</label>
      <select name="variant">${variants.map(v => selectOption(v.name, v.name, current)).join("")}</select></div>`,
    ok: { label: "Cambia" }
  });
  if ( data ) return applyMapVariant(data.variant, scene);
}

/* -------------------------------------------- */
/*  Mostri homebrew del pacchetto di mappe      */
/* -------------------------------------------- */

/** Flag degli attori creati da importHomebrewActors: la chiave del catalogo, per rifarli al posto giusto. */
const HOMEBREW_FLAG = "homebrew";

/** Parti di danno dnd5e da coppie [formula, tipo] del catalogo. */
function damageParts(list = []) {
  return list.map(([formula, type]) => ({ custom: { enabled: true, formula }, types: [type] }));
}

/** Le attività dnd5e di una voce del catalogo: attacco, tiro salvezza, danno o cura, nell'ordine in cui servono. */
function homebrewActivities(entry) {
  const activation = { type: entry.a === "legendary" ? "legendary" : (entry.a ?? ""), value: entry.cost ?? 1 };
  const consumption = (entry.recharge || entry.per) ? { targets: [{ type: "itemUses", value: "1" }] } : { targets: [] };
  const list = [];
  if ( entry.atk ) list.push({
    type: "attack", activation, consumption,
    range: { value: String(entry.atk.range ?? entry.atk.r), long: entry.atk.long ? String(entry.atk.long) : "", units: "ft" },
    attack: { flat: true, bonus: String(entry.atk.b), type: { value: entry.atk.long ? "ranged" : "melee", classification: "weapon" } },
    damage: { includeBase: false, parts: damageParts(entry.atk.dmg) }
  });
  // Il tiro salvezza che segue un attacco (prono, pietrificato…) non consuma usi e non ha un'attivazione sua.
  if ( entry.save ) list.push({
    type: "save", activation: entry.atk ? { ...activation, type: "" } : activation, consumption: entry.atk ? { targets: [] } : consumption,
    save: { ability: [entry.save.ab], dc: { calculation: "", formula: String(entry.save.dc) } },
    damage: { onSave: entry.save.half ? "half" : "none", parts: damageParts(entry.save.dmg) }
  });
  if ( entry.dmgRoll ) list.push({ type: "damage", activation, consumption, damage: { parts: damageParts(entry.dmgRoll) } });
  if ( entry.heal ) list.push({ type: "heal", activation, consumption, healing: { custom: { enabled: true, formula: entry.heal }, types: ["healing"] } });
  if ( !list.length && entry.a ) list.push({ type: "utility", activation, consumption });
  return Object.fromEntries(list.map(activity => {
    const _id = foundry.utils.randomID();
    return [_id, { _id, ...activity }];
  }));
}

/** I dati di un oggetto (privilegio o arma naturale) da una voce del catalogo. */
function homebrewItem(entry, img) {
  const uses = entry.recharge ? { max: "1", spent: 0, recovery: [{ period: "recharge", formula: String(entry.recharge), type: "recoverAll" }] }
    : entry.per ? { max: "1", spent: 0, recovery: [{ period: entry.per, type: "recoverAll" }] }
    : { max: "", spent: 0, recovery: [] };
  const system = { description: { value: `<p>${entry.d}</p>` }, activities: homebrewActivities(entry), uses };
  if ( entry.t === "weapon" ) Object.assign(system, { type: { value: "natural" }, equipped: true, proficient: 1 });
  else system.type = { value: "monster" };
  return { name: entry.n, type: entry.t ?? "feat", img, system };
}

/** I dati dell'attore (senza oggetti) da una voce del catalogo; base = attore del libro da cui prendere ritratto e token. */
function homebrewActorData(m, base) {
  const prof = Math.max(2, Math.floor((m.cr - 1) / 4) + 2);
  const abilities = Object.fromEntries(Object.entries(m.abilities)
    .map(([k, value]) => [k, { value, proficient: m.saves.includes(k) ? 1 : 0 }]));
  const skills = Object.fromEntries(m.skills.map(k => [k, { value: 1 }]));
  const passive = 10 + Math.floor((m.abilities.wis - 10) / 2) + (m.skills.includes("prc") ? prof : 0);
  const speeds = Object.fromEntries(["walk", "burrow", "climb", "fly", "swim"].map(k => [k, String(m.speed[k] ?? 0)]));
  const img = m.img ?? base?.img ?? "icons/svg/mystery-man.svg";
  const cells = { huge: 3, lg: 2 }[m.size] ?? 1;
  return {
    name: m.name, type: "npc", img,
    prototypeToken: base ? { ...base.prototypeToken.toObject(), name: m.name, actorLink: false }
      : { name: m.name, texture: { src: img }, width: cells, height: cells },
    system: {
      abilities, skills,
      attributes: {
        ac: { calc: m.acCalc ?? "natural", flat: m.ac },
        hp: { value: m.hp[0], max: m.hp[0], formula: m.hp[1] },
        movement: { units: "ft", speeds, hover: false },
        senses: { units: "ft", ranges: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0, ...m.senses },
          special: [m.sensesSpecial, `Percezione passiva ${passive}`].filter(Boolean).join(", ") }
      },
      details: {
        cr: m.cr, alignment: m.alignment,
        type: { value: m.type, subtype: m.subtype ?? "", swarm: m.swarm ?? "" },
        biography: { value: `<p>${m.bio}</p>` }
      },
      traits: {
        size: m.size,
        dr: { value: m.dr ?? [], bypasses: m.drBypass ?? [] },
        di: { value: m.di ?? [] },
        ci: { value: m.ci ?? [] },
        // Telepatia nel campo di dnd5e: la scheda la mostra e la converte nelle unità del mondo.
        languages: { value: m.languages ?? [], custom: "",
          communication: m.telepathy ? { telepathy: { value: m.telepathy, units: "ft" } } : {} }
      },
      resources: {
        legact: { max: m.legact ?? 0, spent: 0 },
        legres: { max: m.legres ?? 0, spent: 0 },
        lair: { value: !!m.lair, initiative: 20 }
      }
    },
    flags: { [MODULE_ID]: { [HOMEBREW_FLAG]: m.key } }
  };
}

/**
 * Crea (o rifà) gli attori dei mostri homebrew del pacchetto: i nuovi mostri del Netherdeep e gli Alyxian rivisti.
 * Gli Alyxian del libro restano intatti: da loro si prendono solo ritratto e token.
 * Un attore già creato si aggiorna sul posto (stesso id): i token in scena e i link @UUID restano validi.
 */
async function importHomebrewActors() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può creare gli attori.");
  const catalog = JSON.parse(await fetchText("journal/mostri-homebrew.json"));
  const existing = new Map(catalog.map(m => [m.key, game.actors.find(a => a.getFlag(MODULE_ID, HOMEBREW_FLAG) === m.key)]));
  const redo = [...existing.values()].filter(Boolean).map(a => esc(a.name));
  if ( redo.length ) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Mostri homebrew" },
      content: `<p>Questi attori esistono già: ${redo.join(", ")}. Li rifaccio?</p>
        <p>Le modifiche alle loro schede e gli oggetti aggiunti andranno persi.</p>`
    });
    if ( !ok ) return;
  }
  const folder = await moduleFolder("Actor");
  const created = [];
  for ( const m of catalog ) {
    const base = m.base ? game.actors.find(a => (a.name === m.base) && !a.getFlag(MODULE_ID, HOMEBREW_FLAG)) : null;
    if ( m.base && !base ) ui.notifications.warn(`Non trovo l'attore del libro «${m.base}»: «${m.name}» resta senza ritratto.`);
    const { flags, ...data } = homebrewActorData(m, base);
    const items = m.items.map(entry => homebrewItem(entry, data.img));
    const actor = existing.get(m.key);
    if ( !actor ) {
      created.push(await Actor.implementation.create({ ...data, flags, folder: folder.id, items }));
      continue;
    }
    // system e token si sostituiscono interi (il catalogo è la fonte); cartella, permessi e altri flag restano.
    const { type, ...changes } = data;
    await actor.update(changes, { recursive: false });
    await actor.deleteEmbeddedDocuments("Item", actor.items.map(i => i.id));
    await actor.createEmbeddedDocuments("Item", items);
    created.push(actor);
  }
  ui.notifications.info(`Mostri homebrew: ${created.length} attori nella cartella «${folder.name}».`);
  return created;
}

async function promptImportMapScenes() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può importare le mappe.");
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Mappe: importa un capitolo" },
    content: `<div class="form-group"><label>Capitolo</label><div class="form-fields">
      <input type="number" name="chapter" value="1" min="1" max="7" step="1"></div></div>`,
    ok: { label: "Importa" }
  });
  if ( data ) return importMapScenes(Number(data.chapter));
}

/* -------------------------------------------- */
/*  Emerald Grotto: taratura                    */
/* -------------------------------------------- */

const GROTTO_SHARK = "ODc4ODU5NDdlNTBh";
const GROTTO_IRVAN = "MWY1NDI5OGJlMTRm";
const GROTTO_SCENE = "MGIxNjhiNDE3ZDc4"; // lo squalo sta anche nella galleria «Pagina dei token», da lasciare com'è

/** Quanti personaggi sono assegnati ai giocatori. */
const partySize = () => game.actors?.filter(a => (a.type === "character") && a.hasPlayerOwner).length ?? 0;

/** Al tavolo ci sono al massimo tre personaggi? Senza personaggi assegnati si usa la taratura per quattro. */
function isSmallParty() {
  const party = partySize();
  return (party > 0) && (party <= 3);
}

/** Punti ferita dello squalo: normal a 10 round o meno (o 16 e più), helped da 11 a 15, quando i rivali aiutano. */
function grottoSharkHp() {
  return isSmallParty() ? { normal: 55, helped: 95 } : { normal: 75, helped: 126 };
}

/**
 * Tara l'Emerald Grotto per il gruppo (tre o quattro personaggi di 3° livello). Agisce sui token della scena: la scheda dello squalo
 * resta quella del libro. Rilanciarla è innocuo.
 * @param {object} [options]
 * @param {number} [options.hp]                 Punti ferita attuali dello squalo (predefiniti: grottoSharkHp).
 * @param {boolean} [options.benchIrvan=true]   Toglie Irvan dalla scena.
 * @param {Scene} [scene]
 */
async function tuneGrotto({ hp = grottoSharkHp().normal, benchIrvan = true } = {}, scene = canvas.scene) {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può tarare la grotta.");
  const sharks = scene?.tokens.filter(t => t.actor && (t.actorId === GROTTO_SHARK)) ?? [];
  if ( !sharks.length ) return ui.notifications.warn("In questa scena non c'è lo squalo lunare: apri «Emerald Grotto» o trascina qui il suo token.");
  for ( const { actor } of sharks ) {
    await actor.update({ "system.attributes.hp.value": hp });
    const bite = actor.items.find(i => i.name === "Morso");
    await bite?.update({
      "system.damage.base.number": 2,
      "system.description.value": bite.system.description.value.replace("22 (3d10 + 6)", "17 (2d10 + 6)")
    });
  }
  const irvan = benchIrvan ? scene.tokens.filter(t => t.actorId === GROTTO_IRVAN).map(t => t.id) : [];
  if ( irvan.length ) await scene.deleteEmbeddedDocuments("Token", irvan);
  await whisperGM(`<h3>Emerald Grotto: taratura</h3><p>Squalo lunare: ${hp} punti ferita, morso 2d10 + 6.${irvan.length ? " Irvan è fuori dalla grotta." : ""}</p>`);
}

/** All'avvio tara la grotta una volta sola (flag tuned sul token): dopo, le scelte del GM restano. A scontro iniziato (squalo ferito o Irvan visibile) lo squalo tiene i suoi PF se è ferito e Irvan resta. */
async function autoTuneGrotto() {
  const scene = game.scenes.get(GROTTO_SCENE);
  const shark = scene?.tokens.find(t => t.actor && (t.actorId === GROTTO_SHARK));
  if ( !shark || shark.getFlag(MODULE_ID, "tuned") || scene.getFlag(MODULE_ID, "locked") ) return;
  const { value, max } = shark.actor.system.attributes.hp;
  const wounded = value < max;
  const benchIrvan = !wounded && !scene.tokens.some(t => (t.actorId === GROTTO_IRVAN) && !t.hidden);
  await tuneGrotto({ hp: wounded ? value : grottoSharkHp().normal, benchIrvan }, scene);
  await shark.setFlag(MODULE_ID, "tuned", true);
}

/** Ritocchi per quattro personaggi, scena per scena: token da togliere e punti ferita di partenza (solo token non collegati alla scheda). */
const SCENE_TUNING = {
  // Betrayers' Rise: un teschio infuocato (R6), un drider (R8), Irvan (R16).
  YjBjZjVkMTJmNGU4: { remove: ["MjExN2ZlNzFjYTQx", "YTBlZmU3MjNjMDRl", "MzYzYmYxZGExZDdi"] },
  // Strade del Sigil District: il secondo assassino di «L'elefante nella stanza».
  Y2I5YjQ3ZDZkNGNh: { remove: ["ZDNkMGZjMmZkOTg4"] },
  // Strade del Suncut Bazaar: l'elefante di polvere di «Elefanti scatenati».
  ZTViOTQyMDY0YjA3: { hp: { MDU0ZGFlYjIzZDUz: 69 } },
  // Incontri a Cael Morrow: due bloodfin (M16), un serpentmaw (M10), lo sciame di sorrowfish (M13), Irvan. Qui molti token nascono visibili.
  MGIxNDFkMjY1YWIw: { visible: true, remove: ["MGQ0ZGNkNDM1OTVk", "NDFiNzI0OTlkNTE5", "M2UwNzQxNzU3ZTQ1", "YTdiYWY1MDA5ZmY2", "NWNiZTk1MmY0OTdh"] },
  // Il Netherdeep: N1, N7 (un guerriero della prima ondata, i quattro cavalieri della terza), N12, N14, N16, N22 (quattro cadaveri su otto), N23, le due copie di Irvan.
  YjFlYzBmMjA5MDFj: { visible: true, remove: [
    "ZmVmZTQyMWI0YjBl",
    "YTk3OTYyYTgxODU5", "MWU3N2FmYTM4ZjM3", "MzYwMzJkMTg5MGUw", "NTYyZDY1YmFhOGVm", "YmNmNjViNDk5MGQ0",
    "Zjk4ZDIyZTVlNmRj", "YjgzMTUzZDJlMDNl", "ZjcxYmE4YzE2NDA3", "YTE2YWEwNzViMzRh",
    "MTdkZmQ3MGYxZmMz", "NDA0NjAyZDVlZDhj", "NmEzNmQ4N2FkZWEy", "NzU4YWM0NjNiYzU3",
    "YjM3NDczYzI0Mjhk", "NDAxMDgyOGIyYjVi", "NjAwNTQyY2FlZGM3"
  ] },
  // Cuore della Disperazione: Irvan.
  NTFkNjAxYzBmYzc3: { remove: ["M2U0MzRmMzlkNWQx"] }
};

/** All'avvio applica SCENE_TUNING una volta sola (flag tuned sulla scena); i token già rivelati restano come sono. Con visible si toccano anche quelli, se nella scena non ci sono personaggi. */
async function autoTuneScenes() {
  for ( const [id, { remove = [], hp = {}, visible = false }] of Object.entries(SCENE_TUNING) ) {
    const scene = game.scenes.get(id);
    if ( !scene || scene.getFlag(MODULE_ID, "tuned") || scene.getFlag(MODULE_ID, "locked") ) continue;
    const all = visible && !scene.tokens.some(t => t.actor?.hasPlayerOwner);
    const untouched = scene.tokens.filter(t => all || t.hidden);
    const extras = untouched.filter(t => remove.includes(t.id));
    const weakened = untouched.filter(t => t.actor?.system.attributes.hp.value > hp[t.id]); // chi è già più debole resta com'è
    const notes = [
      ...extras.map(t => `${esc(t.name)}: tolto dalla scena. Per rimetterlo, trascina di nuovo l'attore.`),
      ...weakened.map(t => `${esc(t.name)}: parte da ${hp[t.id]} punti ferita.`)
    ];
    if ( extras.length ) await scene.deleteEmbeddedDocuments("Token", extras.map(t => t.id));
    for ( const t of weakened ) await t.actor.update({ "system.attributes.hp.value": hp[t.id] });
    if ( notes.length ) await whisperGM(`<h3>${esc(scene.name)}: taratura per quattro</h3><ul>${notes.map(n => `<li>${n}</li>`).join("")}</ul>`);
    await scene.setFlag(MODULE_ID, "tuned", true);
  }
}

async function promptTuneGrotto() {
  if ( !game.user.isGM ) return ui.notifications.warn("Solo il GM può tarare la grotta.");
  const { normal, helped } = grottoSharkHp();
  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "Emerald Grotto: taratura" },
    content: `<div class="form-group"><label>Arrivo in E10</label><div class="form-fields"><select name="hp">
        <option value="${normal}">10 round o meno, oppure 16 o più (${normal} PF)</option>
        <option value="${helped}">Da 11 a 15 round, con i rivali (${helped} PF)</option>
      </select></div></div>
      <div class="form-group"><label>Togli Irvan</label>
        <div class="form-fields"><input type="checkbox" name="benchIrvan" checked></div></div>`,
    ok: { label: "Applica" }
  });
  if ( data ) return tuneGrotto({ hp: Number(data.hp), benchIrvan: !!data.benchIrvan });
}

/* -------------------------------------------- */
/*  Capitolo 1: scena, PNG, oggetti e audio     */
/* -------------------------------------------- */

const GROTTO_BATTLE_MAP = "5yP2U4UK5wegbdr5";

/** Token della battle map: [attore, x, y, lato in caselle, altri dati]. Nascono nascosti, se i dati non dicono altro. */
const GROTTO_TOKENS = [
  [GROTTO_SHARK, 4680, 1800, 3, { light: { bright: 10, dim: 20, color: "#cfe3ff", alpha: 0.3 } }], // E10
  ["NDA4NWY5YzY3NWIx", 4320, 480, 1],   // E6, sciame di quipper
  ["ZTFlMzgzODgxODRh", 1680, 3120, 2],  // E7, piovra gigante
  ["ZWVlZjUzZjc1MjVi", 1200, 2400, 2, { disposition: 0 }],  // E3, Maggie
  ["NGZiNjRhZmJjODcy", 3960, 1440, 1, { disposition: 0 }],  // Ayo, nel cunicolo che entra in E10
  ["YTI0ZDg1Y2NjMmJi", 3960, 1560, 1, { disposition: 0 }],  // Dermot
  ["Zjk0NDUzZTE2YTE4", 3960, 1680, 1, { disposition: 0 }]   // Galsariad
];

/** Nel catalogo delle mappe i pin E5 ed E9 sono scambiati e E6 è nel cunicolo: [area, da x, da y, a x, a y]. */
const GROTTO_PIN_FIXES = [
  ["E5", 3180, 3060, 3180, 1740],
  ["E9", 3180, 1740, 3180, 3060],
  ["E6", 3420, 900, 4380, 420]
];

/** Mette i token nella scena (data.level: il nome di un altro piano). Un attore che c'è già non si tocca: l'ha messo il GM, o un avvio precedente. */
async function placeTokens(scene, list) {
  const present = new Set(scene.tokens.map(t => t.actorId));
  const level = scene._source.initialLevel ?? undefined;
  const tokens = [];
  for ( const [id, x, y, size, data = {}] of list ) {
    const actor = game.actors.get(id);
    if ( !actor || present.has(id) ) continue;
    const floor = data.level && scene.levels.find(l => l.name === data.level);
    const token = await actor.getTokenDocument({ hidden: true, ...data, x, y, width: size, height: size, level: floor?.id ?? level,
      ...(floor && { elevation: floor.elevation.bottom }) }, { parent: scene });
    tokens.push(token.toObject());
  }
  if ( tokens.length ) await scene.createEmbeddedDocuments("Token", tokens);
  return tokens;
}

/** Dati di placeTokens: punti ferita di partenza, e più copie dello stesso attore. */
const tokenHp = value => ({ delta: { system: { attributes: { hp: { value } } } } });
const tokenCopies = (id, spots, data) => spots.map(([x, y, width = 1]) => [id, x, y, width, data]);

/**
 * Trova o crea una regione col suo comportamento. Senza il flag «map»: un reimport delle mappe la lascia al suo posto.
 * @param {number[][]} areas  Rettangoli [x, y, larghezza, altezza].
 */
async function ensureRegion(scene, link, name, areas, levels) {
  return scene.regions.find(r => r.getFlag(MODULE_ID, "link") === link)
    ?? (await scene.createEmbeddedDocuments("Region", [{
      name, color: MAP_REGION_COLORS.passage, levels, visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
      shapes: areas.map(([x, y, width, height]) => ({ type: "rectangle", x, y, width, height })), flags: { [MODULE_ID]: { link } }
    }]))[0];
}
async function ensureBehavior(region, type, name, system, disabled = false) {
  if ( !region.behaviors.size ) await region.createEmbeddedDocuments("RegionBehavior", [{ type, name, system, disabled }]);
}
const teleportTo = region => ({ destinations: [region.uuid], choice: true, revealed: false });

/** Prepara la battle map: pin, regione della frana e token. Quello che il GM ha già spostato o messo resta com'è. */
async function prepareGrottoMap(scene) {
  const pins = GROTTO_PIN_FIXES.flatMap(([area, x, y, toX, toY]) => {
    const note = scene.notes.find(n => (n.getFlag(MODULE_ID, "area") === area) && (n.x === x) && (n.y === y));
    return note ? [{ _id: note.id, x: toX, y: toY }] : [];
  });
  const sheet = modulePage("49-scheda-dm-grotta.html");
  const general = scene.notes.find(n => n.pageId && (n.pageId === modulePage("11-grande-finale-squadre.html")?.id));
  if ( sheet && general ) pins.push({ _id: general.id, pageId: sheet.id });
  if ( pins.length ) await scene.updateEmbeddedDocuments("Note", pins);

  const slide = scene.regions.find(r => r.getFlag(MODULE_ID, "link") === "cap1-emerald-grotto#E5 · Frana");
  const [shape] = slide?.shapes ?? [];
  if ( (shape?.x === 2520) && (shape?.y === 2520) ) {
    await slide.update({ shapes: [{ type: "rectangle", x: 2760, y: 1440, width: 1080, height: 900 }] });
  }

  const level = scene._source.initialLevel ?? undefined;
  const extra = [["12-grande-annuncio.html", 4980, 1500], ["14-visione-apotheon.html", 5100, 3300]].flatMap(([file, x, y]) => {
    const page = modulePage(file);
    if ( !page || scene.notes.some(n => n.pageId === page.id) ) return [];
    return [{ entryId: page.parent.id, pageId: page.id, x, y, text: page.name, iconSize: 40, levels: level ? [level] : [],
      texture: { src: MAP_PIN_ICONS.remix }, flags: { [MODULE_ID]: { [MAP_FLAG]: true } } }];
  });
  if ( extra.length ) await scene.createEmbeddedDocuments("Note", extra);

  const tokens = await placeTokens(scene, GROTTO_TOKENS);
  if ( tokens.some(t => t.actorId === GROTTO_SHARK) ) await tuneGrotto({ benchIrvan: false }, scene);
}

const ORC = "ZTE5ZWZhY2FlNjI1";
const GOBLIN = "YTRjZTI0YWIzZWQy";

/** PNG del festival senza scheda propria: [nome, attore del libro da copiare, attore che presta il volto se il popolo è un altro]. */
const FESTIVAL_NPCS = [
  ["Anziano Ushru", "ODVmNTllYzNlMjhm", ORC],
  ["Anziano Colbu Kaz", "ODVmNTllYzNlMjhm", GOBLIN],
  ["Maryl Bronzefang", "ZDc0YjJhMDM5NDY5", ORC],
  ["Omo", GOBLIN],
  ["Madama Ixti", "YzNmMzdhZmM3NzZj"],
  ["Grath", "YzNmMzdhZmM3NzZj", ORC],
  ["Brin Tallowmere", "YzNmMzdhZmM3NzZj"]
];

const MEDAL = { type: "equipment", system: { type: { value: "wondrous" }, rarities: ["common"], properties: ["mgc"], uses: { max: "1" } } };
const MEDAL_IMG = "icons/commodities/treasure/medal-ribbon-gold-blue.webp";

/** Oggetti del capitolo: la descrizione viene dal diario del libro nel mondo (entry), così il modulo non la ripete. */
const CHAPTER1_ITEMS = [
  ...[["Medaglia del pasticcio di carne", "ZjZjNDNkOTZjNGUw"], ["Medaglia del labirinto", "ODM4YWJkOTI0YWRl"],
    ["Medaglia della conchiglia", "ODMwZjM2NGU4MTQ2"], ["Medaglia del muscolo", "NzlmYTgxNjRmYWYx"],
    ["Medaglia delle paludi", "ZThlZWZkZTEyYzhh"], ["Medaglia dell'horizonback", "ODJjNmU2YzFiODgy"],
    ["Medaglia dell'arguzia", "Njk2ZDA5OTNlNzBh"]].map(([name, entry]) => ({ name, entry, img: MEDAL_IMG, ...MEDAL })),
  { name: "Gioiello delle Tre Preghiere (dormiente)", entry: "ZWU5Nzc3ODRhNDc4", type: "equipment",
    img: "icons/equipment/neck/necklace-astrology-sun-gold.webp",
    // Non identificato: la descrizione del libro nomina già Alyxian e i tre dèi.
    system: { type: { value: "wondrous" }, rarities: ["legendary"], properties: ["mgc"], attunement: "required", identified: false,
      uses: { max: "3", recovery: [{ period: "dawn", type: "recoverAll" }] },
      unidentified: { name: "Pendente d'oro", description: "<p>Un disco d'oro appeso a una catenina sottile. Scintilla come l'alba.</p>" } } },
  { name: "Occhio di Smeraldo", type: "loot", img: "icons/equipment/neck/necklace-faceted-gold-green.webp",
    system: { price: { value: 500, denomination: "gp" }, description: {
      value: "<p>Amuleto d'oro e smeraldo grande quanto un palmo. A fine gara torna agli anziani di Jigow.</p>" } } },
  { name: "Pozione di respirare sott'acqua", entry: "YmFlOTZlMzg2MjI5", type: "consumable",
    img: "icons/consumables/potions/potion-tube-corked-bubbling-green.webp",
    system: { type: { value: "potion" }, rarities: ["uncommon"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } }
];

/** Testo di un oggetto dalla sua pagina di diario, senza il titolo e senza le note del DM. */
function bookItemText(entryId) {
  const html = game.journal.get(entryId)?.pages.find(p => p.type === "text")?.text.content ?? "";
  return html.replace(/<section class="secret"[\s\S]*?<\/section>/g, "").replace(/<h4>[\s\S]*?<\/h4>/g, "").trim();
}

/** Tracce di Ember (facoltativo): [nome, file, volume]. Bastano i file: il modulo può essere spento. */
const EMBER_AUDIO = "modules/ember/assets/Audio";
const CHAPTER1_SOUNDS = [
  ["Festival", "environment/voices/loops/festival-crowd.ogg", 0.4],
  ["Gare", "environment/voices/loops/crowd-cheering-on-fight.ogg", 0.4],
  ["Fiume (J3, J10)", "environment/water/loops/wide-river-waves.ogg", 0.4],
  ["Grotta", "environment/underground/loops/cavern-drone.ogg", 0.4],
  ["Squalo", "Music/beast-combat/low-drum.ogg", 0.5]
];

/** La cartella CapN_REMIX, dentro quella del modulo. */
async function chapterFolder(chapter, type) {
  const found = game.folders.find(f => (f.type === type) && (f.getFlag(MODULE_ID, "chapter") === chapter));
  return found ?? Folder.implementation.create({
    name: `Cap${chapter}_REMIX`, type, folder: (await moduleFolder(type)).id, flags: { [MODULE_ID]: { chapter } }
  });
}

/** Id fissi dei documenti di un capitolo, dal loro posto nell'elenco: le schede del DM li linkano, quindi le voci nuove vanno in fondo. */
const chapterId = (chapter, kind, n) => `RemixCap${chapter}${kind}${String(n).padStart(2, "0")}`;

/**
 * Crea PNG, oggetti e playlist di un capitolo. Il flag chapterN sui documenti evita i doppioni se si riparte a metà.
 * @returns {Promise<boolean>}  Le tracce di Ember ci sono?
 */
async function createChapterContent(chapter, { npcs = [], items = [], sounds }) {
  const key = `chapter${chapter}`;
  const made = name => d => d.getFlag(MODULE_ID, key) === name;
  const flags = name => ({ [MODULE_ID]: { [key]: name } });
  npcs = npcs.map(([name, id], i) => [name, id, chapterId(chapter, "Actor", i + 1)]).filter(([name, id]) => game.actors.get(id) && !game.actors.some(made(name)));
  if ( npcs.length ) {
    const folder = (await chapterFolder(chapter, "Actor")).id;
    await Actor.implementation.createDocuments(npcs.map(([name, id, newId]) => {
      const { _id, _stats, sort, ownership, ...data } = game.actors.get(id).toObject();
      return { ...data, _id: newId, name, folder, flags: flags(name),
        prototypeToken: { ...data.prototypeToken, name, actorLink: true, disposition: 0 } };
    }), { keepId: true });
  }

  items = items.map((item, i) => ({ ...item, _id: chapterId(chapter, "Items", i + 1) })).filter(({ name, entry }) => (!entry || bookItemText(entry)) && !game.items.some(made(name)));
  if ( items.length ) {
    const folder = (await chapterFolder(chapter, "Item")).id;
    await Item.implementation.createDocuments(items.map(({ entry, system, ...data }) => ({
      ...data, folder, flags: flags(data.name),
      system: { ...system, source: { rules: "2014" }, ...(entry && { description: { value: bookItemText(entry) } }) }
    })), { keepId: true });
  }

  return createChapterPlaylist(chapter, sounds);
}

/**
 * La playlist di un capitolo, se le tracce di Ember ci sono e la playlist non c'è già.
 * @returns {Promise<boolean>}  Le tracce di Ember ci sono?
 */
async function createChapterPlaylist(chapter, sounds) {
  const key = `chapter${chapter}`;
  const audio = (await fetch(`${EMBER_AUDIO}/${sounds[0][1]}`, { method: "HEAD" })).ok;
  if ( audio && !game.playlists.some(p => p.getFlag(MODULE_ID, key) === "playlist") ) await Playlist.implementation.create({
    _id: chapterId(chapter, "Audio", 0), name: `Cap${chapter}_REMIX`, mode: CONST.PLAYLIST_MODES.DISABLED, flags: { [MODULE_ID]: { [key]: "playlist" } },
    sounds: sounds.map(([name, file, volume], i) => ({ _id: chapterId(chapter, "Audio", i + 1), name, path: `${EMBER_AUDIO}/${file}`,
      volume, repeat: true, fade: 1500 }))
  }, { keepId: true });
  return audio;
}

/** La scheda del capitolo 1 nei pin «Remix» del festival e in cima alla sua pagina della guida, nata prima della scheda. */
async function linkChapter1Sheet() {
  const sheet = modulePage("56-scheda-dm-capitolo-1.html");
  const theory = modulePage("07-festival-del-merito.html");
  if ( !sheet || !theory ) return;
  for ( const scene of game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)?.startsWith?.("cap1-") && !s.getFlag(MODULE_ID, "locked")) ) {
    const pins = scene.notes.filter(n => n.pageId === theory.id).map(n => ({ _id: n.id, pageId: sheet.id }));
    if ( pins.length ) await scene.updateEmbeddedDocuments("Note", pins);
  }
  const guide = game.journal.get(GUIDE_ID)?.pages.find(p => p.name === game.folders.get(CHAPTERS[1])?.name);
  const html = guide?.text.content ?? "";
  if ( html.includes("<ol>") && !html.includes(sheet.uuid) ) {
    await guide.update({ "text.content": html.replace("<ol>", () => `<ol>\n<li>@UUID[${sheet.uuid}]{${sheet.name}}</li>`) });
  }
}

/**
 * All'avvio prepara il capitolo 1 una volta sola (flag chapter1 sulla battle map della grotta). Se si interrompe a metà
 * riparte senza doppioni (flag chapter1 sui documenti); a lavoro finito, quello che il GM cancella non torna.
 */
async function prepareChapter1() {
  const scene = game.scenes.get(GROTTO_BATTLE_MAP);
  if ( !scene || scene.getFlag(MODULE_ID, "chapter1") || scene.getFlag(MODULE_ID, "locked") ) return;
  await prepareGrottoMap(scene);

  // La mappa del libro non ha visione: squalo e quipper lì si vedrebbero subito. Se ci sono i personaggi, si sta già giocando.
  const old = game.scenes.get(GROTTO_SCENE);
  if ( old && !old.getFlag(MODULE_ID, "locked") && !old.tokens.some(t => t.actor?.hasPlayerOwner) ) {
    const seen = old.tokens.filter(t => !t.hidden).map(t => ({ _id: t.id, hidden: true }));
    if ( seen.length ) await old.updateEmbeddedDocuments("Token", seen);
  }

  await linkChapter1Sheet();
  const audio = await createChapterContent(1, { npcs: FESTIVAL_NPCS, items: CHAPTER1_ITEMS, sounds: CHAPTER1_SOUNDS });
  await scene.setFlag(MODULE_ID, "chapter1", true);
  await whisperGM(`<h3>Capitolo 1 pronto</h3><p>La battle map dell'Emerald Grotto ha token nascosti e pin. PNG e oggetti sono nelle cartelle «Cap1_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 2: viaggio e stazione carovaniera  */
/* -------------------------------------------- */

const AURORA_VETERAN = "MDJkZGMyZjc2MGU5";
const IRVAN_CLASSIC_TOKEN = "NzBlMmViN2VkNGQ0";
const JUSTICE = "hHrvv7I39knY8gjC";
const RICE_PUDDING = "EuxDGP3WNBjy4xhg";

/** Token delle battle map del capitolo 2, per chiave della mappa (formato di placeTokens). */
function chapter2Tokens() {
  const small = isSmallParty();
  const neutral = { disposition: 0 };
  const seen = { disposition: 0, hidden: false };
  const hp = tokenHp;
  const many = tokenCopies;
  return {
    // La stazione: chi c'è di sicuro si vede, chi dipende da com'è andata nasce nascosto.
    "cap2-emerald-loop": [
      ["NWO4pm9pstiGJbsK", 3360, 1440, 1, seen],     // Gaeya Iliera
      ["AotqXly7qgZ6AeTO", 3000, 1440, 1, seen],     // Tyvak
      ["vfWw1RNtwukSBD9O", 3000, 1560, 1, seen],     // Moghra
      ["FAWUbthItuY9gEBj", 3240, 1680, 1, seen],     // Lanata
      ["HuJHOFsx50TwRggC", 3120, 1680, 1, seen],     // Robur
      ...many("NDY2NWRlOTM2YWM3", [[2400, 1440], [3840, 1560]], seen),  // Capi bugbear
      ...many(AURORA_VETERAN, [[3240, 1200], [3480, 1320], [2880, 1440], [3480, 1680], [3000, 1800], [4080, 1200]], seen),
      ["NzBjNDFjNDczZGQx", 1080, 1680, 4, { ...seen, name: "Big Yuyo" }],
      ["uVNnMiZjgBPaUWEt", 1680, 1920, 1, seen],     // Papà Drazagorr
      ["YjMxZWNhNmEyOWZi", 960, 1800, 1, seen],      // Babbo Kelbadurn
      ["SiibJCuGYx5kobIr", 1560, 2280, 1, seen],     // Zia Jaller
      [JUSTICE, 3480, 1560, 1, neutral],
      [RICE_PUDDING, 2160, 720, 2, neutral],
      [GROTTO_IRVAN, 2880, 1560, 1, neutral],        // Al falò con il clan
      ["NGZiNjRhZmJjODcy", 3240, 360, 1, neutral],   // Ayo, in L4
      ["YTI0ZDg1Y2NjMmJi", 3360, 360, 1, neutral],   // Dermot
      ["Zjk0NDUzZTE2YTE4", 3240, 480, 1, neutral],   // Galsariad
      ["ZWVlZjUzZjc1MjVi", 3000, 600, 2, neutral]    // Maggie
    ],
    "cap2-altopiano": [
      ["N2FhY2I4MDA5NzJm", 1080, 480, 2],            // Moorbounder irsuto
      ["N2FhY2I4MDA5NzJm", 1800, 1320, 2, hp(26)],   // Insegue Justice, entra al terzo round
      [RICE_PUDDING, 1440, 960, 2, neutral],
      [JUSTICE, 1440, 960, 1, neutral]
    ],
    "cap2-carro-ribaltato": many("M2ZiZjVlMTA0YWM5", [[1560, 960], [1920, 960]]),  // Fuochi fatui
    "cap2-strada-lunga": [["NmE3MWMzYjEwZWE1", 3240, 720, 2, hp(small ? 40 : 52)]],  // Vrock
    "cap2-scogliera": [
      ...many(AURORA_VETERAN, [[1080, 1320], [960, 1440], [1560, 1440], [1080, 1680], [1320, 1680], [1560, 1680]], neutral),
      ["ZDA3YzJlN2U4ZWU4", 1320, 1320, 1, neutral]   // Esploratore cuoco
    ],
    // Di riserva
    "cap2-ciglio-strada": [
      ["YWViZGY4OGY3Nzhi", 1800, 1800, 1, { name: "Six-Knives" }],
      ...many("OTFjNjg1NzdjZTYx", [[1560, 1680], [2040, 1680], [1560, 1920], [2040, 1920], [1320, 1800], [2280, 1800]].slice(0, small ? 4 : 6))
    ],
    "cap2-burrone": [
      ["ZjFkY2I2MzFlMDkw", 1260, 1120, 1],           // Demone ombra
      ...(small ? [] : [["OWNiMTJlMDcwZjM2", 1260, 910, 1]])  // Quasit
    ]
  };
}

/** Variante con cui si gioca l'incontro della scaletta. Cambia solo se la scena è ancora su quella di partenza. */
const CHAPTER2_VARIANTS = {
  "cap2-emerald-loop": "Notte",
  "cap2-ciglio-strada": "Giorno",
  "cap2-scogliera": "Notte: cattivo presagio"
};

/** Le scale di Big Yuyo: un passaggio tra la stazione e il dorso, e il cambio di livello verso la torre (v14). */
async function linkBigYuyo(station, yuyo) {
  const level = yuyo._source.initialLevel;
  const upper = yuyo.levels.find(l => l.id !== level);
  const ground = await ensureRegion(station, "chapter2-yuyo-terra", "L2a · Scala di Big Yuyo", [[1320, 2160, 120, 120]], [station._source.initialLevel]);
  const back = await ensureRegion(yuyo, "chapter2-yuyo-dorso", "L2a · Scala verso la radura", [[720, 1560, 120, 120]], [level]);
  await ensureBehavior(ground, "teleportToken", "Passaggio", teleportTo(back));
  await ensureBehavior(back, "teleportToken", "Passaggio", teleportTo(ground));
  if ( !upper ) return;
  const tower = await ensureRegion(yuyo, "chapter2-yuyo-torre", "L2d · Scala della torre", [[840, 960, 120, 120]], [level, upper.id]);
  await ensureBehavior(tower, "changeLevel", "Scala", {});
}

/** Nella mappa del libro: PNG neutrali invece che ostili, Irvan al falò con il clan, un solo Papà Drazagorr. */
async function fixClassicStation() {
  const scene = game.scenes.get("ZTg0Y2QxYzdiMzNj");
  if ( !scene || scene.getFlag(MODULE_ID, "locked") || scene.tokens.some(t => t.actor?.hasPlayerOwner) ) return;
  const updates = scene.tokens.filter(t => t.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE).map(t => ({
    _id: t.id, disposition: 0, ...((t.id === IRVAN_CLASSIC_TOKEN) && (t.x === 1890) && (t.y === 280) && { x: 1400, y: 910 })
  }));
  if ( updates.length ) await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
  const [first, ...others] = scene.tokens.filter(t => t.actorId === "uVNnMiZjgBPaUWEt").sort((a, b) => a.hidden - b.hidden);
  const doubles = others.filter(t => t.hidden).map(t => t.id);
  if ( first && doubles.length ) await scene.deleteEmbeddedDocuments("Token", doubles);
}

const WEAPON_PLUS_1 = { rarities: ["uncommon"], magicalBonus: "1", proficient: null };

const CHAPTER2_ITEMS = [
  { name: "Pugnale +1 di Kierchaly Wastewalker", entry: "MGJhOWU5NTBiMzcz", type: "weapon", img: "icons/weapons/daggers/dagger-blue.webp",
    system: { ...WEAPON_PLUS_1, type: { value: "simpleM", baseItem: "dagger" }, properties: ["fin", "lgt", "thr", "mgc"],
      damage: { base: { number: 1, denomination: 4, types: ["piercing"] } }, range: { value: 6, long: 18, units: "m" } } },
  { name: "Ascia da battaglia +1 di Tyvak", entry: "NjMxNTJkYmQ3OWNj", type: "weapon", img: "icons/weapons/axes/axe-battle-black.webp",
    system: { ...WEAPON_PLUS_1, type: { value: "martialM", baseItem: "battleaxe" }, properties: ["ver", "mgc"],
      damage: { base: { number: 1, denomination: 8, types: ["slashing"] }, versatile: { number: 1, denomination: 10, types: ["slashing"] } } } },
  { name: "Occhiali della notte", entry: "ODBlNjdiMzA5MzRk", type: "equipment", img: "icons/equipment/head/goggles-leather-tan.webp",
    system: { type: { value: "wondrous" }, rarities: ["uncommon"], properties: ["mgc"] } },
  { name: "Pozione di forza del gigante delle colline", entry: "OGY1OTI1OGQ3YjE4", type: "consumable",
    img: "icons/consumables/potions/bottle-round-corked-green.webp",
    system: { type: { value: "potion" }, rarities: ["uncommon"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Anello di Irvan", type: "loot", img: "icons/equipment/finger/ring-crown-silver-blue.webp",
    system: { price: { value: 250, denomination: "gp" }, description: { value: "<p>Anello d'argento con un piccolo zaffiro.</p>" } } }
];

const CHAPTER2_SOUNDS = [
  ["Viaggio nelle lande", "environment/wind/loops/desolate-field-wind.ogg", 0.4],
  ["Bosco della stazione", "environment/wind/loops/wind-tree-rustle.ogg", 0.4],
  ["Falò", "environment/fire-and-heat/loops/campfire.ogg", 0.4],
  ["Cattivo presagio", "environment/wind/loops/whisper-wind.ogg", 0.4],
  ["Scontro", "Music/beast-combat/low-drum.ogg", 0.5]
];

/** All'avvio prepara il capitolo 2 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map della stazione). */
async function prepareChapter2() {
  const scenes = new Map(game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)?.startsWith?.("cap2-"))
    .map(s => [s.getFlag(MODULE_ID, MAP_FLAG), s]));
  const station = scenes.get("cap2-emerald-loop");
  if ( !station || station.getFlag(MODULE_ID, "chapter2") || station.getFlag(MODULE_ID, "locked") ) return;
  const tokens = chapter2Tokens();
  const theory = modulePage("13-strada-per-bazzoxan.html");
  const sheet = modulePage("50-scheda-dm-capitolo-2.html");
  for ( const [key, scene] of scenes ) {
    if ( scene.getFlag(MODULE_ID, "locked") ) continue;
    const pins = (sheet && theory) ? scene.notes.filter(n => n.pageId === theory.id).map(n => ({ _id: n.id, pageId: sheet.id })) : [];
    if ( pins.length ) await scene.updateEmbeddedDocuments("Note", pins);
    if ( tokens[key] ) await placeTokens(scene, tokens[key]);
    const variants = scene.getFlag(MODULE_ID, "variants") ?? [];
    const wanted = CHAPTER2_VARIANTS[key];
    if ( variants.some(v => v.name === wanted) && (scene.getFlag(MODULE_ID, "variant") === variants[0].name) ) {
      await applyMapVariant(wanted, scene);
    }
  }
  const yuyo = scenes.get("cap2-big-yuyo");
  if ( yuyo && !yuyo.getFlag(MODULE_ID, "locked") ) await linkBigYuyo(station, yuyo);
  await fixClassicStation();
  const audio = await createChapterContent(2, { items: CHAPTER2_ITEMS, sounds: CHAPTER2_SOUNDS });
  await station.setFlag(MODULE_ID, "chapter2", true);
  await whisperGM(`<h3>Capitolo 2 pronto</h3><p>Le battle map del viaggio e della stazione hanno token e pin. Gli oggetti sono nella cartella «Cap2_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 3: Bazzoxan e Betrayers' Rise      */
/* -------------------------------------------- */

const CLASSIC_RISE = "YjBjZjVkMTJmNGU4";
const AURORA_KNIGHT = "YjVlNjc5ZDFiNWRk";
const ALOYSIA = "M2NhMTZkYTIwNGI0";
const PROLIX = "ODY3ZTU3NDYxZjY4";
const VERIN = "NDNlNzhlZTUwMjMw";
const MOUTHER = "ZGZhZGViYjIxYTk4";
const VROCK = "NmE3MWMzYjEwZWE1";
const SHADOW_DEMON = "ZjFkY2I2MzFlMDkw";
/** I rivali in Fascia 2, senza Irvan. */
const RIVALS_TIER2 = { ayo: "ZGEwYTRlZWU4MjAz", dermot: "NThjNzFlOWI0YWRi", galsariad: "MWI3ZTZkYmEwZTY4", maggie: "MGQ1ZDFmZjY1ZGY2" };

/** PNG di Bazzoxan senza scheda propria: [nome, attore del libro da copiare]. */
const CHAPTER3_NPCS = [
  ["Question", "OWE2OWE0ZWUxMTll"],
  ["Bautha Dyrr", "ODVmNTllYzNlMjhm"],
  ["Kalym Telaarin", "ODVmNTllYzNlMjhm"],
  ["Naevyn Tasithar", "ZDA3YzJlN2U4ZWU4"],
  ["Reynard Allerton", "ZDA3YzJlN2U4ZWU4"],
  ["Sebastian Allerton", "MmQ5YTY4NWZhNjJj"],
  ["Delez Demona", "OWY3MGI3NDYxMjQz"],
  ["Prima Demona", "OWY3MGI3NDYxMjQz"]
];

/** Token del capitolo 3, per chiave della mappa (formato di placeTokens). Gli studiosi nascono nascosti: dove sono lo dice la macro. */
function chapter3Tokens() {
  const small = isSmallParty();
  const neutral = { disposition: 0 };
  const seen = { disposition: 0, hidden: false };
  const npc = name => game.actors.find(a => a.getFlag(MODULE_ID, "chapter3") === name)?.id;
  const { ayo, dermot, galsariad, maggie } = RIVALS_TIER2;
  return {
    "cap3-rise": [
      ...tokenCopies(AURORA_VETERAN, [[1634, 6278], [1978, 6278], [2494, 7310], [2838, 7482]], seen),
      ...tokenCopies(AURORA_KNIGHT, [[1720, 5590], [1806, 5762], [1720, 5934]], { ...neutral, ...tokenHp(8) }),  // Feriti, in R1
      ["OWJmNWY2NjY2OGJh", 1720, 6364, 2],                                                 // Gloomstalker
      ...tokenCopies(MOUTHER, [[1548, 4902], [1978, 4902], [1548, 5332]].slice(0, small ? 2 : 3)),  // R2
      ...tokenCopies("ZjgxNjNhYjQ5Y2Mz", [[344, 2666], [344, 2924]]),                      // R6, teschi infuocati
      ["OWJjYWUwMGZiNTM2", 2494, 2580, 2],                                                 // R8, drider
      ...(small ? [] : tokenCopies("ZjUwYmExZTUwYzIx", [[2752, 2322], [2752, 2838]])),     // R8, ragni giganti
      ...tokenCopies("ZjEzYjZjZjBjM2E5", [[1634, 1720], [1892, 1720], [1634, 2408], [1892, 2408]], neutral),  // R9, vogliono ballare
      ["YjNhM2RjYjFkYzM4", 4558, 4386, 1, small ? tokenHp(46) : {}],                       // R14, capi guerra orchi
      ["YjNhM2RjYjFkYzM4", 4644, 4386, 1],
      [VROCK, 5934, 5848, 2],                                                              // R15
      [ALOYSIA, 5418, 7310, 1],                                                            // R16, sul bordo del cratere
      [ayo, 5418, 7224, 1, neutral],
      [dermot, 5418, 7396, 1, neutral],
      [galsariad, 5418, 7482, 1, neutral],
      [maggie, 5332, 7052, 2, neutral]
    ],
    // L'arrivo: le bocche a est sono per Verin, quelle a ovest per il gruppo.
    "cap3-porta": [
      ...tokenCopies(MOUTHER, [[1080, 1440], [1080, 960], [1440, 960], [1560, 1200], [1800, 1320]]),
      [VERIN, 1440, 1440, 1, seen],
      ...tokenCopies("MTcxODcxNDY1YmIx", [[1320, 1560], [1680, 1440]], seen),              // Guardie
      [ALOYSIA, 1080, 1800, 1, neutral],
      [PROLIX, 840, 1440, 1, neutral]
    ],
    "cap3-crematorio": [
      [npc("Reynard Allerton"), 910, 980, 1, seen],
      [npc("Sebastian Allerton"), 1190, 980, 1, seen],
      [VROCK, 980, 770, 2, { ...neutral, ...tokenHp(0), name: "Vrock morto" }],
      [PROLIX, 1050, 1120, 1, neutral],
      [npc("Question"), 840, 1120, 1, neutral]
    ],
    "cap3-infermeria": [
      [npc("Bautha Dyrr"), 350, 420, 1, seen],
      [npc("Naevyn Tasithar"), 210, 560, 1, seen],
      [ALOYSIA, 350, 630, 1, neutral],
      [PROLIX, 350, 770, 1, neutral]
    ],
    "cap3-barracks": [
      [VERIN, 1190, 1050, 1, seen],
      ...tokenCopies(AURORA_VETERAN, [[1190, 630], [1260, 770], [420, 560], [350, 770]], seen),
      [ALOYSIA, 1050, 1190, 1, neutral],
      [PROLIX, 980, 1050, 1, neutral]
    ],
    "cap3-tempio": [
      ["YmUyNWViM2ViZmUz", 1080, 1080, 1, seen],                                           // Foghome
      [npc("Question"), 600, 1560, 1, neutral],
      [ALOYSIA, 1680, 1800, 1, neutral]
    ],
    "cap3-wall": [
      [npc("Kalym Telaarin"), 420, 350, 1, seen],
      [npc("Question"), 560, 420, 1, neutral]
    ],
    "cap3-ready-room": [
      [npc("Delez Demona"), 1680, 360, 1, seen],
      [npc("Prima Demona"), 960, 480, 1, seen],
      [npc("Question"), 1560, 720, 1, seen],
      [ALOYSIA, 1200, 1080, 1, neutral],
      [PROLIX, 1440, 2400, 1, neutral],                                                    // Nel suo box, al pianterreno
      [ayo, 1440, 1200, 1, neutral],
      [dermot, 1680, 1200, 1, neutral],
      [galsariad, 1920, 1200, 1, neutral],
      [maggie, 2160, 960, 2, neutral]
    ],
    "cap3-macchina": [
      [AURORA_VETERAN, 1680, 910, 1, seen],
      [PROLIX, 700, 770, 1, neutral],
      [ALOYSIA, 1540, 840, 1, neutral]
    ],
    // Al posto dei Sorrowsworn, che nel mondo non ci sono.
    "cap2-ruins-of-sorrow": [
      [SHADOW_DEMON, 4440, 960, 1],
      ...tokenCopies("MTAxMmE3MTZlNzcx", [[3600, 1560], [4800, 1560], [4080, 1920], [3360, 1800], [5040, 1320], [2880, 1440]].slice(0, small ? 4 : 6))
    ]
  };
}

/** Nel catalogo delle mappe mancano il muro dietro il vaso di R3 e la porta tra R8 e R9: [nome, tipo di porta, punti]. */
const RISE_DOORS = [
  ["R3-R9", 2, [1706, 3870, 1909, 3870]],
  ["R8-R9", 1, [2172, 1968, 2174, 2165]]
];

/** Le parti staccate della mappa: [nome, rettangoli]. I passaggi tra loro sono in RISE_PASSAGES: [da, a, spento?]. */
const RISE_AREAS = {
  R1: ["R1 · Baratro sotto il ponte", [[1462, 5504, 258, 430], [1892, 5504, 258, 430]]],
  R7: ["R7 · Scale verso il basso", [[430, 1118, 172, 172]]],
  R10: ["R10 · Buco circolare", [[1720, 258, 172, 172]]],
  R11: ["R11 · Scale verso l'alto", [[3354, 1118, 172, 172]]],
  "R12-sotto": ["R12 · Sotto il buco", [[4558, 1032, 172, 86]]],
  "R12-statua": ["R12 · Porta nella statua", [[4558, 860, 172, 86]]],
  R15: ["R15 · Sotto il ponte", [[4644, 5762, 172, 172]]],
  R16: ["R16 · Passaggio", [[5762, 6708, 172, 172]]]
};
const RISE_PASSAGES = [
  ["R7", "R11"], ["R11", "R7"],
  ["R10", "R12-sotto"],
  ["R1", "R15"], ["R15", "R1"],
  ["R12-statua", "R16", true],  // Spento: lo accende il GM quando cadono le tre pustole
  ["R16", "R12-statua"]
];

/** Prepara la battle map del Rise: muri mancanti, passaggi e pin della scheda. */
async function prepareRiseMap(scene, sheet) {
  const level = scene._source.initialLevel ?? undefined;
  const levels = level ? [level] : [];
  const doors = RISE_DOORS.filter(([name]) => !scene.walls.some(w => w.getFlag(MODULE_ID, "chapter3") === name));
  if ( doors.length ) await scene.createEmbeddedDocuments("Wall", doors.map(([name, door, c]) => ({ c, door, levels, flags: { [MODULE_ID]: { chapter3: name } } })));

  const regions = {};
  for ( const [key, [name, areas]] of Object.entries(RISE_AREAS) ) regions[key] = await ensureRegion(scene, `chapter3-${key}`, name, areas, levels);
  for ( const [from, to, disabled] of RISE_PASSAGES ) await ensureBehavior(regions[from], "teleportToken", "Passaggio", teleportTo(regions[to]), disabled);

  if ( sheet && !scene.notes.some(n => n.pageId === sheet.id) ) await scene.createEmbeddedDocuments("Note", [{
    entryId: sheet.parent.id, pageId: sheet.id, x: 301, y: 129, text: sheet.name, iconSize: 40, levels,
    texture: { src: MAP_PIN_ICONS.remix }, flags: { [MODULE_ID]: { [MAP_FLAG]: true } }
  }]);
}

const WONDROUS = { type: { value: "wondrous" }, properties: ["mgc"] };

const CHAPTER3_ITEMS = [
  { name: "Gioiello delle Tre Preghiere (risvegliato)", entry: "NjdkNzc2MDU1MmUx", type: "equipment",
    img: "icons/equipment/neck/necklace-astrology-sun-gold.webp",
    // Non identificato finché non lo dai: la descrizione del libro nomina anche Corellon.
    system: { ...WONDROUS, rarities: ["legendary"], attunement: "required", identified: false,
      uses: { max: "5", recovery: [{ period: "dawn", type: "recoverAll" }] },
      unidentified: { name: "Gioiello delle Tre Preghiere", description: "<p>Dal centro del disco si sono aperte tre guglie sottili, come boccioli. Su ognuna brilla una pietra azzurra.</p>" } } },
  { name: "Occhi dell'aquila", entry: "NjAyOTgzMjhkZDcz", type: "equipment", img: "icons/tools/scribal/spectacles-glasses.webp",
    system: { ...WONDROUS, rarities: ["uncommon"], attunement: "required" } },
  { name: "Scatola rompicapo", type: "loot", img: "icons/commodities/stone/boulder-black.webp",
    system: { description: { value: "<p>Un cubo di onice con il lato di 7,5 cm, freddo e senza giunture visibili. Qualcosa dentro si muove.</p>" } } },
  { name: "Pergamena di scagliare maledizione", type: "consumable", img: "icons/sundries/scrolls/scroll-bound-black-tan.webp",
    system: { type: { value: "scroll" }, rarities: ["uncommon"], properties: ["mgc"], uses: { max: "1", autoDestroy: true },
      description: { value: "<p>Una pergamena piegata in quattro. Contiene l'incantesimo <em>scagliare maledizione</em>.</p>" } } },
  { name: "Foglietto di Prolix", type: "loot", img: "icons/sundries/documents/blueprint-recipe-magic.webp",
    system: { description: { value: "<p>Venti parole di Abissale, in una grafia minuta, con la traduzione accanto: <em>mano, speranza, morte, vuoto, accettare, rinunciare, gettare, oblio, tenere caro, lode, regina, ragno, distruttore, lancia, fine, strisciare, re, prima, poi, ultimo</em>.</p><p>In fondo: «Le ho copiate dagli arcanisti. Non dite che ve le ho date io. P.»</p>" } } },
  { name: "Spada della vendetta", entry: "Yjk0OTVhZDU1NTJl", type: "weapon", img: "icons/weapons/swords/greatsword-evil-green.webp",
    // Non identificata: la descrizione del libro rivela la maledizione.
    system: { ...WEAPON_PLUS_1, type: { value: "martialM", baseItem: "longsword" }, properties: ["ver", "mgc"], attunement: "required", identified: false,
      damage: { base: { number: 1, denomination: 8, types: ["slashing"] }, versatile: { number: 1, denomination: 10, types: ["slashing"] } },
      unidentified: { name: "Spada lunga con l'elsa di onice", description: "<p>Una lama dell'Aurora Watch, ancora affilata. L'elsa è di onice nera.</p>" } } },
  { name: "Mantello della protezione", entry: "ZjlkMTRmNjdmMWQ4", type: "equipment", img: "icons/equipment/back/cape-layered-blue.webp",
    system: { ...WONDROUS, rarities: ["uncommon"], attunement: "required" } },
  { name: "Globo fluttuante incrinato", type: "loot", img: "icons/commodities/gems/pearl-natural.webp",
    system: { description: { value: "<p>Una piccola sfera di vetro con una crepa profonda. Non fluttua più: può solo lanciare <em>luce</em>.</p>" } } },
  { name: "Tavoletta del teletrasporto (Ank'Harel)", entry: "ZWRhMGY2MDI5ZDUz", type: "consumable", img: "icons/commodities/stone/clay-orange.webp",
    system: { type: { value: "trinket" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } }
];

const CHAPTER3_SOUNDS = [
  ["Bazzoxan", "environment/voices/loops/town-voices-muffled.ogg", 0.4],
  ["Attacco delle bocche", "environment/voices/loops/crowd-panic-1.ogg", 0.4],
  ["Ready Room", "environment/voices/loops/crowd-hall-murmur.ogg", 0.4],
  ["Betrayers' Rise", "environment/underground/loops/deep-movements.ogg", 0.4],
  ["Baratro (R1, R15)", "environment/voices/loops/distant-warped-voices.ogg", 0.4],
  ["Presbiterio dei ragni (R8)", "environment/insects-and-minor-animals/loops/spider-scuttling-subtle.ogg", 0.4],
  ["Cisti di Avandra (R16)", "environment/crystal/loops/deep-crystalline-shimmer.ogg", 0.4],
  ["Scontro", "Music/abyssal-combat/deep-drum.ogg", 0.5]
];

/** All'avvio prepara il capitolo 3 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map del Rise). */
async function prepareChapter3() {
  const scenes = new Map(game.scenes.filter(s => /^cap3-|^cap2-ruins/.test(s.getFlag(MODULE_ID, MAP_FLAG)))
    .map(s => [s.getFlag(MODULE_ID, MAP_FLAG), s]));
  const rise = scenes.get("cap3-rise");
  if ( !rise || rise.getFlag(MODULE_ID, "chapter3") || rise.getFlag(MODULE_ID, "locked") ) return;
  const audio = await createChapterContent(3, { npcs: CHAPTER3_NPCS, items: CHAPTER3_ITEMS, sounds: CHAPTER3_SOUNDS });
  const tokens = chapter3Tokens();
  const sheet = modulePage("51-scheda-dm-capitolo-3.html");
  // In città gli indizi verso Bazzoxan non servono più: quel pin apre la scheda.
  const old = modulePage("15-indizi-verso-bazzoxan.html");
  for ( const [key, scene] of scenes ) {
    if ( scene.getFlag(MODULE_ID, "locked") ) continue;
    const pins = (sheet && old) ? scene.notes.filter(n => n.pageId === old.id).map(n => ({ _id: n.id, entryId: sheet.parent.id, pageId: sheet.id })) : [];
    if ( pins.length ) await scene.updateEmbeddedDocuments("Note", pins);
    if ( tokens[key] ) await placeTokens(scene, tokens[key]);
  }
  await prepareRiseMap(rise, sheet);
  // Con tre personaggi una bocca e i ragni in meno, e un orco già ferito.
  await fixClassic([CLASSIC_RISE], [AURORA_VETERAN, AURORA_KNIGHT, ...Object.values(RIVALS_TIER2)], {
    remove: ["ZjNmYmJlZTc0NzA2", "YjFlODE2M2M4N2Vi", "ZjA3NTY2MjllNGVi"], hp: { OTNjY2ZjYzgxNDYw: 46 }
  });
  const ruins = scenes.get("cap2-ruins-of-sorrow");
  if ( rise.folder && ruins?.folder?.name.startsWith("Capitolo 2") ) await ruins.update({ folder: rise.folder.id });
  await rise.setFlag(MODULE_ID, "chapter3", true);
  await whisperGM(`<h3>Capitolo 3 pronto</h3><p>Bazzoxan e la battle map del Betrayers' Rise hanno token, passaggi e pin. PNG e oggetti sono nelle cartelle «Cap3_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 4: Ank'Harel e le contese          */
/* -------------------------------------------- */

const CLASSIC_SIGIL = "Y2I5YjQ3ZDZkNGNh";
const CLASSIC_SUNCUT = "ZTViOTQyMDY0YjA3";
const CLASSIC_RIVER = "YTEyYzAxNzUyNWZi";
const RUIDIUM_ELEPHANT = "OGJhMzkyYzkzMjMw";
const INVISIBLE_STALKER = "ZWVlODYwM2VmZjBi";
const ASSASSIN = "NjFmNWZiZDE3NGI0";
const KNIGHT = "NWNjNTdjY2M1NzU3";
const EXCAVATOR = "NmViY2QwZDE3Zjg5";
const CITY_GUARD = "NzcwMjA4NDE1M2Yz";
const COMMONER = "YzNmMzdhZmM3NzZj";
const SHIRA = "OWI4ZmUyYmVlZDAx";
const OPHIDAS = "YWNlNmRjNzFmNGMz";
const ARADRINE = "ZTRlZmEwZDBmMWI1";

/** PNG di Ank'Harel senza scheda propria: [nome, attore del libro da copiare]. Question viene dal capitolo 3. */
const CHAPTER4_NPCS = [
  ["Iwo Zalarre", "OWE2OWE0ZWUxMTll"],
  ["Contabile Khime", "ZjYwOTJlNGIzZGIy"],
  ["Carliale Kroogan", EXCAVATOR],
  ["Adima Shemsilver", "ZWYyNzBmNDFhNTQ0"],
  ["Anbara Flintbreaker", "ODQ4ZTk4ZTdlMDBj"],
  ["Idris Lornen", "ODQ4ZTk4ZTdlMDBj"],
  ["Vigilante Byron", "NTRiOGIwODIyMzlj"],
  ["Superstite del Consortium", "OGJiNWRlYzdkZGIw"]
];

/** Token del capitolo 4, per chiave della mappa (formato di placeTokens; level è il nome del piano). Si vede solo chi è di casa. */
function chapter4Tokens() {
  const small = isSmallParty();
  const neutral = { disposition: 0 };
  const seen = { disposition: 0, hidden: false };
  const npc = name => game.actors.find(a => [3, 4].some(n => a.getFlag(MODULE_ID, `chapter${n}`) === name))?.id;
  const { ayo, dermot, galsariad, maggie } = RIVALS_TIER2;
  // I punti ferita ridotti valgono solo per il token: la scheda del maestro del Consortium resta intera.
  const tired = value => ({ ...tokenHp(value), actorLink: false });
  return {
    "cap4-suncut": [
      ["Toqzw52kBH08GG0Q", 1440, 2880, 1, seen],                                   // Rerosha
      ["ucl8XYNYIESYWpfv", 2640, 2520, 1, seen],                                   // Amkezne
      [INVISIBLE_STALKER, 3120, 3480, 1, { name: "Cacciatore di Amkezne" }],
      ["cUOKqfWJJBGBMlGi", 3240, 3840, 1, { ...seen, ...(small && tired(45)) }],   // Satzrak
      ["ikR7CBiXUMERJlEe", 3960, 3960, 1, { ...neutral, ...tired(64) }],           // Khelkur, svuotato dall'esperimento
      ["8krTHH2G5l0SY3jQ", 3000, 4200, 1, neutral],                                // Vrill
      [ARADRINE, 3120, 4200, 1, neutral],
      [ALOYSIA, 3240, 4200, 1, neutral],
      [npc("Superstite del Consortium"), 3720, 4800, 1, neutral],
      [RUIDIUM_ELEPHANT, 1320, 2040, 3, { name: "Elefante (statuetta)" }],         // Davanti al Bone Garden
      [RUIDIUM_ELEPHANT, 2520, 2040, 3, { name: "Elefante (statuetta), missione 3" }],
      [RUIDIUM_ELEPHANT, 3480, 2040, 3, { ...tokenHp(small ? 46 : 69), name: "Elefante di polvere" }],
      ...tokenCopies(CITY_GUARD, [[480, 1920], [480, 2160], [720, 2040]], seen),
      ...tokenCopies(COMMONER, [[1800, 2040], [2160, 2040], [3120, 2160], [4200, 2400], [4320, 3000], [2040, 3240]], seen)
    ],
    "cap4-sigil": [
      ["FT9ngypdylGEMVK6", 210, 1470, 1, seen],                                    // Jor Raashid, S1
      ["IfXVE9U9xnTMSPDc", 2520, 1120, 1, seen],                                   // Kareema, S4
      ...tokenCopies("M2QyNDk4NGVkZTk1", [2100, 2240, 2380].flatMap(x => [[x, 700, 2], [x, 1190, 2]])),
      [ASSASSIN, 3080, 1190, 1, small ? tokenHp(60) : {}],                         // Uno solo attacca: l'altro scappa con la notizia
      ["Mjc1ODU2YjE2YTlm", 1890, 1050, 1],                                         // Cryon, all'uscita
      ...tokenCopies(EXCAVATOR, [[1820, 980], [1820, 1120]].slice(0, small ? 1 : 2)),
      ...tokenCopies(KNIGHT, [[3080, 1680], [3080, 1750], [3080, 1820], [3080, 1890], [3080, 1960]], { ...neutral, name: "Hand of Ord" }),
      [OPHIDAS, 2310, 1540, 1, neutral],                                           // S5
      [SHIRA, 3850, 1540, 1, neutral],                                             // S7
      [PROLIX, 1260, 770, 1, neutral],                                             // S2, all'arrivo
      [npc("Question"), 1330, 770, 1, neutral],
      ["txYPCceRqlTh0dHu", 350, 1400, 1, neutral],                                 // Lymmle
      [npc("Anbara Flintbreaker"), 70, 1400, 1, neutral],
      [npc("Idris Lornen"), 140, 1330, 1, neutral],
      [npc("Contabile Khime"), 3640, 2170, 1, neutral]                             // La biblioteca fa da Omnival Library
    ],
    "cap4-lucks-run": [
      ["jrIxEv0nXqoSwJxU", 1440, 2160, 1, seen],                                   // Nedosi
      [npc("Adima Shemsilver"), 840, 480, 1, seen],
      ...tokenCopies(CITY_GUARD, [[1320, 3360], [3120, 1560], [3960, 3720], [2160, 2040]], seen),
      ...tokenCopies(COMMONER, [[1320, 1560], [2160, 1320], [1440, 2880], [3360, 2040], [3600, 3480], [2760, 3840]], seen),
      ["NDkwYWY1ZTQ0NmI5", 1560, 1680, 1, neutral],                                // Koris, al tavolo delle carte
      ["inEvIosqUi7EKiU8", 2880, 3840, 1, neutral],                                // Ena, ai dadi
      ["asCEkR86mouXWdjl", 1560, 2400, 1, neutral],                                // Duskwood, vicino a Nedosi
      ...tokenCopies(CITY_GUARD, [[2400, 2280], [3360, 2280], [2400, 3120], [3360, 3120]], { ...seen, level: "Secondo piano" })
    ],
    "cap4-kruuk": [
      ["yUu0A42mYlof4Z4e", 1540, 560, 1, seen],                                    // Kruuk, Q1a
      ["OWUwM2IwNzgyNDJm", 1610, 980, 1, neutral]                                  // Ashann, un'ora dopo il tramonto
    ],
    "cap4-life-dome": [
      [npc("Carliale Kroogan"), 2640, 5040, 1, seen],
      [INVISIBLE_STALKER, 1800, 5280, 1],                                          // Nel canale, dopo l'ondata
      [INVISIBLE_STALKER, 2160, 5160, 1, small ? tokenHp(52) : {}]                 // Entra dopo: vedi la scheda
    ],
    "cap4-mentor": [
      [npc("Iwo Zalarre"), 2400, 960, 1, { ...seen, level: "Primo piano" }],       // Sulla balconata
      ["MjVlMjQ3ODhmNGY1", 2400, 2160, 1, { ...seen, level: "Primo piano" }],      // Jamil, nello studio
      [npc("Question"), 1680, 1920, 1, neutral],
      [OPHIDAS, 480, 1320, 1, neutral]                                             // Legge in sala, sotto la balconata
    ],
    "cap4-teres": [
      ["MjgzMDFlMWVhY2Zh", 2880, 240, 1, seen],                                    // Alakritos, per il tè
      [PROLIX, 2760, 480, 1, neutral]
    ],
    "cap4-aradrine": [[ARADRINE, 1560, 1080, 1, neutral]],
    // [P] La locanda dei rivali.
    "cap4-step-aside": [
      [ayo, 1080, 840, 1, neutral],
      [dermot, 1080, 1080, 1, neutral],
      [galsariad, 1320, 1680, 1, neutral],
      [maggie, 960, 1320, 2, neutral]
    ]
  };
}

/** Pin in più sulle strade: [mappa, diario del libro, testo, x, y]. */
const CHAPTER4_PINS = [
  ["cap4-suncut", "NzRmZjVlZTQxOGY3", "Missione 1 dell'Allegiance: Consegnare la statuetta", 1500, 2340],
  ["cap4-suncut", "NWVkMGQxZTJhZWMz", "Missione 3 del Cobalt Soul: Elefanti scatenati", 3300, 2340],
  ["cap4-sigil", "MGNhNzMxOTYwZTk0", "Missione 1 del Cobalt Soul: Il cultista di Zehir", 2590, 1820],
  ["cap4-sigil", "YWYyNDRjMDMzNzdh", "Missione 3 dell'Allegiance: Gli emissari di Prolix", 385, 1540]
];

/** La scheda su un pin Remix doppio, o su uno nuovo in fila con gli altri; poi i pin delle missioni. */
async function prepareCityPins(key, scene, sheet, theory) {
  const level = scene._source.initialLevel ?? undefined;
  const size = scene.grid.size;
  const pin = (page, text, x, y, icon) => ({ entryId: page.parent.id, pageId: page.id, x, y, text, iconSize: 40, levels: level ? [level] : [],
    texture: { src: MAP_PIN_ICONS[icon] }, flags: { [MODULE_ID]: { [MAP_FLAG]: true } } });
  const updates = [], extra = [];
  if ( sheet && !scene.notes.some(n => n.pageId === sheet.id) ) {
    const [, double] = theory ? scene.notes.filter(n => n.pageId === theory.id) : [];
    const row = scene.notes.filter(n => n.y === size * 1.5).length;
    if ( double ) updates.push({ _id: double.id, entryId: sheet.parent.id, pageId: sheet.id, text: sheet.name });
    else extra.push(pin(sheet, sheet.name, size * (1.5 + row), size * 1.5, "remix"));
  }
  for ( const [, entryId, text, x, y] of CHAPTER4_PINS.filter(([map]) => map === key) ) {
    const page = game.journal.get(entryId)?.pages.find(p => p.type === "text");
    if ( page && !scene.notes.some(n => n.entryId === entryId) ) extra.push(pin(page, text, x, y, "book"));
  }
  // Nel catalogo il pin di «Un fantasma tra noi» è sul Crystal Chateau: il santuario è S7.
  const ghost = (key === "cap4-sigil") && scene.notes.find(n => (n.entryId === "OTBkN2RlYWE3ZThl") && (n.x === 595) && (n.y === 1925));
  if ( ghost ) updates.push({ _id: ghost.id, x: 3815, y: 1295 });
  if ( updates.length ) await scene.updateEmbeddedDocuments("Note", updates);
  if ( extra.length ) await scene.createEmbeddedDocuments("Note", extra);
}

/** Scale tra i piani: [mappa, chiave, nome, piani, rettangoli]. */
const CHAPTER4_STAIRS = [
  ["cap4-lucks-run", "terra", "Scalinate mobili", ["Piano terra", "Primo piano"], [[360, 1680, 520, 1080]]],
  ["cap4-lucks-run", "caveau", "Scala verso il caveau", ["Primo piano", "Secondo piano"], [[3960, 2400, 240, 600]]],
  ["cap4-mentor", "biblioteca", "Scale della biblioteca", ["Piano terra", "Primo piano"], [[1680, 480, 480, 360], [2640, 480, 480, 360]]]
];

/** Una scala tra due piani della stessa scena (changeLevel, v14): i piani si indicano per nome. */
async function linkFloors(scene, link, name, floors, areas, disabled = false) {
  const levels = floors.map(f => scene.levels.find(l => l.name === f)?.id).filter(id => id);
  if ( levels.length === floors.length ) await ensureBehavior(await ensureRegion(scene, link, name, areas, levels), "changeLevel", "Scala", {}, disabled);
}

/** Collega i piani e la scala della Relic Hall col caveau. */
async function linkCityStairs(scenes) {
  const open = key => { const s = scenes.get(key); return s && !s.getFlag(MODULE_ID, "locked") ? s : null; };
  for ( const [key, link, name, floors, areas] of CHAPTER4_STAIRS ) {
    const scene = open(key);
    if ( scene ) await linkFloors(scene, `chapter4-${link}`, name, floors, areas);
  }
  const hall = open("cap4-sigil"), vault = open("cap4-relic-hall");
  if ( !hall || !vault ) return;
  const down = await ensureRegion(hall, "chapter4-hall", "S4 · Scala del seminterrato", [[2870, 1120, 140, 140]], [hall._source.initialLevel]);
  const up = await ensureRegion(vault, "chapter4-vault", "Scala verso la Relic Hall", [[1560, 840, 120, 240]], [vault._source.initialLevel]);
  await ensureBehavior(down, "teleportToken", "Passaggio", teleportTo(up));
  await ensureBehavior(up, "teleportToken", "Passaggio", teleportTo(down));
}

/**
 * Nelle mappe del libro: neutrale chi non è un nemico; con tre personaggi toglie e indebolisce i token indicati.
 * Le scene bloccate, o con dentro i personaggi, non si toccano; i token già rivelati nemmeno, salvo visible.
 */
async function fixClassic(ids, friends, { remove = [], hp = {}, visible = false }) {
  for ( const id of ids ) {
    const scene = game.scenes.get(id);
    if ( !scene || scene.getFlag(MODULE_ID, "locked") || scene.tokens.some(t => t.actor?.hasPlayerOwner) ) continue;
    const updates = scene.tokens.filter(t => friends.includes(t.actorId) && (t.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE))
      .map(t => ({ _id: t.id, disposition: 0 }));
    if ( updates.length ) await scene.updateEmbeddedDocuments("Token", updates);
    if ( !isSmallParty() ) continue;
    const untouched = scene.tokens.filter(t => visible || t.hidden);
    const extras = untouched.filter(t => remove.includes(t.id)).map(t => t.id);
    if ( extras.length ) await scene.deleteEmbeddedDocuments("Token", extras);
    for ( const t of untouched.filter(t => t.actor?.system.attributes.hp.value > hp[t.id]) ) {
      await t.actor.update({ "system.attributes.hp.value": hp[t.id] });
    }
  }
}

/** Una prova o una lettera da consegnare ai giocatori: [nome, icona, testo]. */
const paper = ([name, img, text]) => ({ name, type: "loot", img: `icons/sundries/${img}.webp`, system: { description: { value: text } } });
const RUIDIUM_GIFTS = "<p>Finché lo porti con te respiri sott'acqua e hai una velocità di nuotare pari alla tua velocità.</p>";
const RUIDIUM_WEAPON = `${RUIDIUM_GIFTS}<p>Chi colpisci subisce altri 2d6 danni psichici. Con un 1 naturale al tiro per colpire fai un tiro salvezza su Carisma con CD 20: se lo fallisci subisci 1 livello di indebolimento e il ruidium ti corrompe.</p>`;
/** L'attacco di un'arma che aggiunge danni di un altro tipo. */
const extraDamage = (number, denomination, type) => ({ netherdeepAttack: { _id: "netherdeepAttack", type: "attack", damage: { includeBase: true, parts: [{ number, denomination, types: [type] }] } } });

const CHAPTER4_ITEMS = [
  // Il testo del libro descrive la statuetta sana, che obbedisce: questa no.
  { name: "Statuetta dell'elefante (ruidium)", type: "equipment", img: "icons/commodities/treasure/figurine-boar.webp",
    system: { ...WONDROUS, rarities: ["rare"], identified: false,
      description: { value: "<p>Attivata, diventa un elefante di ruidium che non obbedisce a nessuno. A 0 punti ferita torna statuetta e dorme per sette giorni.</p>" },
      unidentified: { name: "Elefante di marmo", description: "<p>Una statuina grande quanto un pugno. Il marmo è percorso da venature rosse, tiepide al tatto.</p>" } } },
  // Le pagine del libro dicono che cosa succede al ruidium nel finale: qui il testo è nostro.
  { name: "Spada corta di ruidium", type: "weapon", img: "icons/weapons/swords/sword-broad-red.webp",
    system: { type: { value: "martialM", baseItem: "shortsword" }, rarities: ["veryRare"], proficient: null, properties: ["fin", "lgt", "mgc"],
      attunement: "required", identified: false, damage: { base: { number: 1, denomination: 6, types: ["piercing"] } },
      activities: extraDamage(2, 6, "psychic"),
      description: { value: RUIDIUM_WEAPON },
      unidentified: { name: "Spada corta venata di rosso", description: "<p>Una lama color ruggine, attraversata da vene rosse. Vicino all'elsa l'aria ronza.</p>" } } },
  { name: "Anello della furia rossa", type: "equipment", img: "icons/equipment/finger/ring-cabochon-silver-red.webp",
    system: { type: { value: "ring" }, rarities: ["veryRare"], properties: ["mgc"], attunement: "required", identified: false,
      description: { value: `${RUIDIUM_GIFTS}<p>La sua ira e il suo prezzo sono nella pagina @UUID[JournalEntry.OTIyMTU1NzRlNTU4]{Anello della furia rossa}, che consulta il DM.</p>` },
      unidentified: { name: "Anello d'argento con una striscia rossa", description: "<p>Un anello semplice. La striscia di metallo rosso sembra pulsare.</p>" } } },
  { name: "Distintivo dell'Allegiance", type: "loot", img: "icons/commodities/treasure/token-engraved-blue.webp",
    system: { description: { value: "<p>Una placca smaltata con un occhio aperto. Chi sorveglia le Fauci di Cael Morrow la vuole vedere prima di farti passare.</p>" } } },
  ...[
    ["Lettera d'incarico di Lymmle", "documents/document-sealed-signatures-red", "<p>Chiede di ritirare al Bone Garden un elefante di marmo rubato all'Allegiance e di portarlo al custode Raashid. «La proprietaria è avvisata, non ci saranno storie.»</p><p>Firmato: <em>professoressa Lymmle Wist</em>.</p>"],
    ["Registro di Rerosha", "books/book-simple-brown", "<p>Acquisti e vendite del Bone Garden, in una grafia piena di disegnini. Una riga è sottolineata due volte: «Elefante di marmo, venature rosse. Da Old Man Kruuk, River District.»</p>"],
    ["Libro mastro di Kruuk", "books/book-embossed-bound-brown", "<p>«Dalla professoressa, tramite il Pesce: un elefante di marmo (venduto, Rerosha), una spada corta rossa (da vendere), un anello rosso (restituito).»</p>"],
    ["Ricevuta di Mystic Pursuits", "documents/document-torn-diagram-tan", "<p>Componenti per un rituale di evocazione dell'aria, due dosi. Pagati in anticipo. Cliente: <em>L. Wist, Crystal Chateau</em>.</p>"],
    ["Inventari delle spedizioni Wist", "documents/document-official-capital", "<p>Copie degli elenchi dei reperti di Cael Morrow. Alcune righe sono cancellate, altre lasciate a metà. Tutte le pagine rovinate vengono da spedizioni guidate da Lymmle Wist.</p>"],
    ["Lettera di Dendarron", "documents/document-torn-diagram-tan", "<p>Il maestro Dendarron avvisa Khelkur: la spedizione verso lo squarcio di Cael Morrow è stata massacrata da un aboleth che si fa chiamare Alyxian, e si è salvato uno solo. La chiave dello squarcio è perduta; una spia la sta cercando. Laggiù c'è l'unica fonte nota di ruidium. «Sgombera il First Eclipse prima che arrivino le Hands of Ord.»</p>"],
    ["Lettera mai spedita di Ophidas", "scrolls/scroll-plain-tan", "<p>Alla Cerberus Assembly. Laurin Ophidas ammette di aver rubato un bastone a un suo superiore e offre di restituirlo, purché smettano di dargli la caccia. «I due sui tetti li ho visti. Non sono venuti per me?»</p>"],
    ["Offerta dei Sentinels a Koris", "documents/document-sealed-signatures-red", "<p>Un compenso generoso per un elefante di marmo, «ovunque si trovi». Nessuna firma, solo un occhio chiuso disegnato a penna.</p>"]
  ].map(paper),
  { name: "Pigmenti meravigliosi di Nolzur", entry: "MDZmOTQ1MjU0NDA0", type: "equipment", img: "icons/tools/hand/brush-paint-brown-white.webp",
    system: { ...WONDROUS, rarities: ["veryRare"] } },
  { name: "Bacchetta delle meraviglie", entry: "ODBhZWIxNDQ3MmU3", type: "equipment", img: "icons/weapons/wands/wand-gem-purple.webp",
    system: { type: { value: "wand" }, rarities: ["rare"], properties: ["mgc"], attunement: "required",
      uses: { max: "7", recovery: [{ period: "dawn", type: "formula", formula: "1d6 + 1" }] } } },
  { name: "Pietre dei messaggi", entry: "OGExOTBmNzU3Njcz", type: "equipment", img: "icons/commodities/stone/engraved-symbol-water-grey.webp",
    system: { ...WONDROUS, rarities: ["uncommon"], uses: { max: "1", recovery: [{ period: "dawn", type: "recoverAll" }] } } },
  { name: "Orecchino del messaggio", entry: "NDJmNDdjNWI1ZWE3", type: "equipment", img: "icons/equipment/finger/ring-cabochon-silver-gold-red.webp",
    system: { ...WONDROUS, rarities: ["common"], uses: { max: "5", recovery: [{ period: "dawn", type: "formula", formula: "1d4 + 1" }] } } },
  { name: "Cappello del camuffamento", entry: "YzA4NTA5MDFmMjQw", type: "equipment", img: "icons/equipment/head/hat-belted-purple.webp",
    system: { ...WONDROUS, rarities: ["uncommon"], attunement: "required" } },
  { name: "Pozione di forma gassosa", entry: "ZWYyMWM3OTI1N2Q2", type: "consumable", img: "icons/consumables/potions/potion-tube-corked-bubbling-green.webp",
    system: { type: { value: "potion" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Polvere della scomparsa", entry: "ZWRjZDZhMmE5OTEx", type: "consumable", img: "icons/containers/bags/coinpouch-leather-grey.webp",
    system: { type: { value: "trinket" }, rarities: ["uncommon"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Borsa conservante", entry: "NDM4ZWU2NTUwNjc0", type: "container", img: "icons/containers/bags/pack-leather-black-brown.webp",
    system: { rarities: ["uncommon"], properties: ["mgc", "weightlessContents"], capacity: { weight: { value: 250, units: "kg" } } } },
  { name: "Bastone della vipera", entry: "ZWUzNmRlN2NlMDg4", type: "weapon", img: "icons/weapons/staves/staff-animal-skull.webp",
    system: { type: { value: "simpleM", baseItem: "quarterstaff" }, rarities: ["uncommon"], proficient: null, properties: ["ver", "mgc"], attunement: "required",
      damage: { base: { number: 1, denomination: 6, types: ["bludgeoning"] }, versatile: { number: 1, denomination: 8, types: ["bludgeoning"] } } } }
];

const CHAPTER4_SOUNDS = [
  ["Strade di Ank'Harel", "environment/voices/loops/town-voices.ogg", 0.4],
  ["First Eclipse, Step Aside", "environment/voices/loops/crowd-hall-murmur.ogg", 0.4],
  ["Luck's Run", "environment/voices/loops/crowd-murmur.ogg", 0.4],
  ["Life Dome e canali", "environment/water/loops/large-water-fountain.ogg", 0.4],
  ["Biblioteche e Relic Hall", "environment/interiors/loops/footsteps-hall.ogg", 0.3],
  ["Notte al santuario", "environment/wind/loops/whisper-wind.ogg", 0.4],
  ["Tensione: pedinamenti e furti", "Music/ancient-ruins/cello-1-tension.ogg", 0.4],
  ["Elefanti al bazar", "environment/voices/loops/crowd-panic-1.ogg", 0.4],
  ["Scontro", "Music/raider-combat/big-drum-hits-1.ogg", 0.5]
];

/** All'avvio prepara il capitolo 4 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map del Suncut Bazaar). */
async function prepareChapter4() {
  const scenes = new Map(game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)?.startsWith?.("cap4-"))
    .map(s => [s.getFlag(MODULE_ID, MAP_FLAG), s]));
  const bazaar = scenes.get("cap4-suncut");
  if ( !bazaar || bazaar.getFlag(MODULE_ID, "chapter4") || bazaar.getFlag(MODULE_ID, "locked") ) return;
  const audio = await createChapterContent(4, { npcs: CHAPTER4_NPCS, items: CHAPTER4_ITEMS, sounds: CHAPTER4_SOUNDS });
  const sheet = modulePage("52-scheda-dm-capitolo-4.html");
  const theory = modulePage("34-contese-di-ankharel.html");
  for ( const [key, tokens] of Object.entries(chapter4Tokens()) ) {
    const scene = scenes.get(key);
    if ( !scene || scene.getFlag(MODULE_ID, "locked") ) continue;
    await prepareCityPins(key, scene, sheet, theory);
    await placeTokens(scene, tokens);
  }
  await linkCityStairs(scenes);
  await fixClassic([CLASSIC_SIGIL, CLASSIC_SUNCUT, CLASSIC_RIVER], [PROLIX, SHIRA, KNIGHT, CITY_GUARD, COMMONER, ALOYSIA, ARADRINE, "OGJiNWRlYzdkZGIw"], {
    remove: ["ZmJkOGYwOGIyNmU3"], hp: { NTdiNjIyNTNiMDcy: 60, MDU0ZGFlYjIzZDUz: 46, ZjA4ODM2OTdiMjhm: 52 }  // Scavatore; assassino, elefante di polvere, secondo cacciatore
  });
  await bazaar.setFlag(MODULE_ID, "chapter4", true);
  await whisperGM(`<h3>Capitolo 4 pronto</h3><p>Le battle map di Ank'Harel hanno token, scale e pin. PNG e oggetti sono nelle cartelle «Cap4_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 5: Cael Morrow                     */
/* -------------------------------------------- */

const CLASSIC_CAEL = "MGIxNDFkMjY1YWIw";
const SCHOLAR = "YjY4ZGM2ZDlhZGZj";
const GHOST = "ZGI1YjNmMmJjYzdj";
const SPECTRE = "MmJjODc1NzBkOGY3";
const INSIGHT = "ZDc5MWQ1OTU3YzA0";
const GALEOKAERDA = "ZDQzZTJmYzQ2OTI2";
const OLARA = "OTJkOTEyY2NiMWJj";
const XOT = "NTk1Nzc5YTU4Yjhk";
const SCRIBBLE = "YThkNWViYjEyZGE2";
const RIVALS_TIER3 = ["YTEwODQxNmU1YzM1", "OWVmNzQwZTlhOGZl", "OTcwMjVkYjI5YmUz", "ZjMzOGNkNDczNDEz"];

/** L'Avamposto della Soglia non ha una battle map: Edda resta nella cartella, senza token. */
const CHAPTER5_NPCS = [["Edda Quillwater", "ZTc4ODVhZWY4MDM1"]];

/** Token della città (formato di placeTokens). Si vede solo chi è di casa. */
function chapter5Tokens() {
  const small = isSmallParty();
  const neutral = { disposition: 0 };
  const seen = { disposition: 0, hidden: false };
  const tired = value => ({ ...tokenHp(value), actorLink: false });
  const { ayo, dermot, galsariad, maggie } = RIVALS_TIER2;
  return [
    ["ctPdhYPUEkRHLMJD", 3600, 720, 1, seen],                                       // M1, Gortag
    ["X3LLgtvskDAaMI7q", 2880, 1080, 1, seen],                                      // M2, Kal
    ["KarNqr3RoZZkaoRB", 2940, 1080, 1, seen],                                      // M2, Nadiya
    [INSIGHT, 2340, 1080, 1, seen],                                                 // M3
    [XOT, 2460, 900, 1, seen],
    [SCRIBBLE, 2400, 1140, 1, seen],
    ["NjBlMThjNTE1NTEz", 1920, 2280, 3, small ? tokenHp(94) : {}],                  // M5a, squalo: entra se cede la chiave di volta
    [OLARA, 1320, 2760, 1, seen],                                                   // M6
    ["MzNlZGE2ZWNmNWM4", 1140, 2880, 1, { ...neutral, ...tired(20) }],              // M6, Irvan ferito [P]
    [GALEOKAERDA, 2040, 3900, 1, neutral],                                          // M7a
    ["KVf8BF30Pdz0BnGP", 1920, 4260, 2, { ...neutral, ...(small && tired(71)) }],   // M7a, Crescent: l'ha già morso lo squalo [P]
    ["ZmM4NDkxNDExZmIw", 1560, 3780, 1],                                            // M7b, sorrowfish
    ...tokenCopies(GHOST, [[1440, 4980], [1500, 5100], [1620, 5040]], neutral),     // M8
    ...tokenCopies("MTRjMWRjOTk5OWM0", [[3360, 5160], [3120, 5580], [3420, 5340]].slice(0, small ? 2 : 3)), // M10
    ["Y2E5NmNlM2I5ZDIw", 3240, 3480, 2],                                            // M11, aboleth Alyxian
    ...tokenCopies("MWEwOGZlMWY3ZGFl", [[2820, 3720], [3120, 4140]]),
    ["MWI4NjkyNGUxMjU2", 4080, 5280, 3, small ? tokenHp(110) : {}],                 // M13, death embrace
    [ayo, 3600, 5280, 1, neutral],                                                  // Davanti alla villa
    [dermot, 3660, 5400, 1, neutral],
    [galsariad, 3600, 5520, 1, neutral],
    [maggie, 3840, 5040, 2, neutral],
    ["JwU33rKQwiRN9lWf", 4080, 3780, 1, neutral],                                   // M14, Beltreath
    ["KS8rjoTKwbDGRqI6", 4080, 3660, 1, neutral],                                   // M14, Hadarai
    ...tokenCopies(SPECTRE, [[3960, 3600], [3960, 3720], [3960, 3840], [4080, 3900], [4200, 3840], [4260, 3720], [4260, 3600], [4140, 3540]], neutral),
    ["YWE4Zjc2NGU5M2U0", 3900, 1680, 2]                                             // M16, un bloodfin solo
  ];
}

/** Porte disegnate sulla mappa dove il muro è intero: [nome, muro, inizio e fine della porta, stato]. */
const CAEL_DOORS = [
  ["M7 · Porta verso M8", [1254, 4620, 1806, 4620], [1620, 4620, 1680, 4620], 0],
  ["M7 · Porta verso il tempio", [1806, 4620, 1800, 4434], [1804, 4560, 1802, 4500], 0],
  ["M9 · Arco del tempio", [2454, 5172, 2874, 5172], [2613, 5172, 2733, 5172], 2]  // Chiuso a chiave: lo apre il GM quando c'è un devoto di Corellon
];

/** Apre le porte mancanti e mura quella a nord del tempio, dietro la statua. Col flag «map» un reimport rifà i muri da capo. */
async function openCaelDoors(scene) {
  const wall = c => scene.walls.find(w => String(w.c) === String(c));
  for ( const [name, c, door, ds] of CAEL_DOORS ) {
    const whole = wall(c);
    if ( !whole ) continue;
    const piece = { levels: [...whole.levels], flags: { [MODULE_ID]: { [MAP_FLAG]: true, chapter5: name } } };
    if ( !scene.walls.some(w => w.getFlag(MODULE_ID, "chapter5") === name) ) await scene.createEmbeddedDocuments("Wall", [
      { ...piece, c: door, door: 1, ds }, { ...piece, c: [door[2], door[3], c[2], c[3]] }
    ]);
    await scene.updateEmbeddedDocuments("Wall", [{ _id: whole.id, c: [c[0], c[1], door[0], door[1]] }]);
  }
  const north = wall([2604, 4368, 2736, 4368]);
  if ( north?.door ) await scene.updateEmbeddedDocuments("Wall", [{ _id: north.id, door: 0 }]);
}

/** Nome, icona e dati comuni degli oggetti di ruidium. */
const ruidiumItem = (name, type, img, veiled, look, system) => ({ name, type, img, system: { rarities: ["veryRare"], attunement: "required", identified: false,
  ...system, unidentified: { name: veiled, description: `<p>${look}</p>` } } });

const CHAPTER5_ITEMS = [
  { name: "Gioiello delle Tre Preghiere (esaltato)", entry: "MGYyYmVjZGYxMDA5", type: "equipment", img: "icons/equipment/neck/necklace-astrology-sun-gold.webp",
    system: { ...WONDROUS, rarities: ["legendary"], attunement: "required", uses: { max: "7", recovery: [{ period: "dawn", type: "recoverAll" }] } } },
  // Le pagine del libro dicono che cosa succede al ruidium nel finale: qui il testo è nostro.
  ruidiumItem("Ascia bipenne di ruidium (la Chiave)", "weapon", "icons/weapons/axes/axe-double-simple-red.webp", "Ascia bipenne venata di rosso",
    "Il ruidium corre lungo la lama come una rete di vene. Vibra, e tira verso est.",
    { type: { value: "martialM", baseItem: "greataxe" }, proficient: null, properties: ["hvy", "two", "mgc"],
      damage: { base: { number: 1, denomination: 12, types: ["slashing"] } }, activities: extraDamage(2, 6, "psychic"), description: { value: RUIDIUM_WEAPON } }),
  ruidiumItem("Scudo di ruidium", "equipment", "icons/equipment/shield/heater-steel-crystal-red.webp", "Scudo venato di rosso",
    "Filamenti rossi attraversano il metallo, tiepidi anche nell'acqua gelida.",
    { type: { value: "shield", baseItem: "shield" }, armor: { value: 2 }, proficient: null, properties: ["mgc"],
      description: { value: `${RUIDIUM_GIFTS}<p>Hai resistenza ai danni psichici. Quando ne subisci mentre impugni lo scudo, con la reazione puoi farli subire a un'altra creatura che vedi entro 9 metri. Ogni volta che lo fai, tira un salvezza su Carisma con CD 20: se lo fallisci subisci 1 livello di indebolimento e il ruidium ti corrompe.</p>` } }),
  { name: "Spilla dello scudo", entry: "OGNhZDJhOTU1ZTYw", type: "equipment", img: "icons/equipment/neck/amulet-round-engraved-blue.webp",
    system: { ...WONDROUS, rarities: ["uncommon"], attunement: "required" } },
  { name: "Scudo sentinella", entry: "OTIzZmVhMzlkMzZl", type: "equipment", img: "icons/equipment/shield/targe-copper-eye.webp",
    system: { type: { value: "shield", baseItem: "shield" }, armor: { value: 2 }, proficient: null, rarities: ["uncommon"], properties: ["mgc"] } },
  { name: "Spada lunga marchio del gelo", entry: "ZmYzMzJkODc0NjZm", type: "weapon", img: "icons/weapons/swords/sword-guard-blue.webp",
    system: { type: { value: "martialM", baseItem: "longsword" }, rarities: ["veryRare"], proficient: null, properties: ["ver", "mgc"], attunement: "required",
      damage: { base: { number: 1, denomination: 8, types: ["slashing"] }, versatile: { number: 1, denomination: 10, types: ["slashing"] } },
      activities: extraDamage(1, 6, "cold") } },
  { name: "Anello delle stelle cadenti", entry: "MDYzN2U5ZjFlNzc1", type: "equipment", img: "icons/equipment/finger/ring-band-engraved-silver-teal.webp",
    system: { type: { value: "ring" }, rarities: ["veryRare"], properties: ["mgc"], attunement: "required",
      uses: { max: "6", recovery: [{ period: "dawn", type: "formula", formula: "1d6" }] } } },
  { name: "Anello dell'ariete", entry: "YmY1NTBmYjZkYWQ1", type: "equipment", img: "icons/equipment/finger/ring-band-engraved-spirals-gold.webp",
    system: { type: { value: "ring" }, rarities: ["rare"], properties: ["mgc"], attunement: "required",
      uses: { max: "3", recovery: [{ period: "dawn", type: "formula", formula: "1d3" }] } } },
  { name: "Bolla respiratoria", entry: "OGI0ZjQ4NTM0OWM2", type: "equipment", img: "icons/magic/water/orb-water-bubbles-blue.webp",
    system: { ...WONDROUS, rarities: ["common"], quantity: 2, uses: { max: "1", recovery: [{ period: "dawn", type: "recoverAll" }] } } },
  { name: "Tavoletta del teletrasporto", entry: "ZWRhMGY2MDI5ZDUz", type: "consumable", img: "icons/commodities/stone/engraved-symbol-water-grey.webp",
    system: { type: { value: "trinket" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Pergamena di teletrasporto", entry: "ZjM1NjAwMjk2NzE1", type: "consumable", img: "icons/sundries/scrolls/scroll-plain-tan.webp",
    system: { type: { value: "scroll" }, rarities: ["veryRare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Pozione di guarigione suprema", entry: "MzA4NWE1ODFmZjI3", type: "consumable", img: "icons/consumables/potions/bottle-round-corked-red.webp",
    system: { type: { value: "potion" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Pozione di eroismo", entry: "ODIzOTkyN2FiNjhl", type: "consumable", img: "icons/consumables/potions/bottle-round-corked-blue.webp",
    system: { type: { value: "potion" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true } } },
  { name: "Alghe di Olara", type: "consumable", img: "icons/consumables/plants/kelp-fern-glowing-green.webp",
    system: { type: { value: "food" }, rarities: ["common"], quantity: 4, price: { value: 50, denomination: "gp" }, uses: { max: "1", autoDestroy: true },
      description: { value: "<p>Chi ne mastica una manciata respira sott'acqua e nuota a 9 metri per 8 ore. Sanno di ferro e di limone.</p>" } } },
  ...[
    ["Tavoletta di Alyxian", "documents/document-worn-symbol-brown", "<p>Argilla incisa in celestiale. Chi scrive sa che le mura sono cadute e che la gente lo chiama «Apotheon». Non crede di meritarlo, ma porterà quel nome se basta a dare coraggio agli altri. Chiede soltanto che quel giorno non venga dimenticato.</p><p>Sul retro, un disegno: una lama dalle venature rosse taglia un velo nero.</p>"],
    ["Catechismi firmati Hadarai", "documents/document-symbol-triangle-pink", "<p>Preghiere a Corellon, copiate dai monaci. In fondo a ogni tavoletta c'è la stessa firma: <em>Hadarai, sacerdote del Cuore Arcano, di guardia alla torre sud</em>.</p>"],
    ["Registro di Gortag", "books/book-embossed-bound-brown", "<p>Nome, fazione e ora di chi scende e di chi risale. Nell'ultimo mese la professoressa Galeokaerda è entrata cinque volte. È uscita tre.</p>"],
    ["Copia del rilievo di Galeokaerda", "documents/blueprint-magical-brown", "<p>Una copia a mano della mappa dell'Allegiance. Manca la galleria che parte dal Molo delle chiavi. Lungo il bordo, una fila di piccole spirali vermiglie.</p>"],
    ["Diario di Edda Quillwater", "books/book-open-brown", "<p>In ogni pagina lo stesso squarcio nero, disegnato da un'angolazione diversa. Sotto l'ultimo: «Bussa. Da dentro.»</p>"]
  ].map(paper),
  { name: "Chiave di volta", type: "loot", img: "icons/commodities/tech/battery-arcane-crystal-cube.webp",
    system: { description: { value: "<p>Un cubo di pietra con lo spigolo di 15 centimetri, coperto di rune azzurre. Dove sta accesa, l'acqua resta fuori. CA 17, 50 punti ferita.</p>" } } }
];

const CHAPTER5_SOUNDS = [
  ["Città sommersa", "environment/water/loops/deep-bubbles.ogg", 0.4],
  ["Gallerie e campo base", "environment/water/loops/water-dripping-on-rocks.ogg", 0.4],
  ["Last Willow Tavern", "environment/water/loops/bubbles-sparse.ogg", 0.4],
  ["Biblioteca, Necropoli, torre degli spettri", "environment/underground/loops/deep-movements.ogg", 0.4],
  ["Tempio del Cuore Arcano", "environment/crystal/loops/deep-crystalline-shimmer.ogg", 0.4],
  ["Squarcio", "environment/crystal/loops/deep-crystalline-drone.ogg", 0.5],
  ["Voce dell'aboleth", "environment/voices/loops/distant-warped-voices.ogg", 0.4],
  ["Tensione: qualcosa nuota vicino", "Music/mystical-dungeon/horn-didgeridoo-tension.ogg", 0.4],
  ["Scontro", "Music/monstrosity-combat/big-drums-1.ogg", 0.5]
];

/** All'avvio prepara il capitolo 5 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map della città). */
async function prepareChapter5() {
  const city = game.scenes.find(s => s.getFlag(MODULE_ID, MAP_FLAG) === "cap5-cael");
  if ( !city || city.getFlag(MODULE_ID, "chapter5") || city.getFlag(MODULE_ID, "locked") ) return;
  const audio = await createChapterContent(5, { npcs: CHAPTER5_NPCS, items: CHAPTER5_ITEMS, sounds: CHAPTER5_SOUNDS });
  await prepareCityPins("cap5-cael", city, modulePage("53-scheda-dm-capitolo-5.html"));
  await openCaelDoors(city);
  await linkFloors(city, "chapter5-M3", "M3 · Scala a chiocciola", ["Città", "M3 · Primo piano"], [[2520, 960, 180, 180]]);
  // La botola è nascosta e chiusa: il passaggio lo accende il GM quando la aprono.
  await linkFloors(city, "chapter5-M15", "M15 · Botola dell'armeria", ["M15 · Sotterraneo", "Città"], [[3660, 2640, 120, 120]], true);
  await placeTokens(city, chapter5Tokens());
  await fixClassic([CLASSIC_CAEL], [INSIGHT, XOT, SCRIBBLE, OLARA, GALEOKAERDA, SCHOLAR, EXCAVATOR, GHOST, SPECTRE, ...RIVALS_TIER3], {
    remove: ["ZDc2OWNkZGYzNGI5"], hp: { ZGU0NTE4Mzg2OTM3: 94, Mjc1ZjBkOGZlYTFl: 110 }, visible: true  // Terzo serpentmaw; squalo e death embrace
  });
  await city.setFlag(MODULE_ID, "chapter5", true);
  await whisperGM(`<h3>Capitolo 5 pronto</h3><p>La battle map di Cael Morrow ha token, porte, scale e pin. PNG e oggetti sono nelle cartelle «Cap5_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 6: il Netherdeep                   */
/* -------------------------------------------- */

const CLASSIC_NETHERDEEP = "YjFlYzBmMjA5MDFj";
const SORROWFISH = "ZmM4NDkxNDExZmIw";
const BLOODFIN = "YWE4Zjc2NGU5M2U0";
const DEATH_EMBRACE = "MWI4NjkyNGUxMjU2";
const SERPENTMAW = "MTRjMWRjOTk5OWM0";
const DEVOURER = "N2ExNjVmODM4ZDU2";
const TALMYTH = "DMWSHVmSEEbCfqVI";

const CHAPTER6_NPCS = [
  ["Sopravvissuta dell'Allegiance", SCHOLAR],
  ["Padre di Alyxian", COMMONER],
  ["Madre di Alyxian", COMMONER]
];

/** Token del capitolo, mappa per mappa (formato di placeTokens). Nei ricordi si vede la scena com'è all'arrivo. */
function chapter6Tokens() {
  const small = isSmallParty();
  const npc = name => game.actors.find(a => a.getFlag(MODULE_ID, "chapter6") === name)?.id;
  const neutral = { disposition: 0 };
  const seen = { disposition: 0, hidden: false };
  const foe = { hidden: false };
  const dying = { ...tokenHp(0), actorLink: false };
  const embrace = small ? tokenHp(110) : {};
  const [ayo, dermot, galsariad, maggie] = RIVALS_TIER3;
  return {
    "cap6-netherdeep": [
      [DEVOURER, 2516, 7474, 1],                                                                     // N1
      [BLOODFIN, 3700, 7474, 2],
      ...tokenCopies(SCHOLAR, [[2812, 7622], [3256, 7696], [3478, 7622]], { ...neutral, ...dying, name: "Esploratore morto" }), // N1 [P]
      [npc("Sopravvissuta dell'Allegiance"), 3404, 6808, 1, neutral],                                // N2 [P]
      [BLOODFIN, 2220, 4736, 2],                                                                     // N10
      [SORROWFISH, 2442, 4662, 1],
      [DEVOURER, 1258, 4440, 1],                                                                     // N11
      [DEATH_EMBRACE, 1184, 3034, 3, embrace],                                                       // N12
      ...tokenCopies(SERPENTMAW, [[1036, 2146], [1258, 2220], [1110, 2368]].slice(0, small ? 2 : 3)), // N13
      ["NGRkYzIyMTMxNjc3", 2220, 1480, 2],                                                           // N14
      ["kRHhygOuzUwxgl2j", 4588, 1554, 1, neutral],                                                  // N15, Theo e il Cacciatore
      ["ZGZjZTIyNzY1NzNh", 4736, 1628, 1],
      ["NjBlMThjNTE1NTEz", 4588, 3182, 3, small ? tokenHp(94) : {}],                                 // N16
      ...[[5254, 5032], [5476, 4958], [5254, 5254]].slice(0, small ? 2 : 3).map(([x, y]) => ["ZjQyNDQ5YmM1ZjUy", x, y, 2]), // N18, chuul
      ...tokenCopies("OWU3NWM4ZWYwMDNj", [[1036, 1554], [1110, 1702], [962, 1702]].slice(0, small ? 2 : 3)), // N22, cadaveri
      [DEATH_EMBRACE, 1850, 888, 3, embrace],                                                        // N23
      ["OTU5N2Y3NzQ0ZTJm", 3256, 888, 1],                                                            // N24, Perigee
      ["YTVlMWYyYWMwMzkw", 4366, 296, 9],                                                            // N25, l'effigie sopra la luna disegnata
      [ayo, 2812, 3552, 1, neutral],                                                                 // N26
      [dermot, 2960, 3626, 1, neutral],
      [galsariad, 3478, 3626, 1, neutral],
      [maggie, 3626, 3478, 2, neutral]
    ],
    "cap6-ricordo-n2": [
      [npc("Padre di Alyxian"), 1440, 1560, 1, seen],
      [npc("Madre di Alyxian"), 1560, 1560, 1, seen],
      ...tokenCopies("NzlhMTIwM2JhY2U5", [[1320, 1440], [1320, 1560], [1440, 1680], [1560, 1680], [1680, 1560], [1680, 1440]], foe)
    ],
    "cap6-ricordo-n3": [
      ["EpUYROCw4adIDJCe", 3000, 1440, 1, { ...seen, ...dying }],                                    // Saqiri
      ...tokenCopies("ZDA3YzJlN2U4ZWU4", [[2880, 1320], [3120, 1320], [2880, 1560], [3120, 1560]], seen),
      ["OGIzMTZlY2MwMTM3", 5160, 600, 2],                                                            // Orsigufo, e gli sciami che ne escono
      ["OGIzMTZlY2MwMTM3", 5160, 1440, 2],
      ...tokenCopies(SORROWFISH, [[5400, 720], [5400, 1560]].slice(0, small ? 1 : 2))
    ],
    "cap6-ricordo-n4": [
      ["wzuFFLqkgyrskHTE", 2760, 2040, 1, foe],                                                      // Kalagothe
      ...tokenCopies(SPECTRE, [[2280, 2040], [2880, 2760], [2040, 2520], [2880, 2280]].slice(0, small ? 2 : 4), foe),
      ...tokenCopies(COMMONER, [[2400, 2040], [2400, 2160], [2520, 2040], [2520, 2160], [2640, 2040], [2640, 2160],
        [2160, 2400], [2160, 2520], [2880, 2520], [2880, 2640]], seen)
    ],
    "cap6-ricordo-n5": [
      ["NTllNzFlZTE3MWE0", 1320, 480, 1],                                                            // Marisa in cucina
      ["ODJmY2I2NGZhYzQx", 960, 600, 1],                                                             // Celeste in soggiorno
      ["YjRjYWYyYjA3YjY3", 1320, 720, 1]                                                             // Meri in sala da pranzo
    ],
    "cap6-ricordo-n7": [
      ...tokenCopies(SPECTRE, [[4080, 1440], [4080, 1680], [4320, 1560], [4320, 1320]].slice(0, small ? 3 : 4), foe), // Prima ondata
      ["YjhjYjE3YTJhNDk4", 4920, 960, 2],                                                            // Seconda
      ["YjhjYjE3YTJhNDk4", 4920, 1440, 2],
      [BLOODFIN, 5160, 1200, 2],
      ["NzBjNDFjNDczZGQx", 5520, 960, 4, small ? tokenHp(150) : {}],                                 // Terza
      ["ZjJjNjdjZTk0MWY0", 5400, 1440, 1],
      [TALMYTH, 3960, 1920, 1, neutral]
    ]
  };
}

/** Le gallerie che passano sotto ad altre: i muri le chiudono, due regioni le riaprono. [chiave, nome, da, a] */
const NETHERDEEP_TUNNELS = [
  ["N10-N16", "Galleria N10-N16", [2960, 5106, 148, 74], [4070, 4884, 148, 74]],
  ["N11-N12", "Galleria N11-N12", [962, 4144, 148, 74], [1036, 3848, 148, 74]],
  ["N13-N14", "Galleria N13-N14", [1406, 1924, 148, 74], [1702, 1628, 74, 148]]
];

/** Muri della galleria N10-N16 che tagliano i passaggi da N7 a N8 e a N7a, e quelli che chiudono N7a verso N16. */
const NETHERDEEP_OPENINGS = [
  [3305, 5140, 3165, 5193], [3427, 5147, 3305, 5140], [3502, 5138, 3427, 5147], [3564, 5160, 3502, 5138], [3607, 5232, 3564, 5160],
  [3631, 5249, 3607, 5232], [3770, 5259, 3631, 5249], [3811, 5238, 3770, 5259], [3841, 5188, 3811, 5238], [3856, 5130, 3841, 5188],
  [3857, 5031, 3856, 5130], [4019, 4982, 3857, 5031], [4111, 5056, 4019, 4982], [3821, 4891, 4068, 4844],
  [4396, 3952, 4373, 3982], [4373, 3982, 4265, 4003]
];

/** N16 ha due porte segrete nella parete sud-ovest: sulla mappa c'è solo quella verso N7a. Il muro separa i due passaggi. */
const NETHERDEEP_WALLS = [
  ["N16a · Porta segreta", { c: [4396, 3675, 4385, 3798], door: 2, ds: 0 }],
  ["N16a · Parete", { c: [4385, 3798, 4373, 3868] }]
];

/** Immagini accese che coprono un passaggio aperto (la galleria sopra N7-N8) o mostrano il portale di N9 prima del tempo. */
const NETHERDEEP_HIDDEN_TILES = ["n10n17-01", "120ppi-44-53", "120ppi-41-4."];   // l'ultima è il granello di N24a

/** Nasconde le tile che svelano un segreto, una volta per tile (flag hiddenOnce): quando il GM ne mostra una, resta visibile. */
async function hideNetherdeepTiles(scene) {
  const tiles = scene.tiles.filter(t => !t.getFlag(MODULE_ID, "hiddenOnce") && NETHERDEEP_HIDDEN_TILES.some(n => t.texture.src?.includes(n)));
  if ( tiles.length ) await scene.updateEmbeddedDocuments("Tile", tiles.map(t => ({ _id: t.id, hidden: true, flags: { [MODULE_ID]: { hiddenOnce: true } } })));
}

async function fixNetherdeepMap(scene) {
  const walls = scene.walls.filter(w => NETHERDEEP_OPENINGS.some(c => String(c) === String(w.c))).map(w => w.id);
  if ( walls.length ) await scene.deleteEmbeddedDocuments("Wall", walls);
  // La porta di N7a si ferma a sei pixel dal muro: ci si passerebbe accanto.
  const gap = scene.walls.find(w => String(w.c) === "4430,3854,4373,3868");
  if ( gap ) await scene.updateEmbeddedDocuments("Wall", [{ _id: gap.id, c: [4436, 3862, 4373, 3868] }]);
  const missing = NETHERDEEP_WALLS.filter(([name]) => !scene.walls.some(w => w.getFlag(MODULE_ID, "chapter6") === name));
  const level = scene._source.initialLevel ?? undefined;
  if ( missing.length ) await scene.createEmbeddedDocuments("Wall", missing.map(([name, data]) => ({
    ...data, levels: level ? [level] : [], flags: { [MODULE_ID]: { [MAP_FLAG]: true, chapter6: name } }
  })));
  for ( const [link, name, ...ends] of NETHERDEEP_TUNNELS ) {
    const [a, b] = [await ensureRegion(scene, `chapter6-${link}-a`, name, [ends[0]], level ? [level] : []),
      await ensureRegion(scene, `chapter6-${link}-b`, name, [ends[1]], level ? [level] : [])];
    await ensureBehavior(a, "teleportToken", "Passaggio", teleportTo(b));
    await ensureBehavior(b, "teleportToken", "Passaggio", teleportTo(a));
  }
}

/** Un Frammento è un dono dell'anima: sta sulla scheda come privilegio, e si trascina su un altro personaggio. */
const shard = ([name, entry]) => ({ name: `Frammento ${name}`, entry, type: "feat", img: "icons/magic/light/orbs-hand-gray.webp",
  system: { type: { value: "supernaturalGift" } } });
const potion = (name, entry, img, system) => ({ name, entry, type: "consumable", img: `icons/consumables/potions/${img}.webp`,
  system: { type: { value: "potion" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true }, ...system } });
const treasure = (name, img, price, text, quantity = 1) => ({ name, type: "loot", img: `icons/${img}.webp`,
  system: { quantity, price: { value: price, denomination: "gp" }, description: { value: `<p>${text}</p>` } } });

const CHAPTER6_ITEMS = [
  ...[["dello Sconforto", "MzNhNGM1ZjEzYzEz"], ["dell'Attaccamento", "YjhlN2MzZDk0MzA3"], ["della Pietà", "NjY2NTRjZTBlYjY1"],
    ["del Rancore", "NWM0YWY3NjhjYTll"], ["dell'Avversione", "ZjhiZWI0Y2ZmYzE3"], ["della Malinconia", "YzFhZWFhMTc1ODA1"],
    ["dell'Intransigenza", "MzNkODFmNDgzMGMz"], ["dell'Inganno", "NzYzMzQ5ODM5ZWUz"], ["del Disgusto", "YzdmMjEwN2FmMWE0"]].map(shard),
  { name: "Lancia di Alyxian", entry: "YTEwYzI0ODU4MWY3", type: "weapon", img: "icons/weapons/polearms/spear-flared-gold.webp",
    system: { type: { value: "simpleM", baseItem: "spear" }, rarities: ["uncommon"], proficient: null, properties: ["thr", "ver", "mgc"], attunement: "required",
      range: { value: 20, long: 60, units: "ft" },
      damage: { base: { number: 1, denomination: 6, types: ["piercing"] }, versatile: { number: 1, denomination: 8, types: ["piercing"] } } } },
  ruidiumItem("Spadone di ruidium", "weapon", "icons/weapons/swords/greatsword-crossguard-flanged-red.webp", "Spadone venato di rosso",
    "Le vene rosse della lama pulsano al ritmo di un respiro che non è il tuo.",
    { type: { value: "martialM", baseItem: "greatsword" }, proficient: null, properties: ["hvy", "two", "mgc"],
      damage: { base: { number: 2, denomination: 6, types: ["slashing"] } }, activities: extraDamage(2, 6, "psychic"), description: { value: RUIDIUM_WEAPON } }),
  ruidiumItem("Pugnale di ruidium", "weapon", "icons/weapons/daggers/dagger-simple-red.webp", "Pugnale venato di rosso",
    "Una lama corta, con il marchio dell'Allegiance sull'impugnatura. Il metallo è caldo.",
    { type: { value: "simpleM", baseItem: "dagger" }, proficient: null, properties: ["fin", "lgt", "thr", "mgc"], range: { value: 20, long: 60, units: "ft" },
      damage: { base: { number: 1, denomination: 4, types: ["piercing"] } }, activities: extraDamage(2, 6, "psychic"), description: { value: RUIDIUM_WEAPON } }),
  { name: "Lancia di ruidium dell'altare", type: "weapon", img: "icons/weapons/polearms/spear-hooked-red.webp",
    system: { type: { value: "simpleM", baseItem: "spear" }, quantity: 3, proficient: null, properties: ["thr", "ver"], range: { value: 20, long: 60, units: "ft" },
      damage: { base: { number: 1, denomination: 6, types: ["piercing"] }, versatile: { number: 1, denomination: 8, types: ["piercing"] } },
      description: { value: "<p>Arma non magica. Chi la impugna senza guanti ottiene 1 livello di indebolimento all'inizio di ogni suo turno e viene corrotto dal ruidium.</p>" } } },
  potion("Pozione di guarigione superiore", "MWU1YjcxN2Y4NmNl", "bottle-round-corked-red", { rarities: ["uncommon"], quantity: 4 }),
  potion("Fiala viola di N11a", "MzA4NWE1ODFmZjI3", "bottle-bulb-corked-purple"),
  { name: "Bacchetta dei segreti", type: "consumable", img: "icons/weapons/wands/wand-simple-eye.webp",
    system: { type: { value: "wand" }, rarities: ["uncommon"], properties: ["mgc"], uses: { max: "3", recovery: [{ period: "dawn", type: "formula", formula: "1d3" }] },
      description: { value: "<p>Con un'azione spendi 1 carica. Se c'è una porta segreta o una trappola entro 9 metri, la bacchetta vibra e indica la più vicina.</p>" } } },
  { name: "Pergamena di sfera elastica di Otiluke", type: "consumable", img: "icons/sundries/scrolls/scroll-bound-green.webp",
    system: { type: { value: "scroll" }, rarities: ["rare"], properties: ["mgc"], uses: { max: "1", autoDestroy: true },
      description: { value: "<p>Permette di lanciare una volta <em>sfera elastica di Otiluke</em> (4° livello). È legata con un nastro verde.</p>" } } },
  treasure("Giocattolo di Alyxian", "environment/creatures/horse-brown", 0, "Un cavallino di legno venato di rosso, con un nome inciso sul fianco: Alyxian. Lasciato sull'altare di N6 apre la barriera."),
  treasure("Maeska", "commodities/treasure/doll-voodoo", 0, "Una bambolina grigia a forma di moorbounder, consumata dalle carezze. Lasciata sull'altare di N6 apre la barriera."),
  treasure("Chiave a falce di luna", "sundries/misc/key-ornate-iron-black", 0, "Ferro arrugginito, con l'impugnatura a forma di falce di luna. Apre la porta di N23, e lì brilla."),
  treasure("Scatola con le campane nuziali", "containers/chest/chest-simple-box-brown", 1100, "Sul coperchio: «A coloro il cui amore non vacillò mai». Contiene una perla nera, un granato viola e due anelli di platino."),
  treasure("Monete precalamità", "commodities/currency/coin-engraved-moon-silver", 1, "Oro annerito. Per studiosi e storici ogni moneta vale il doppio.", 750),
  treasure("Pugnale di giada", "weapons/daggers/dagger-ritual-green", 250, "L'elsa è formata da due serpenti verdi avvinghiati."),
  treasure("Rubini di Saqiri", "commodities/gems/gem-faceted-rough-red", 100, "Quindici pietre minuscole, in un forziere che prima non c'era.", 15),
  treasure("Statuetta di orsogufo", "commodities/treasure/figurine-bear", 750, "Oro massiccio, alta quindici centimetri.", 2),
  ...[
    ["Appunti della sopravvissuta", "documents/document-torn-diagram-tan", "<p>La scrittura peggiora riga dopo riga. «La pressione uccide in un minuto. Il pugnale la ferma.» «Qualcuno parla. È triste.» «Joss aveva una luce nel petto. È entrato nella parete nera come fosse fango. Io ho picchiato i pugni: pietra.»</p>"],
    ["Quaderno di Galsariad", "books/book-embossed-blue", "<p>Uno schema delle visioni, con le frecce corrette tre volte. In fondo, sottolineato: «Chi soffre come lui, passa.»</p>"]
  ].map(paper)
];

const CHAPTER6_SOUNDS = [
  ["Grotte del Rimpianto", "environment/water/loops/deep-bubbles.ogg", 0.4],
  ["Sfiatatoi della Furia", "environment/swamp-and-mud/loops/mudpot-loop.ogg", 0.4],
  ["Abisso dell'Anelito", "environment/magic/loops/ghostly-aura.ogg", 0.4],
  ["Cascate di Perigee", "environment/water/loops/cave-waterfall.ogg", 0.4],
  ["Dentro un ricordo", "environment/wind/loops/whisper-wind.ogg", 0.4],
  ["Battaglia del Rise (N7)", "environment/voices/loops/fighting-groans-and-swords.ogg", 0.4],
  ["Voce di Alyxian", "environment/voices/loops/distant-warped-voices.ogg", 0.3],
  ["Santuario della disperazione", "environment/underground/loops/cavern-drone.ogg", 0.5],
  ["Tensione: il Cacciatore", "Music/mystical-dungeon/dark-breathing.ogg", 0.4],
  ["Scontro", "Music/abyssal-combat/deep-drum.ogg", 0.5],
  ["Scontro con Perigee", "Music/celestial-combat/choir-swells.ogg", 0.5]
];

/** All'avvio prepara il capitolo 6 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map del Netherdeep). */
async function prepareChapter6() {
  const scenes = new Map(game.scenes.filter(s => s.getFlag(MODULE_ID, MAP_FLAG)).map(s => [s.getFlag(MODULE_ID, MAP_FLAG), s]));
  const nether = scenes.get("cap6-netherdeep");
  if ( !nether || nether.getFlag(MODULE_ID, "locked") ) return;
  // Prima del controllo «capitolo già pronto»: vale anche per i mondi preparati quando l'elenco era più corto, e dopo un reimport.
  await hideNetherdeepTiles(nether);
  if ( nether.getFlag(MODULE_ID, "chapter6") ) return;
  const audio = await createChapterContent(6, { npcs: CHAPTER6_NPCS, items: CHAPTER6_ITEMS, sounds: CHAPTER6_SOUNDS });
  await fixNetherdeepMap(nether);
  const sheet = modulePage("54-scheda-dm-capitolo-6.html");
  for ( const [key, tokens] of Object.entries(chapter6Tokens()) ) {
    const scene = scenes.get(key);
    if ( !scene || scene.getFlag(MODULE_ID, "locked") ) continue;
    await prepareCityPins(key, scene, sheet);
    await placeTokens(scene, tokens);
    if ( key === "cap6-ricordo-n5" ) await linkFloors(scene, "chapter6-N5", "N5 · Scala", ["Pianterreno", "Piano di sopra"], [[600, 360, 120, 360]]);
    // Il ricordo di N2 comincia nella cameretta, non sulla strada.
    const arrival = (key === "cap6-ricordo-n2") && scene.regions.find(r => r.getFlag(MODULE_ID, "link") === "cap6-ricordo-n2#Uscita dal ricordo");
    if ( arrival && (arrival.shapes[0]?.x === 1680) && (arrival.shapes[0]?.y === 2160) ) await scene.updateEmbeddedDocuments("Region", [
      { _id: arrival.id, shapes: [{ type: "rectangle", x: 840, y: 600, width: 360, height: 240 }] }
    ]);
  }
  await fixClassic([CLASSIC_NETHERDEEP], [COMMONER, ...RIVALS_TIER3], {
    // Serpentmaw (N13), chuul (N18), due cadaveri (N22), sciame (N3), due guerrieri (N4), un guerriero (N7); i due death embrace, lo squalo, la tartaruga.
    remove: ["ZGExZjM0MzdhNzQ3", "MjU2ZjRiYTUzYzY1", "NWEyZTUwNjQwMTgw", "ZTUzOThjN2E5MzI0", "NWNkYzI4YWViYjVi", "NDk1NGUyZTFkNGEw", "Njk4MjE4NzQxMDY2", "YjEwOWZlNDUyMDZk"],
    hp: { Y2I2OGI4NzFlMWFm: 110, MTc2ZGM5ZTg1ZGE2: 110, Y2JjM2YyMzI2MGI2: 94, NzJkZjg2M2EzMDg5: 150 }, visible: true
  });
  await nether.setFlag(MODULE_ID, "chapter6", true);
  await whisperGM(`<h3>Capitolo 6 pronto</h3><p>Il Netherdeep e i cinque ricordi hanno token, passaggi e pin. PNG, Frammenti e oggetti sono nelle cartelle «Cap6_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

/* -------------------------------------------- */
/*  Capitolo 7: il Cuore della Disperazione     */
/* -------------------------------------------- */

const CLASSIC_HEART = "NTFkNjAxYzBmYzc3";
const ALYXIAN_ABSOLVED = "NjU0NDVkMzczNmFh";

/**
 * Il Tormentato è al posto della statua. Le altre forme aspettano fuori dal lago, in alto a sinistra: il GM le trascina dove cade la precedente.
 * Con tre personaggi hanno circa il 20% di punti ferita in meno. I token sono scollegati: la scheda dell'attore resta intera.
 */
function chapter7Tokens() {
  const form = hp => ({ actorLink: false, ...(isSmallParty() && tokenHp(hp)) });
  const neutral = { disposition: 0 };
  const [ayo, dermot, galsariad, maggie] = RIVALS_TIER3;
  return [
    ["ZmUxNGM0MGRmMzc0", 2970, 2520, 3, form(120)],
    ["OThlNTZhNmIwNGU1", 270, 360, 2, form(125)],
    ["ZTllOTIzZDI5ZDVk", 540, 360, 1, form(120)],
    [ALYXIAN_ABSOLVED, 720, 360, 1, neutral],
    [ayo, 2790, 3060, 1, neutral],
    [dermot, 2880, 3150, 1, neutral],
    [galsariad, 3330, 3060, 1, neutral],
    [maggie, 3420, 3150, 2, neutral],
    [RIVALS.irvan.actor, 2700, 3150, 1, neutral]
  ];
}

/** Che cosa resta di un oggetto di ruidium se Alyxian muore o è redento: un'arma +2, o uno scudo +2. */
const afterRuidium = (name, type, img, system) => ({ name: `${name} +2 (senza ruidium)`, type, img, system: { rarities: ["rare"], proficient: null, ...system,
  description: { value: "<p>Le vene rosse si sono sbriciolate in polvere. Il metallo è freddo, pulito, e più leggero di prima. Sostituisce l'oggetto di ruidium.</p>" } } });
const meleeWeapon = (value, baseItem, number, denomination, damage, properties, extra) => ({ type: { value, baseItem }, magicalBonus: "2",
  properties: [...properties, "mgc"], damage: { base: { number, denomination, types: [damage] } }, ...extra });

const CHAPTER7_ITEMS = [
  afterRuidium("Ascia bipenne", "weapon", "icons/weapons/axes/axe-battle-black.webp", meleeWeapon("martialM", "greataxe", 1, 12, "slashing", ["hvy", "two"])),
  afterRuidium("Spadone", "weapon", "icons/weapons/swords/greatsword-crossguard-silver.webp", meleeWeapon("martialM", "greatsword", 2, 6, "slashing", ["hvy", "two"])),
  afterRuidium("Spada corta", "weapon", "icons/weapons/swords/shortsword-guard-silver.webp", meleeWeapon("martialM", "shortsword", 1, 6, "piercing", ["fin", "lgt"])),
  afterRuidium("Pugnale", "weapon", "icons/weapons/daggers/dagger-blue.webp",
    meleeWeapon("simpleM", "dagger", 1, 4, "piercing", ["fin", "lgt", "thr"], { range: { value: 20, long: 60, units: "ft" } })),
  afterRuidium("Scudo", "equipment", "icons/equipment/shield/heater-steel-worn.webp", { type: { value: "shield", baseItem: "shield" }, armor: { value: 2, magicalBonus: "2" }, properties: ["mgc"] }),
  ...[
    ["Ricevuta di Jamil (Cobalt Soul)", "documents/document-official-capital", "<p>«Saldati 2.000 mo a testa. La missione è chiusa, l'archivio no. Tornate quando ve la sentite: come è finita, lo scriviamo insieme.»</p>"],
    ["Invito dell'Allegiance", "documents/document-sealed-signatures-red", "<p>I rettori chiedono ai personaggi di raccontare in aula magna che cosa hanno visto. «Non possiamo offrirvi oro. Possiamo offrirvi chi ascolta.»</p>"],
    ["Lettera senza firma (Consortium)", "documents/document-torn-diagram-tan", "<p>Un foglio bianco con una macchia di polvere rossa che non macchia più. Sul retro una cifra, e i nomi dei personaggi.</p>"]
  ].map(paper)
];

const CHAPTER7_SOUNDS = [
  ["Il lago immobile", "environment/water/loops/waterfall.ogg", 0.3],
  ["La statua parla", "environment/voices/loops/distant-warped-voices.ogg", 0.3],
  ["Tensione: il dibattito", "Music/inner-realms/high-string-pad-tension.ogg", 0.4],
  ["Battaglia 1: il Tormentato", "Music/monstrosity-combat/big-drums-2.ogg", 0.5],
  ["Battaglia 2: l'Insensibile", "Music/celestial-combat/choir-swells.ogg", 0.5],
  ["Battaglia 3: lo Spodestato", "Music/arctus-plateau/solo-cello-melody-1.ogg", 0.5],
  ["Redenzione", "Music/ordain/floating-choir-pad.ogg", 0.5],
  ["Fuga: il crollo", "environment/underground/loops/deep-movements.ogg", 0.5],
  ["Fuga: il tempo stringe", "Music/ordain/heartbeat-tension.ogg", 0.4],
  ["Ank'Harel al sole", "environment/voices/loops/city-voices.ogg", 0.4],
  ["Ank'Harel in fiamme", "environment/voices/loops/crowd-panic-1.ogg", 0.4]
];

/** All'avvio prepara il capitolo 7 una volta sola, con le stesse regole di prepareChapter1 (flag sulla battle map del Cuore). */
async function prepareChapter7() {
  const heart = game.scenes.find(s => s.getFlag(MODULE_ID, MAP_FLAG) === "cap7-cuore");
  if ( !heart || heart.getFlag(MODULE_ID, "chapter7") || heart.getFlag(MODULE_ID, "locked") ) return;
  const audio = await createChapterContent(7, { items: CHAPTER7_ITEMS, sounds: CHAPTER7_SOUNDS });
  await prepareCityPins("cap7-cuore", heart, modulePage("55-scheda-dm-capitolo-7.html"));
  await placeTokens(heart, chapter7Tokens());
  // Sulla mappa del libro le forme di Alyxian sono collegate alla scheda: abbassarne i punti ferita cambierebbe l'attore.
  await fixClassic([CLASSIC_HEART], [ALYXIAN_ABSOLVED, ...RIVALS_TIER3], {});
  await heart.setFlag(MODULE_ID, "chapter7", true);
  await whisperGM(`<h3>Capitolo 7 pronto</h3><p>Il Cuore della Disperazione ha Alyxian in tutte le sue forme e i rivali, nascosti. Gli oggetti del finale sono nella cartella «Cap7_REMIX»${
    audio ? ", con una playlist dallo stesso nome" : ""}.</p>`);
}

const PREPARE_CHAPTERS = [prepareChapter1, prepareChapter2, prepareChapter3, prepareChapter4, prepareChapter5, prepareChapter6, prepareChapter7];

const CHAPTER_SOUNDS = [CHAPTER1_SOUNDS, CHAPTER2_SOUNDS, CHAPTER3_SOUNDS, CHAPTER4_SOUNDS, CHAPTER5_SOUNDS, CHAPTER6_SOUNDS, CHAPTER7_SOUNDS];

/**
 * Ember installato dopo la preparazione: la playlist di un capitolo già pronto nasce al primo avvio in cui le tracce ci sono.
 * Una volta per capitolo (flag playlist sulla scena preparata): dopo, una playlist cancellata dal GM non torna.
 */
async function syncPlaylists() {
  if ( !game.modules.get("ember") ) return;
  for ( const [i, sounds] of CHAPTER_SOUNDS.entries() ) {
    const scene = game.scenes.find(s => s.getFlag(MODULE_ID, `chapter${i + 1}`));
    if ( !scene || scene.getFlag(MODULE_ID, "playlist") ) continue;
    if ( !await createChapterPlaylist(i + 1, sounds) ) continue;
    await scene.setFlag(MODULE_ID, "playlist", true);
  }
}

/** I cinque rivali in tutte le fasce. */
const RIVAL_ACTORS = ["NGZiNjRhZmJjODcy", "YTI0ZDg1Y2NjMmJi", "Zjk0NDUzZTE2YTE4", "ZWVlZjUzZjc1MjVi", GROTTO_IRVAN,
  ...Object.values(RIVALS_TIER2), "MzNlZGE2ZWNmNWM4", ...RIVALS_TIER3, "ODkwNmQxOWIxNjAw"];

/**
 * All'avvio corregge i token di partenza degli attori: la taglia dei PNG grandi rimasti 1×1, i rivali neutrali invece che
 * ostili, il volto dei PNG del festival copiati da una scheda di un altro popolo. Ogni correzione si fa una volta sola per
 * attore (flag tokenFixed): dopo, le scelte del GM restano. I token già nelle scene non si toccano.
 */
async function fixTokens() {
  const todo = new Map();
  const fix = (actor, kind, data) => {
    if ( actor.getFlag(MODULE_ID, "tokenFixed")?.includes(kind) ) return;
    const { kinds = [], ...changes } = todo.get(actor.id) ?? {};
    todo.set(actor.id, { ...changes, ...data, kinds: [...kinds, kind] });
  };
  const { HOSTILE, NEUTRAL } = CONST.TOKEN_DISPOSITIONS;
  for ( const actor of game.actors ) {
    const side = CONFIG.DND5E.actorSizes[actor.system.traits?.size]?.token;
    const { width, height } = actor.prototypeToken;
    if ( (actor.type === "npc") && (side > 1) && (width === 1) && (height === 1) ) {
      fix(actor, "size", { "prototypeToken.width": side, "prototypeToken.height": side });
    }
  }
  for ( const actor of RIVAL_ACTORS.map(id => game.actors.get(id)) ) {
    if ( actor?.prototypeToken.disposition === HOSTILE ) fix(actor, "disposition", { "prototypeToken.disposition": NEUTRAL });
  }
  for ( const [name, source, face] of FESTIVAL_NPCS ) {
    const actor = game.actors.find(a => a.getFlag(MODULE_ID, "chapter1") === name);
    const from = game.actors.get(face);
    // Solo se ha ancora il volto della scheda da cui è stato copiato.
    if ( actor && from && (actor.img === game.actors.get(source)?.img) ) {
      fix(actor, "face", { img: from.img, "prototypeToken.texture.src": from.prototypeToken.texture.src });
    }
  }
  if ( !todo.size ) return;
  await Actor.implementation.updateDocuments([...todo].map(([_id, { kinds, ...changes }]) => ({
    _id, ...changes, [`flags.${MODULE_ID}.tokenFixed`]: [...(game.actors.get(_id).getFlag(MODULE_ID, "tokenFixed") ?? []), ...kinds]
  })));
  ui.notifications.info(`Remix Netherdeep: token di partenza corretti per ${todo.size} PNG.`);
}

const NAMED_CREATURES = "ZGZiNmEzMjFmNzhh";
const RIVALS_FOLDER = "ZmQyNzZjMzgzNzRh";
const RIVAL_TIERS = ["YjJkZTk3MmY1MmEz", "Nzc3MjYzMmI0MmU5", "MDIxYzc3Y2JkODVl"];
const AGATHE = "Mjc0ZjgzMDFiNzU1";

/**
 * All'avvio mette in ordine attori e oggetti, una volta sola: ogni PNG con nome nella cartella CapN_REMIX del capitolo in
 * cui entra in scena, i rivali in una cartella in cima, il ruidium della macro nella cartella del modulo. Sposta solo ciò
 * che è ancora dove l'hanno lasciato importazione e modulo; le schede generiche restano nel bestiario «Creature».
 */
async function organizeActors() {
  const home = game.folders.find(f => (f.type === "Actor") && f.getFlag(MODULE_ID, "folder"));
  if ( !home ) return;
  // Le creature riviste nascono nella cartella del modulo: all'avvio vanno nel loro capitolo (i mostri del Netherdeep
  // nel 6, gli Alyxian nel 7), una volta per attore.
  const revised = game.actors.filter(a => (a.folder === home) && a.getFlag(MODULE_ID, HOMEBREW_FLAG) && !a.getFlag(MODULE_ID, "filed"));
  if ( revised.length ) {
    const updates = [];
    for ( const a of revised ) updates.push({ _id: a.id, [`flags.${MODULE_ID}.filed`]: true,
      folder: (await chapterFolder(a.getFlag(MODULE_ID, HOMEBREW_FLAG).startsWith("alyxian") ? 7 : 6, "Actor")).id });
    await Actor.implementation.updateDocuments(updates);
  }
  if ( home.getFlag(MODULE_ID, "organized") ) return;
  const named = game.folders.get(NAMED_CREATURES);
  const sources = [named, game.folders.find(f => (f.type === "Actor") && (f.name === "PNG delle scene"))].filter(Boolean);

  // Il capitolo di una scena si legge dalla mappa del modulo o dalla cartella «Capitolo N» del libro.
  const first = new Map([[AGATHE, 1]]);   // la locandiera di J1 non ha token sulle mappe
  for ( const scene of game.scenes ) {
    const chapter = Number((scene.getFlag(MODULE_ID, MAP_FLAG) ?? scene.folder?.name)?.match?.(/^cap(?:itolo )?(\d)/i)?.[1]);
    if ( chapter ) for ( const t of scene.tokens ) first.set(t.actorId, Math.min(chapter, first.get(t.actorId) ?? chapter));
  }
  const moves = [];
  for ( const actor of game.actors.filter(a => sources.includes(a.folder) && first.has(a.id)) ) {
    moves.push({ _id: actor.id, folder: (await chapterFolder(first.get(actor.id), "Actor")).id });
  }
  if ( moves.length ) await Actor.implementation.updateDocuments(moves);

  const rivals = game.folders.get(RIVALS_FOLDER);
  if ( named && (rivals?.folder === named) ) {
    await rivals.update({ folder: null });
    const tiers = RIVAL_TIERS.filter(id => game.folders.get(id)?.folder === named).map(_id => ({ _id, folder: RIVALS_FOLDER }));
    if ( tiers.length ) await Folder.implementation.updateDocuments(tiers);
  }
  const empty = sources.filter(f => !game.actors.some(a => a.folder === f) && !game.folders.some(x => x.folder === f));
  if ( empty.length ) await Folder.implementation.deleteDocuments(empty.map(f => f.id));

  const loose = game.items.filter(i => i.getFlag(MODULE_ID, "ruidium") && !i.folder);
  if ( loose.length ) {
    const folder = (await moduleFolder("Item")).id;
    await Item.implementation.updateDocuments(loose.map(i => ({ _id: i.id, folder })));
  }
  await home.setFlag(MODULE_ID, "organized", true);
  ui.notifications.info("Remix Netherdeep: attori in ordine, ogni PNG con nome è nella cartella del capitolo in cui entra in scena.");
}

/* -------------------------------------------- */
/*  Installazione nel mondo                     */
/* -------------------------------------------- */

const MACROS = [
  ["Ruidium: usa", "01-usa-ruidium.js", "icons/commodities/gems/gem-faceted-rough-red.webp"],
  ["Ruidium: tiro contro la corruzione", "02-tiro-corruzione.js", "icons/magic/unholy/orb-glowing-purple.webp"],
  ["Ruidium: crea l'oggetto", "03-crea-ruidium.js", "icons/commodities/gems/gem-cluster-red.webp"],
  ["Remix: crea un diario", "04-crea-diario.js", "icons/sundries/books/book-red-exclamation.webp"],
  ["Grande finale: lotteria", "06-lotteria-finale.js", "icons/sundries/gaming/gaming-set-chips.webp"],
  ["Occhio di Smeraldo: l'annuncio", "07-annuncio-occhio.js", "icons/commodities/gems/gem-faceted-large-green.webp"],
  ["Visione dell'Apotheon", "09-visione-apotheon.js", "icons/magic/perception/eye-ringed-glow-angry-red.webp"],
  ["Studiosi: dove sono adesso?", "11-studiosi-dove.js", "icons/tools/navigation/map-marked-blue.webp"],
  ["Studiosi: atteggiamenti", "12-studiosi-atteggiamenti.js", "icons/skills/social/diplomacy-handshake.webp"],
  ["Studiosi: il colpo al Gioiello", "13-studiosi-colpo.js", "icons/skills/social/theft-pickpocket-bribery-brown.webp"],
  ["Betrayers' Rise: i rivali", "15-rise-rivali.js", "icons/environment/settlement/temple-night.webp"],
  ["Betrayers' Rise: la traversata", "17-rise-traversata.js", "icons/environment/wilderness/cave-entrance-rocky.webp"],
  ["Cael Morrow: viaggio", "18-cael-viaggio.js", "icons/creatures/fish/fish-marlin-swordfight-blue.webp"],
  ["Cael Morrow: fazioni e allerta", "19-cael-fazioni.js", "icons/tools/navigation/map-chart-tan.webp"],
  ["Fazioni: orologi e contese", "21-fazioni-orologi.js", "icons/magic/time/clock-analog-gray.webp"],
  ["Fazioni: il turno delle fazioni", "22-fazioni-turno.js", "icons/magic/time/day-night-sunset-sunrise.webp"],
  ["Netherdeep: un ricordo", "24-netherdeep-ricordo.js", "icons/magic/perception/silhouette-stealth-shadow.webp"],
  ["Netherdeep: i ricordi visti", "25-netherdeep-ricordi-visti.js", "icons/sundries/documents/document-sealed-brown-red.webp"],
  ["Netherdeep: rivali al finale", "26-netherdeep-rivali.js", "icons/skills/social/intimidation-impressing.webp"],
  ["Netherdeep: epilogo", "27-netherdeep-epilogo.js", "icons/magic/light/explosion-star-glow-silhouette.webp"],
  ["Attiva incontro", "29-attiva-incontro.js", "icons/skills/melee/weapons-crossed-swords-yellow.webp"],
  ["Cael Morrow: crea la scena a punti", "30-crea-scena-cael-morrow.js", "icons/environment/wilderness/wall-ruins.webp"],
  ["Blocca scena", "31-blocca-scena.js", "icons/sundries/misc/lock-steel-blue.webp"],
  ["Sblocca scena", "32-sblocca-scena.js", "icons/sundries/misc/lock-open-yellow.webp"],
  ["Mappe: importa un capitolo", "33-importa-mappe.js", "icons/tools/navigation/map-marked-green.webp"],
  ["Mappe: cambia variante", "34-cambia-variante.js", "icons/magic/time/day-night-sun-moon.webp"],
  ["Mappe: crea i mostri homebrew", "36-mostri-homebrew.js", "icons/creatures/eyes/void-single-black-purple.webp"],
  ["Emerald Grotto: taratura", "37-taratura-grotta.js", "icons/creatures/fish/fish-shark-swimming.webp"]
];

/** Le uniche macro che i giocatori vedono: le altre sono del GM e i loro nomi anticipano la trama. */
const PLAYER_MACROS = new Set(["01-usa-ruidium.js"]);

async function fetchText(path) {
  const response = await fetch(`modules/${MODULE_ID}/${path}`);
  if ( !response.ok ) throw new Error(`${MODULE_ID} | file mancante: ${path}`);
  return response.text();
}

/** Crea (o aggiorna) le macro del modulo in una cartella dedicata e toglie quelle ritirate. Solo il GM attivo. */
async function installMacros() {
  const folder = await moduleFolder("Macro");
  const commands = await Promise.all(MACROS.map(([, file]) => fetchText(`macros/${file}`)));
  const files = new Set(MACROS.map(([, file]) => file));
  const retired = game.macros.filter(m => m.getFlag(MODULE_ID, "file") && !files.has(m.getFlag(MODULE_ID, "file"))).map(m => m.id);
  if ( retired.length ) await Macro.implementation.deleteDocuments(retired);
  const { NONE, OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  for ( const [i, [name, file, img]] of MACROS.entries() ) {
    const command = commands[i];
    const access = PLAYER_MACROS.has(file) ? OBSERVER : NONE;
    const existing = game.macros.find(m => m.getFlag(MODULE_ID, "file") === file);
    if ( existing ) {
      const changes = {};
      if ( existing.command !== command ) changes.command = command;
      if ( existing.name !== name ) changes.name = name;
      if ( existing.img !== img ) changes.img = img;
      // Il default si impone solo quando cambia quello voluto dal modulo (flag access): se poi il GM lo cambia
      // a mano, resta. I permessi dati ai singoli giocatori non si toccano mai.
      if ( existing.getFlag(MODULE_ID, "access") !== access ) {
        changes["ownership.default"] = access;
        changes[`flags.${MODULE_ID}.access`] = access;
      }
      if ( !foundry.utils.isEmpty(changes) ) await existing.update(changes);
      continue;
    }
    await Macro.implementation.create({
      name, img, command, type: "script", folder: folder.id,
      ownership: { default: access },
      flags: { [MODULE_ID]: { file, access } }
    });
  }
}

/**
 * dnd5e copia i sensi dell'attore nel token senza convertirli: 36 m di scurovisione, su una mappa in piedi, diventano 36 ft.
 * Qui i raggi passano nell'unità della scena. Vale solo per i dati preparati: schede e token salvati non cambiano.
 */
function convertTokenSenses() {
  const Token5e = globalThis.dnd5e?.documents?.TokenDocument5e;
  const apply = Token5e?.applySenseOverrides;
  if ( !apply ) return;
  Token5e.applySenseOverrides = function(senses, target) {
    const to = target.parent?.grid?.units;
    const from = senses.units;
    const units = CONFIG.DND5E.movementUnits;
    if ( (from === to) || !units[from] || !units[to] ) return apply.call(this, senses, target);
    const ranges = Object.fromEntries(Object.entries(senses.ranges ?? {}).map(([key, range]) =>
      [key, range ? Math.round(dnd5e.utils.convertLength(range, from, { to, legacy: false }).value * 100) / 100 : range]));
    return apply.call(this, { ranges }, target);
  };
}

Hooks.once("init", () => {
  convertTokenSenses();
  game.settings.register(MODULE_ID, "scholarAttitudes", {
    scope: "world", config: false, type: Object, default: {}
  });
  game.settings.register(MODULE_ID, "caelMorrow", {
    scope: "world", config: false, type: Object, default: {}
  });
  game.settings.register(MODULE_ID, "factionMissions", {
    scope: "world", config: false, type: Object, default: {}
  });
  game.settings.register(MODULE_ID, "netherdeep", {
    scope: "world", config: false, type: Object, default: {}
  });
  game.modules.get(MODULE_ID).api = {
    // Solo ciò che usano le macro e i test.
    corruptionSave, promptRuidium, installMacros, promptFinaleLottery, promptEmeraldAnnouncement,
    promptApotheonVision, scholarsWhereabouts, promptScholarAttitudes, promptHeistPlan, promptRisePlan,
    promptRiseCrossing, createJournal, promptCreateJournal, caelTravel, promptCaelTravel, promptCaelControl,
    factionTurn, promptFactionTurn, promptFactionClocks, apotheonMemory, promptApotheonMemory, checkMemoryOrder,
    promptMemoryState, promptRivalsFinale, promptNetherdeepEpilogue, promptActivateEncounter, createCaelScene,
    lockScene, importMapScenes, promptImportMapScenes, promptMapVariant, importHomebrewActors, tuneGrotto,
    promptTuneGrotto, syncJournals, syncTables, organizeJournals, autoTuneGrotto, autoTuneScenes, prepareChapter1,
    prepareChapter2, prepareChapter3, prepareChapter4, prepareChapter5, prepareChapter6, prepareChapter7, fixTokens, organizeActors, syncPlaylists
  };
});

Hooks.on("activateNote", onActivateNote);

Hooks.once("ready", async () => {
  if ( game.users.activeGM !== game.user ) return;
  try {
    await installMacros();
  } catch(err) {
    console.error(err);
    ui.notifications.error("Remix Netherdeep: non riesco a creare le macro, vedi la console (F12).");
  }
  // Taratura e capitoli si fanno una volta sola e dipendono da quanti sono i personaggi: senza nessuno si aspetta.
  const party = partySize();
  if ( !party ) ui.notifications.info("Remix Netherdeep: assegna i personaggi ai giocatori e ricarica, poi preparo scene e capitoli.");
  for ( const step of [syncJournals, syncTables, organizeJournals, ...(party ? [autoTuneGrotto, autoTuneScenes, ...PREPARE_CHAPTERS, syncPlaylists, organizeActors] : []), fixTokens] ) {
    try {
      await step();
    } catch(err) {
      console.error(err);
      ui.notifications.error("Remix Netherdeep: aggiornamento automatico non riuscito, vedi la console (F12).");
    }
  }
});

// Il livello precedente viaggia nelle opzioni dell'operazione fino all'hook di update.
Hooks.on("preUpdateActiveEffect", (effect, changes, options) => {
  if ( !isExhaustion(effect) || !foundry.utils.hasProperty(changes, "system.level") ) return;
  foundry.utils.setProperty(options, `${MODULE_ID}.previousLevel`, effect.system.level);
});

// Solo il client che ha fatto la modifica tira i danni, così non arrivano doppi.
Hooks.on("updateActiveEffect", (effect, changes, options, userId) => {
  if ( (userId !== game.user.id) || !isExhaustion(effect) ) return;
  const previous = foundry.utils.getProperty(options, `${MODULE_ID}.previousLevel`) ?? options.dnd5e?.originalLevel;
  if ( !Number.isFinite(previous) ) return;
  onExhaustionChange(effect.parent, effect.system.level - previous);
});

Hooks.on("createActiveEffect", (effect, options, userId) => {
  if ( (userId !== game.user.id) || !isExhaustion(effect) ) return;
  onExhaustionChange(effect.parent, effect.system.level ?? 1);
});

Hooks.on("deleteActiveEffect", (effect, options, userId) => {
  if ( (userId !== game.user.id) || !isExhaustion(effect) ) return;
  onExhaustionChange(effect.parent, -(effect.system.level ?? 1));
});
