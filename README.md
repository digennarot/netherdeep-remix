# Call of the Netherdeep: remix

Modulo per Foundry VTT v14 (sistema dnd5e 6+) che porta nel gioco il remix di *Call of the Netherdeep* proposto da Justin Alexander (The Alexandrian), con diari in italiano, tabelle e macro.

## Installazione

In Foundry: **Moduli aggiuntivi → Installa modulo**, incolla questo URL nel campo «URL del manifest»:

```
https://github.com/digennarot/netherdeep-remix/releases/latest/download/module.json
```

Attiva il modulo nel mondo. Al primo avvio il GM trova le macro nella cartella «Remix Netherdeep»: la macro «Remix: crea un diario» genera i diari e le tabelle del blocco che scegli. Da lì in poi, a ogni avvio i diari già creati ricevono da soli i testi e le pagine nuove del modulo e perdono quelle ritirate (le pagine e le tabelle modificate a mano non si toccano: se restano indietro rispetto a un testo nuovo del modulo, il GM riceve un avviso in chat, una volta per testo), lo stesso vale per le tabelle casuali, e l'Emerald Grotto, il Betrayers' Rise, le strade di Ank'Harel, Cael Morrow, il Netherdeep e il Cuore della Disperazione vengono tarati una volta per quattro personaggi. Taratura e preparazione dei capitoli aspettano che ci sia almeno un personaggio assegnato a un giocatore: assegna prima tutti i personaggi, perché contano quanti sono. La grotta si adatta anche a tre, e per il capitolo 1 il modulo prepara token e pin sulla battle map, PNG, oggetti e (se Ember è installato, anche in un secondo momento) una playlist. Una volta sola mette in ordine anche gli attori: ogni PNG con nome nella cartella `CapN_REMIX` del capitolo in cui entra in scena, le creature riviste nei capitoli 6 e 7, i rivali in una cartella in cima, nel bestiario «Creature» solo le schede generiche. Una volta per attore corregge anche i token di partenza: la taglia dei PNG grandi rimasti 1×1, i rivali neutrali invece che ostili, il volto dei PNG del festival. Lo stesso vale per il viaggio e la stazione del capitolo 2, per Bazzoxan e il Betrayers' Rise del capitolo 3, per i quartieri di Ank'Harel del capitolo 4, per Cael Morrow nel capitolo 5, per il Netherdeep con i suoi ricordi nel capitolo 6 e per il Cuore della Disperazione nel capitolo 7.

I diari vengono messi in ordine una volta sola: quello del remix in cima al suo capitolo, appendici, tesori e dispense in «Riferimenti». Quando ci sono tutti i diari del modulo nasce anche la «Guida del DM», con una pagina per capitolo. Ciò che hai già spostato o rinominato resta com'è.

## Contenuto

1. Elementi di campagna: rivali, rivelazioni, storia di Alyxian, corruzione e metamagia del ruidium
2. Jigow e il Festival del Merito
3. Grotta di Smeraldo e lotteria finale
4. Strada per Bazzoxan e visione dell'Apotheon
5. Studiosi di Ank'Harel
6. Betrayers' Rise
7. Cael Morrow come mappa a punti subacquea
8. Missioni di fazione con orologi
9. Netherdeep: ricordi fuori ordine, rivali al finale, epiloghi

## Limiti

I diari, la taratura delle scene e alcune macro riconoscono pagine, attori, tabelle e scene dell'avventura dai loro id, che vengono da una precisa importazione (convertita da Roll20). Con un'altra copia dell'avventura i testi e le macro restano utilizzabili, ma molti collegamenti verso il libro non si aprono e la taratura automatica non fa niente.

La macro «Mappe: importa un capitolo» legge cataloghi preparati con uno script (`mappack.py`) che non è incluso: senza quei file avvisa e non crea scene. Se reimporti un capitolo già preparato, il modulo lo prepara di nuovo: tornano porte e pin, ma anche token, PNG, oggetti e playlist del modulo che avevi cancellato. Se la mappa principale del capitolo è bloccata, sbloccala prima: altrimenti il reimport si ferma senza toccare niente.

Serve l'avventura ufficiale *Critical Role: Call of the Netherdeep* (Wizards of the Coast); il modulo non la sostituisce.
