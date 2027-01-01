// Macro (script, GM): crea il diario «Homebrew mappe» con i documenti tradotti del pacchetto di battle map.
// Se il diario esiste già, chiede se aggiornarlo invece di crearne un altro.
const api = game.modules.get("netherdeep-remix")?.api;
if ( !api ) return ui.notifications.error("Attiva il modulo «Call of the Netherdeep: remix».");
await api.createJournal("Homebrew mappe");
