// Macro (script, GM): tara la scena aperta dell'Emerald Grotto per tre o quattro personaggi di 3° livello: punti ferita e morso
// del token dello squalo lunare, e Irvan fuori dalla grotta. La scheda dello squalo non cambia.
const api = game.modules.get("netherdeep-remix")?.api;
if ( !api ) return ui.notifications.error("Attiva il modulo «Call of the Netherdeep: remix».");
await api.promptTuneGrotto();
