// Macro (script, GM): crea uno dei diari del remix, scelto da un elenco, con le pagine HTML del modulo.
// Se il diario esiste già, chiede se aggiornarlo invece di crearne un altro.
const api = game.modules.get("netherdeep-remix")?.api;
if ( !api ) return ui.notifications.error("Attiva il modulo «Call of the Netherdeep: remix».");
await api.promptCreateJournal();
