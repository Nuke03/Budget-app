# Spese fisse

Data: 11 dicembre 2026. Stato: approvata da Fabio l'11 dicembre 2026. Revisione di un costruttore fatta.

## Perché

Feedback di Fabio dopo la prova (11 dicembre 2026):

- "Per le spese come Tidal o Iliad i cassetti non vanno bene."
- "Anche come canone bancario non vanno bene, serve un sistema migliore."
- "Assicurazione: ho gli importi dei pagamenti ogni 6 mesi."
- "L'app mi deve avvisare e mi deve dire: guarda che qua tra 6 mesi arriva l'assicurazione, sposta su conto riserva tot."

Un cassetto serve a mettere da parte prima una spesa futura. Ha un solo importo, una scadenza e una frequenza, e ogni spesa va collegata a mano. Gli abbonamenti e il canone escono da soli dal conto ogni mese: non c'è niente da accumulare. Il lavoro vero è registrarli ogni volta. Se ci si dimentica, il saldo dell'app non è più quello della banca e il disponibile mente. L'assicurazione ha due rate l'anno con importi diversi, che un cassetto non sa scrivere.

La regola del prodotto è "deve essere di supporto, non un lavoro". Una spesa fissa si scrive una volta e poi va da sola.

Il valore educativo: le spese piccole e ripetute pesano più di quanto sembra. Una spesa da 10,99 € al mese costa 132 € l'anno. L'app lo mostra con i numeri di chi la usa.

## Approcci considerati

- **A. Una sezione nuova "Spese fisse" (scelta da Fabio l'11 dicembre).** Ogni voce si scrive una volta. L'importo esce dal disponibile prima dell'addebito e il giorno dell'addebito l'app registra la spesa da sola. Le voci con importi diversi per rata li hanno scritti uno per uno. Costa una tabella e una pagina nuove, ma il foglio dei cassetti non cambia.
- **B. Un'opzione "si paga da sola" nei cassetti.** Meno codice nuovo. Però il foglio del cassetto, che ha già molte scelte, diventa ancora più complicato, ed è proprio quello che non va.
- **C. Solo un promemoria il giorno dell'addebito ("È uscito Tidal 10,99 €?").** Più sicuro se un abbonamento viene disdetto senza dirlo all'app, ma resta un tocco al mese per ogni voce. Lavoro, non supporto.

## Obiettivi

1. Si crea una spesa fissa con nome, importo, ogni quanti mesi, giorno dell'addebito, conto e categoria. Per Tidal bastano nome, importo e giorno: gli altri campi hanno un valore proposto.
2. Le voci con più rate l'anno di importo diverso (l'assicurazione) hanno un importo per ogni rata.
3. L'importo della prossima uscita esce dal disponibile prima dell'addebito:
   - voce mensile: tutto l'importo, dal giorno dopo l'addebito precedente;
   - voce ogni 2 mesi o più: un po' al mese, come un cassetto dilazionato, fino all'importo pieno il giorno dell'addebito.
