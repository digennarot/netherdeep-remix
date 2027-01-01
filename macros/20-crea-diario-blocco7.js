// Macro (script, GM): crea il diario «Remix: blocco 7» (Cael Morrow) e le tabelle degli incontri e delle tracce.
// Se il diario esiste già, chiede se aggiornarlo invece di crearne un altro.
const api = game.modules.get("netherdeep-remix")?.api;
if ( !api ) return ui.notifications.error("Attiva il modulo «Call of the Netherdeep: remix».");
await api.createJournal("Remix: blocco 7");