4. Il giorno dell'addebito l'app registra la spesa da sola: conto, categoria, data dell'addebito, descrizione uguale al nome. Il saldo del conto scende come per ogni spesa.
5. Nella Home compare "Oggi è uscito Tidal 10,99 €" con "Modifica", per correggere l'importo se era diverso (capita col canone). La riga resta finché non la si tocca o la si chiude, al massimo 3 giorni.
6. Una pagina "Spese fisse" elenca le voci con il prossimo addebito e un riepilogo: "32 € al mese, 384 € l'anno". La riga didattica dice quanto costano in un anno.
7. "Ferma" su una voce (abbonamento disdetto) ferma le registrazioni future e quello che stava mettendo da parte. Le spese già registrate restano.
8. Ogni voce ha il suo conto, scelto da chi la crea ("dipende": l'assicurazione esce dal conto riserva, Tidal dal conto personale). Il conto decide come si mette da parte:
   - **conto che conta nel disponibile** (il personale): la riserva resta dentro l'app, il disponibile scende come detto al punto 3;
   - **conto fuori dal disponibile** (un conto riserva o risparmio, un conto vero in banca): ogni mese la Home dice "Tra 6 mesi arriva l'assicurazione (230 €): sposta 38 € sul Conto riserva." Con "Fatto, li ho spostati" i due saldi si aggiornano (stesso meccanismo di "Sposta tra i tuoi conti" e dei rientri verso un conto). Finché la rata del mese non è spostata, resta fuori dal disponibile. Il giorno dell'addebito la spesa si registra su quel conto.
   - La rata del mese è quello che manca all'importo diviso i mesi che restano fino all'addebito. Per una voce mensile su un conto fuori dal disponibile è l'importo intero.
   - Avviso (scelta di Claude, Fabio non l'ha decisa): la riga nella Home tutto il mese, più una sola notifica sul telefono il primo giorno in cui c'è da spostare, dentro il limite di sempre (una al giorno, mai di notte).
9. Se si registra a mano una spesa con lo stesso importo di una spesa fissa registrata da sola negli ultimi 3 giorni, il foglio dice "Tidal è già registrato (oggi)." La spesa si può salvare lo stesso.

## Cosa non si fa

- Niente spese fisse di Casa: le bollette ricorrenti della Casa sono già nel piano della quota. Se servono, arrivano dopo.
- Niente collegamento con la banca né riconoscimento automatico degli addebiti.
- Niente stima di un importo che cambia: si usa l'importo scritto e lo si corregge con "Modifica". Se una correzione è diversa dall'importo della voce, il foglio di Modifica chiede se aggiornare anche le prossime ("Usa 12,40 € anche le prossime volte?").
- Nessuna notifica sul telefono oltre a quella dello spostamento (punto 8).
- I cassetti esistenti non si convertono da soli. Chi ha creato un cassetto per Tidal lo chiude a mano. La pagina Spese fisse, quando è vuota, lo suggerisce in una riga.

## Cosa non deve succedere (anti-obiettivi)

- La stessa uscita registrata due volte, né dall'app (due caricamenti in parallelo, due dispositivi) né dopo che l'utente ha cancellato la spesa con "Annulla". Una spesa cancellata non torna.
- Un addebito "registrato" senza che il saldo del conto scenda, o il contrario.
- Il disponibile che conta due volte la stessa uscita: prima riservata e poi anche spesa.
- Un foglio di creazione con più campi di quello di una spesa normale per il caso semplice (Tidal).

## Vincoli

- Stack attuale: Next.js 16 (leggere `node_modules/next/dist/docs/` prima del codice, come dice AGENTS.md), Supabase con RLS, migrazioni SQL lanciate a mano da Fabio. Questa è la 0017.
- Supabase gratuito: niente lavori pianificati nel database. Esistono due cron Vercel (`/api/keep-alive` alle 6, `/api/promemoria` alle 16), ma senza la sessione dell'utente.
- Le scritture che cambiano un saldo passano da una funzione SQL atomica (vedi `crea_movimento` nella 0010): movimento e saldo insieme o niente.
- "Ricomincia da zero" (`ricomincia_da_zero`, ultima versione nella 0015) deve cancellare anche le spese fisse e il loro registro.
- Le spese fisse sono personali e la RLS le mostra solo al proprietario.
- Testi in italiano semplice, come il resto dell'app. "Spesa fissa", non "abbonamento" (il canone non è un abbonamento).

## Come funziona (decisioni prese)

### I dati

- Tabella `spese_fisse` (personale): nome, conto (facoltativo), categoria (facoltativa), ogni quanti mesi (1, 2, 3, 6, 12), data del primo addebito, importo, stato (attiva o fermata) con data. Per le voci a rate diverse, un importo per ogni rata del ciclo annuale. La forma esatta (colonna jsonb o tabella figlia) la decide chi costruisce.
- Un registro degli addebiti: una riga per voce e data di addebito, con il movimento creato. È unico per (voce, data). Se il movimento viene cancellato, la riga resta senza movimento, così l'addebito non si registra di nuovo.

### La registrazione da sola

- Non serve un cron. Quando la Home (o la pagina Spese fisse) si carica, il server chiama una funzione SQL che registra tutti gli addebiti dovuti e non ancora nel registro: dalla creazione della voce (o dal suo ultimo addebito registrato) fino a oggi, ora di Roma. Ogni addebito usa la sua data vera, anche se lo si registra giorni dopo.
- La funzione è idempotente grazie al vincolo unico del registro. Due caricamenti insieme non creano doppi.
- La prima volta non si registra niente prima della data di creazione della voce: chi crea Tidal il 20 con addebito il 5 non si trova una spesa del 5 già passato.
- Un giorno che non c'è nel mese (31 a febbraio) diventa l'ultimo giorno del mese, come fanno già i cassetti (`spostaMesi` in `accantonato.ts`).

### Il disponibile

- Si aggiunge un termine `riservaSpeseFisse` a `computeDisponibileLibero`, come gli altri riservati.
- Conta solo le voci attive il cui conto conta nel disponibile (o senza conto).
- Il giorno dell'addebito la spesa è registrata, quindi per quella uscita la riserva torna a zero e riparte per la successiva. Così non si conta due volte.
- Una voce non mensile creata a metà ciclo mette da parte solo il resto, diviso sui mesi che mancano, come fa `accantonaDa` per i cassetti.

### Dove si vede

- Menu del +: nuova voce "Aggiungi una spesa fissa", con la riga "Abbonamenti, canone, assicurazione: escono da sole."
- Pagina `/spese-fisse`, raggiungibile anche da "Altro": elenco, riepilogo mese/anno, "Ferma", modifica.
- Home: la riga "Oggi è uscito …" dell'obiettivo 5. Se in un giorno escono più voci, una riga sola: "Oggi sono uscite 2 spese fisse: 25,98 €".
- Storico: le spese registrate da sole sono spese normali, con un piccolo segno "fissa".
- Il dettaglio del disponibile mostra la riga "Spese fisse in arrivo".

### Decisioni prese da Claude dopo la revisione (Fabio può cambiarle)

- **Quando si registra.** La pagina della Home (e quella delle Spese fisse) chiama la funzione di registrazione e la aspetta prima delle sue letture. Saldo e disponibile sono già giusti al primo caricamento. Non serve `revalidatePath`: le letture vengono dopo, nella stessa richiesta.
- **"Annulla" su una spesa registrata da sola.** Il registro punta al movimento con `on delete set null`: la riga resta senza movimento e l'addebito non torna. La riga "Oggi è uscito" e l'avviso "già registrato" ignorano le righe senza movimento. `ricomincia_da_zero` cancella registro e voci prima dei movimenti.
- **"Ferma".** Prima registra gli addebiti già dovuti fino al giorno della fermata, perché quei soldi sono già usciti dalla banca. Poi niente più. Non c'è "Riattiva": per un abbonamento ripreso si crea una voce nuova.
- **Modifiche a una voce attiva.** Valgono solo per il futuro: dopo una modifica non si registra mai niente prima del giorno della modifica né prima dell'ultimo addebito registrato. "Usa 12,40 € anche le prossime volte?" cambia l'importo della voce. In una voce a rate cambia solo quella rata, anche negli anni dopo.
- **Prima data.** Per una voce mensile il foglio chiede solo il giorno: il primo addebito è il primo giorno così dopo oggi. Per una voce ogni 2 mesi o più il foglio chiede la data del prossimo addebito e l'importo di ogni rata. La rata k cade alla prima data più k volte la frequenza.
- **Riserva di una voce mensile.** Tutto l'importo, dalla creazione fino al primo addebito, poi dal giorno dopo ogni addebito fino al successivo.
- **"Stesso importo" (obiettivo 9).** Stesso conto e stesso importo, entro 3 giorni da una spesa registrata da sola.
- **Le spese registrate da sole** sono spese normali: contano nelle categorie e nei confronti col mese solito, `stima` è falso e non sono collegate a nessun cassetto.

## Lasciato a chi costruisce

- Forma esatta delle tabelle e nome della funzione SQL.
- Formula della riserva a tempo per le voci non mensili, riusando `accantonato.ts` dove si può.
- Valori proposti del foglio (conto principale, categoria "Abbonamenti" se c'è, mensile).
- Aspetto della pagina e del foglio, nello stile di DESIGN.md.
- Test: unità per riserva e date, test SQL per idempotenza, "Annulla" e `ricomincia_da_zero`.
