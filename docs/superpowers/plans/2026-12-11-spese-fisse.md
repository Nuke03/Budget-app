# Spese fisse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Abbonamenti, canone e assicurazione si scrivono una volta: escono dal disponibile prima dell'addebito, si registrano da soli il giorno giusto e, se il conto è fuori dal disponibile, la Home chiede di spostare la rata del mese.

**Architecture:** Migrazione 0017: tabelle `spese_fisse` e `spese_fisse_addebiti` (registro unico per voce e data), colonna `spostamenti.spesa_fissa_id`, due funzioni SQL atomiche (`registra_addebito_fisso`, `sposta_per_spesa_fissa`) e `ricomincia_da_zero` aggiornata. Le date e gli importi si calcolano in un modulo puro (`src/lib/calculations/speseFisse.ts`); il database garantisce solo atomicità e "una volta sola". La Home registra gli addebiti dovuti prima delle sue letture, poi il disponibile toglie `riservaSpeseFisse` in `calcolaNumeriDisponibile`, il punto condiviso con il percorso.

**Tech Stack:** Next.js 16.3.3 (leggere `node_modules/next/dist/docs/` prima del codice, vedi AGENTS.md), React 19, TypeScript, Supabase Postgres (RLS, plpgsql), date-fns, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-spese-fisse-design.md`

## Global Constraints

- Migrazione `supabase/migrations/0017_spese_fisse.sql`: idempotente (`if not exists`, `create or replace`, `drop policy if exists`), `begin; … commit;`, rollback commentato in fondo, come la 0015. Fabio la lancia a mano.
- Le funzioni SQL nuove sono `security invoker` con `set search_path = public`; `revoke … from public, anon, authenticated; grant … to authenticated`.
- Ogni scrittura che cambia un saldo è atomica in una funzione SQL. Il client non tocca mai `accounts.saldo_attuale`.
- Date: giorni di calendario Europe/Rome `yyyy-MM-dd` (`oggiRomaISO`, `_casa_oggi()`).
- Frequenze ammesse: 1, 2, 3, 6, 12 mesi. Importi: `> 0` e `< 1000000000`, due decimali.
- Solo spese personali (`household_id` non esiste su queste tabelle); RLS: solo il proprietario.
- Testi in italiano semplice; si dice "spesa fissa", non "abbonamento". Niente parole vietate (`tests/helpers/paroleVietate`).
- Testi fissati dalla spec (copiare uguali): "Aggiungi una spesa fissa"; "Abbonamenti, canone, assicurazione: escono da sole."; "Oggi è uscito {nome} {importo}"; "Oggi sono uscite {n} spese fisse: {totale}"; "Tra {N} mesi arriva {nome} ({importo}): sposta {rata} sul {conto}."; "Usa {importo} anche le prossime volte?"; "{nome} è già registrato ({quando})."; riepilogo "{mensile} al mese, {annuale} l'anno".

## Review Focus

1. **Giorno 29-31.** Una voce del 31 gennaio cade il 28/29 febbraio e torna il 31 marzo, non il 28. Ogni data si calcola dal primo addebito più k volte la frequenza, mai dalla data precedente (test nel Task 1).
2. **Spostamenti di una spesa fissa verso un conto che ha anche un rientro.** Non devono essere contati dal rientro (FIFO di `situazioneRientriConti`), o la stessa somma vale due volte (test nel Task 3).
3. **Due caricamenti insieme (iPhone e computer).** Lo stesso addebito si registra una volta sola e il saldo scende una volta sola (test SQL nel Task 2).
4. **Spesa registrata da sola e poi cancellata con Annulla.** Non torna al caricamento dopo e non compare in "Oggi è uscito" (test SQL nel Task 2, test nel Task 4).
5. **Voce su un conto archiviato o eliminato.** Niente registrazione su un conto archiviato (la funzione SQL lo rifiuta, la Home salta la voce senza errore) e niente riserva; con il conto eliminato (`account_id` null) la spesa si registra senza conto (test nel Task 2 e nel Task 4).

---

### Task 1: Calcoli delle spese fisse

**Files:**
- Create: `src/lib/calculations/speseFisse.ts`
- Test: `tests/speseFisse.test.ts`

**Interfaces:**
- Produces:
  - `type FrequenzaFissa = 1 | 2 | 3 | 6 | 12`, `const FREQUENZE_FISSE: FrequenzaFissa[]`
  - `interface SpesaFissa { id: string; nome: string; importo: number; frequenzaMesi: FrequenzaFissa; primoAddebito: string; importiRate: number[] | null; accountId: string | null; categoriaId: string | null; stato: 'attiva' | 'fermata'; creataIl: string; fermataIl: string | null; modificataIl: string }`. `importiRate`, se c'è, ha `12 / frequenzaMesi` valori: la rata k usa `importiRate[k % n]`.
  - `dataAddebito(voce: Pick<SpesaFissa,'primoAddebito'|'frequenzaMesi'>, k: number): string`
  - `importoAddebito(voce: SpesaFissa, data: string): number`
  - `addebitiDovuti(voce: SpesaFissa, ultimoRegistrato: string | null, oggi: string): { data: string; importo: number }[]`: le date `> max(ultimoRegistrato, giorno prima di modificataIl)`, `>= primoAddebito`, `<= oggi` e, se fermata, `<= fermataIl`.
  - `prossimoAddebito(voce: SpesaFissa, oggi: string): string | null`: la prima data `> oggi` (null se fermata).
  - `ultimoAddebitoPrima(voce: SpesaFissa, oggi: string): string | null`: l'ultima data `<= oggi`.
  - `primoAddebitoMensile(giorno: number, oggi: string): string`: il primo giorno così dopo oggi (oggi escluso), col giorno limitato alla fine del mese.
  - `riservaInDisponibile(voce: SpesaFissa, oggi: string): number`
  - `rataDaSpostare(voce: SpesaFissa, oggi: string, spostatoPrimaDelMese: number, spostatoNelMese: number): number`
  - `riepilogoFisse(voci: SpesaFissa[]): { mensile: number; annuale: number }`, solo le voci attive.

- [ ] **Step 1: Write the failing tests** in `tests/speseFisse.test.ts`:

```ts
const tidal = { id: 't', nome: 'Tidal', importo: 10.99, frequenzaMesi: 1, primoAddebito: '2026-12-05', importiRate: null,
  accountId: 'p', categoriaId: null, stato: 'attiva', creataIl: '2026-11-20', fermataIl: null, modificataIl: '2026-11-20' } as const;
const assic = { ...tidal, id: 'a', nome: 'Assicurazione', importo: 230, frequenzaMesi: 6, primoAddebito: '2027-03-15',
  importiRate: [230, 210], creataIl: '2026-12-11', modificataIl: '2026-12-11' } as const;

it('il 31 resta 31 quando il mese lo ha', () => {
  const v = { primoAddebito: '2027-01-31', frequenzaMesi: 1 as const };
  expect([0, 1, 2].map((k) => dataAddebito(v, k))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
});
it('rate diverse: marzo 230, settembre 210, marzo dopo 230', () => {
  expect(importoAddebito(assic, '2027-03-15')).toBe(230);
  expect(importoAddebito(assic, '2027-09-15')).toBe(210);
  expect(importoAddebito(assic, '2028-03-15')).toBe(230);
});
it('dovuti: recupera i giorni persi, niente prima del primo addebito', () => {
  expect(addebitiDovuti(tidal, null, '2027-02-10').map((a) => a.data)).toEqual(['2026-12-05', '2027-01-05', '2027-02-05']);
  expect(addebitiDovuti(tidal, '2027-01-05', '2027-02-10').map((a) => a.data)).toEqual(['2027-02-05']);
});
it('dovuti: fermata il 10 registra il 5 e basta', () => {
  expect(addebitiDovuti({ ...tidal, stato: 'fermata', fermataIl: '2027-01-10' }, null, '2027-03-01').map((a) => a.data))
    .toEqual(['2026-12-05', '2027-01-05']);
});
it('dovuti: dopo una modifica niente prima del giorno della modifica', () => {
  expect(addebitiDovuti({ ...tidal, modificataIl: '2027-01-20' }, null, '2027-02-10').map((a) => a.data)).toEqual(['2027-02-05']);
});
it('primo addebito mensile: oggi escluso', () => {
  expect(primoAddebitoMensile(11, '2026-12-11')).toBe('2027-01-11');
  expect(primoAddebitoMensile(20, '2026-12-11')).toBe('2026-12-20');
  expect(primoAddebitoMensile(31, '2027-02-01')).toBe('2027-02-28');
});
it('riserva mensile: importo intero', () => expect(riservaInDisponibile(tidal, '2026-12-20')).toBeCloseTo(10.99));
it('riserva semestrale creata a metà: cresce fino al giorno della rata', () => {
  expect(riservaInDisponibile(assic, '2026-12-11')).toBe(0);
  expect(riservaInDisponibile(assic, '2027-02-11')).toBeCloseTo(230 * 2 / 3);
  expect(riservaInDisponibile(assic, '2027-03-14')).toBeCloseTo(230);
});
it('riserva fermata: zero', () => expect(riservaInDisponibile({ ...tidal, stato: 'fermata', fermataIl: '2026-12-01' }, '2026-12-20')).toBe(0));
it('rata da spostare: 230 in 6 mesi, poi meno quanto già spostato', () => {
  const v = { ...assic, primoAddebito: '2027-06-15', importiRate: null };
  expect(rataDaSpostare(v, '2026-12-11', 0, 0)).toBeCloseTo(230 / 6);
  expect(rataDaSpostare(v, '2026-12-20', 0, 38.33)).toBeCloseTo(0, 1);
  expect(rataDaSpostare(v, '2027-06-02', 191.65, 0)).toBeCloseTo(38.35);
});
it('riepilogo: 10,99 al mese e 440 l\'anno di assicurazione', () => {
  const r = riepilogoFisse([tidal, assic]);
  expect(r.annuale).toBeCloseTo(10.99 * 12 + 440);
  expect(r.mensile).toBeCloseTo(r.annuale / 12);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/speseFisse.test.ts`. Expected: FAIL, modulo inesistente.
- [ ] **Step 3: Implement** `src/lib/calculations/speseFisse.ts`. `dataAddebito` usa `addMonths(primo, k * frequenza)` di date-fns, che limita già il giorno alla fine del mese, sempre a partire da `primoAddebito`. La riserva non mensile è lineare in mesi di calendario: `importoProssima * mesiPassati / mesiTotali` (tetto 1). L'inizio è il più tardo fra l'ultimo addebito prima di oggi e `creataIl`; la fine è `prossimoAddebito`. Con `mesiTotali` 0 vale l'importo intero. `rataDaSpostare`: con `residuo = importoProssima - spostatoPrimaDelMese` e `mesi = max(1, differenceInCalendarMonths(prossimo, oggi))`, restituisce `max(0, arrotonda2(residuo / mesi) - spostatoNelMese)`, oppure il residuo intero se l'addebito cade in questo mese.
- [ ] **Step 4: Run** `npx vitest run tests/speseFisse.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(spese-fisse): date, rate e riserve`.

---

### Task 2: Migrazione 0017 e prova SQL

**Files:**
- Create: `supabase/migrations/0017_spese_fisse.sql`
- Create: `supabase/tests/spese_fisse_0017.sql` (stesso schema di `supabase/tests/agevolazioni_0015.sql`: utenti finti, `zz_as`, `rollback`, NOTICE finale "spese_fisse_0017: tutti i controlli OK")

**Interfaces:**
- Produces (database):
  - `spese_fisse(id uuid pk, user_id uuid default auth.uid() → auth.users cascade, nome text 1..60, importo numeric(12,2), frequenza_mesi int in (1,2,3,6,12), primo_addebito date, importi_rate numeric(12,2)[] null with check array_length = 12 / frequenza_mesi and every value > 0, account_id → accounts on delete set null, categoria_id → categories on delete set null, stato text in ('attiva','fermata'), creata_il date, fermata_il date null with check (stato='attiva') = (fermata_il is null), modificata_il date, created_at)`
  - `spese_fisse_addebiti(spesa_fissa_id → spese_fisse cascade, user_id default auth.uid(), data date, importo numeric(12,2), transaction_id → transactions on delete set null, registrato_il date, primary key (spesa_fissa_id, data))`
  - `spostamenti.spesa_fissa_id uuid null → spese_fisse on delete set null`
  - `registra_addebito_fisso(p_voce uuid, p_data date, p_importo numeric) returns uuid`: restituisce l'id del movimento creato, o null se la data era già nel registro (`insert … on conflict do nothing`, poi `if not found return null`). Altrimenti, nella stessa transazione: crea la spesa (`tipo 'expense'`, `descrizione = nome`, `categoria_id`, `account_id`), abbassa il saldo, scrive `transaction_id`. Rifiuta: voce non di chi chiama, `p_data > _casa_oggi()`, `p_data < creata_il`, voce fermata con `p_data > fermata_il`, conto archiviato o della Casa.
  - `sposta_per_spesa_fissa(p_voce uuid, p_da uuid, p_importo numeric, p_data date) returns uuid`: controlla che la voce sia di chi chiama e abbia un conto, chiama `sposta_soldi(p_da, voce.account_id, p_importo, p_data)` e scrive `spesa_fissa_id` sulla riga creata.
  - `promemoria_utente.ultima_spesa_fissa_avvisata text null` (Task 7).
  - `ricomincia_da_zero()`: copia della 0015 più `delete from spese_fisse_addebiti` e `delete from spese_fisse` per `v_me`, nel blocco 2b, prima dei movimenti.

- [ ] **Step 1: Write the SQL test** `supabase/tests/spese_fisse_0017.sql` con questi controlli: (a) RLS: B non vede né scrive le voci e il registro di A; (b) `registra_addebito_fisso` due volte con la stessa data: la seconda restituisce null, c'è un solo movimento e il saldo scende una volta; (c) dopo `elimina_movimento` del movimento creato, la riga del registro resta con `transaction_id` null e una nuova chiamata restituisce null; (d) data futura, data prima di `creata_il`, voce di B, conto archiviato: tutti rifiutati; (e) `sposta_per_spesa_fissa` aggiorna i due saldi e scrive `spesa_fissa_id`; (f) `ricomincia_da_zero` lascia zero voci e zero registro per A e non tocca B.
- [ ] **Step 2: Write the migration** `0017_spese_fisse.sql` secondo il blocco Interfaces, con indice `spese_fisse_user_idx (user_id)` e RLS `for all to authenticated using/with check (user_id = (select auth.uid()))` su entrambe le tabelle.
- [ ] **Step 3: Verify** su un branch Supabase o in locale: lancia la migrazione, poi il test. Expected: NOTICE "spese_fisse_0017: tutti i controlli OK". Se non c'è un database di prova, lo segna e chiede a Fabio di lanciare migrazione e test nel SQL editor: è il passo che fa lui.
- [ ] **Step 4: Commit** `feat(db): migrazione 0017, spese fisse`.

---

### Task 3: Lettura e scrittura

**Files:**
- Create: `src/lib/data/speseFisse.ts`
- Modify: `src/lib/data/spostamenti.ts` (colonna `spesa_fissa_id` in `COLONNE` e nel mapping)
- Modify: `src/lib/calculations/rientri.ts` (`Spostamento` ha `spesaFissaId: string | null`; `situazioneRientriConti` salta gli spostamenti con `spesaFissaId`)
- Test: `tests/data/speseFisse.test.ts`, `tests/rientri.test.ts` (aggiunta)

**Interfaces:**
- Consumes: `SpesaFissa`, `addebitiDovuti` (Task 1); funzioni SQL (Task 2).
- Produces:
  - `getSpeseFisse(supabase): Promise<SpesaFissa[]>`
  - `getUltimiRegistrati(supabase): Promise<Record<string, string>>`: per voce, la data più recente nel registro.
  - `getAddebitiRecenti(supabase, da: string): Promise<{ spesaFissaId: string; data: string; importo: number; transactionId: string }[]>`: solo le righe con movimento.
  - `registraDovuti(supabase, oggi: string): Promise<number>`: legge voci e ultimi registrati, chiama `registra_addebito_fisso` per ogni dovuto in ordine di data, conta quelli creati. Un errore su una voce non ferma le altre: lo scrive in `console.error` e va avanti.
  - `creaSpesaFissa(supabase, input: Omit<SpesaFissa,'id'|'stato'|'fermataIl'|'modificataIl'|'creataIl'>, oggi: string): Promise<string>`
  - `modificaSpesaFissa(supabase, id: string, input: Partial<Pick<SpesaFissa,'nome'|'importo'|'importiRate'|'accountId'|'categoriaId'|'frequenzaMesi'|'primoAddebito'>>, oggi: string): Promise<void>` (scrive `modificata_il = oggi`)
  - `fermaSpesaFissa(supabase, id: string, oggi: string): Promise<void>`: prima `registraDovuti`, poi `stato='fermata', fermata_il=oggi`.
  - `spostaPerSpesaFissa(supabase, input: { spesaFissaId: string; daAccountId: string; importo: number; data: string }): Promise<string>`
  - `getSpostatoFisse(supabase, da: string): Promise<{ spesaFissaId: string; importo: number; data: string }[]>`

- [ ] **Step 1: Write the failing tests.** Supabase finto, come in `tests/data/agevolazioni.test.ts`. `registraDovuti` chiama la rpc una volta per data, nell'ordine giusto, e continua se una voce fallisce. `fermaSpesaFissa` registra prima di fermare. Mapping da snake_case a camelCase, con `importi_rate` e numeri da stringa.
- [ ] **Step 2: Add to `tests/rientri.test.ts`:** `it('uno spostamento di una spesa fissa non conta per il rientro sullo stesso conto')`. Un rientro di 300 verso R e uno spostamento di 38 verso R con `spesaFissaId: 'a'` danno `spostato` 0.
- [ ] **Step 3: Run** `npx vitest run tests/data/speseFisse.test.ts tests/rientri.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** i file del blocco Files.
- [ ] **Step 5: Run** gli stessi test e `npx tsc --noEmit`. Expected: PASS, nessun errore di tipo (aggiorna i punti che creano `Spostamento` nei test esistenti).
- [ ] **Step 6: Commit** `feat(spese-fisse): lettura, scrittura e registrazione`.

---

### Task 4: Disponibile e Home

**Files:**
- Modify: `src/lib/calculations/disponibile.ts` (`computeDisponibileLibero` prende un ultimo parametro `riservaSpeseFisse = 0`)
- Modify: `src/lib/loadHomeData.ts` (`calcolaNumeriDisponibile` riceve `speseFisse: { voci: SpesaFissa[]; spostato: …[] } | null` e restituisce `riservaSpeseFisse` e `fisseDaSpostare`; `riservati` ha `fisse`; `InputProssimaCosa.sposta` sceglie anche la spesa fissa)
- Modify: `src/app/page.tsx` (`await registraDovuti(supabase, oggiRomaISO()).catch(() => {})` prima di `conUtente`. Niente `revalidatePath`: le letture vengono dopo)
- Modify: `src/app/HomeDashboard.tsx` (riga "Oggi è uscito"; `?sposta=fissa-<id>` apre `SpostaFoglio` compilato)
- Modify: `src/app/sposta/SpostaFoglio.tsx` (prop `spesaFissaId?: string`: se c'è, usa l'azione di `spostaPerSpesaFissa`)
- Modify: il foglio del dettaglio del disponibile (dove compare `riservaRientri` in `src/app`): riga "Spese fisse in arrivo"
- Test: `tests/disponibile.test.ts`, `tests/HomeDashboard.test.tsx`, `tests/loadHomeData*.test.ts` (aggiunte)

**Interfaces:**
- Consumes: Task 1 e Task 3.
- Produces:
  - `riservaSpeseFisse(voci: SpesaFissa[], contiNelDisponibile: Set<string>, contiValidi: Set<string>, spostato: { spesaFissaId: string; importo: number; data: string }[], oggi: string): { riserva: number; daSpostare: { voce: SpesaFissa; rata: number; mesi: number }[] }` in `speseFisse.ts`. Voce con conto nel disponibile o senza conto: `riservaInDisponibile`. Voce con conto valido fuori dal disponibile: `rataDaSpostare`, sommata alla riserva e messa in `daSpostare`. Voce con conto archiviato o fuori da `contiValidi`: zero.
  - `HomeData.usciteOggi: { nome: string; importo: number }[]` (da `getAddebitiRecenti` degli ultimi 3 giorni, data `>= oggi - 2`).

- [ ] **Step 1: Write the failing tests.** Il disponibile scende di 10,99 con Tidal sul conto personale. Scende di 38,33 con l'assicurazione su un conto riserva non ancora spostata, e torna su dopo uno spostamento di 38,33 nel mese. Una voce su un conto archiviato non pesa. `prossimaCosa` mostra "Tra 6 mesi arriva Assicurazione (230 €): sposta 38,33 € sul Conto riserva." con href `/?sposta=fissa-a`. La Home mostra "Oggi è uscito Tidal 10,99 €" con una voce e "Oggi sono uscite 2 spese fisse: 25,98 €" con due. Un addebito con movimento cancellato non compare. "Chiudi" toglie la riga (localStorage, come i promemoria rimandati).
- [ ] **Step 2: Run** i test toccati. Expected: FAIL.
- [ ] **Step 3: Implement.** Se le letture delle spese fisse falliscono, la Home va avanti con `speseFisse: null` e riserva 0, come fa con gli spostamenti. Quando esistono sia un rientro sia una spesa fissa da spostare, `sposta` sceglie quella con l'addebito più vicino.
- [ ] **Step 4: Run** `npx vitest run` e `npx tsc --noEmit`. Expected: tutto PASS.
- [ ] **Step 5: Verify in the browser** (`preview_start` dev, accesso di Fabio). Crea una voce di prova, ricarica la Home, controlla disponibile e riga. Poi cancella la voce di prova.
- [ ] **Step 6: Commit** `feat(spese-fisse): disponibile e Home`.

---

### Task 5: Pagina e foglio delle spese fisse

**Files:**
- Create: `src/app/spese-fisse/page.tsx`, `src/app/spese-fisse/SpeseFisseVista.tsx`, `src/app/spese-fisse/SpesaFissaFoglio.tsx`, `src/app/spese-fisse/actions.ts`
- Modify: `src/app/menu/MenuAzioni.tsx` (voce "Aggiungi una spesa fissa" con riga "Abbonamenti, canone, assicurazione: escono da sole.", apre `/spese-fisse?nuova=1`)
- Modify: `src/app/altro/page.tsx` (link "Spese fisse")
- Test: `tests/SpesaFissaFoglio.test.tsx`, `tests/SpeseFisseVista.test.tsx`, `tests/speseFisseActions.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces: azioni `creaSpesaFissaAzione(input)`, `modificaSpesaFissaAzione(id, input)`, `fermaSpesaFissaAzione(id)`. Ognuna valida come `agevolazioni/actions.ts` (nome 1..60 dopo trim, importi con `parseImporto` e limiti, frequenza ammessa, date reali, conto e categoria personali), poi chiama `utenteOLogin` e infine `revalidatePath('/spese-fisse')` e `revalidatePath('/')`.

- [ ] **Step 1: Write the failing tests.**
  - Foglio, caso Tidal: nome, importo e giorno; frequenza "Ogni mese", conto principale e categoria "Abbonamenti" proposti. Salva chiama l'azione con `primoAddebito = primoAddebitoMensile(giorno, oggi)`. Non ci sono più campi di quelli del foglio di una spesa normale, più il giorno.
  - Foglio, frequenza 6 mesi: compaiono "Data del prossimo addebito" e due importi ("1ª rata", "2ª rata"), proposti uguali all'importo.
  - Foglio, data nel passato o importo non valido: messaggio chiaro, nessuna chiamata (controllo nel foglio, non solo sul server: iPhone ignora `min`/`max`).
  - Vista vuota: "Hai un cassetto per un abbonamento? Chiudilo e scrivilo qui."
  - Vista con voci: prossimo addebito per voce, riepilogo "{mensile} al mese, {annuale} l'anno" e la riga didattica con il costo annuo della voce più cara ("Tidal costa 132 € l'anno.").
  - "Ferma" chiede conferma (`ConfermaPesante`) e chiama l'azione.
  - Le azioni rifiutano frequenza 4, importo 0, nome vuoto e `importiRate` di lunghezza sbagliata.
- [ ] **Step 2: Run** i nuovi test. Expected: FAIL.
- [ ] **Step 3: Implement** la pagina: `page.tsx` chiama `registraDovuti` prima delle letture, come la Home. Stile di DESIGN.md e dei fogli esistenti (`FoglioInferiore`, `Campo`, `CLASSE_CAMPO`, `CLASSE_PRIMARIO`, `SceltePill` per la frequenza).
- [ ] **Step 4: Run** `npx vitest run` e `npx eslint src/app/spese-fisse`. Expected: PASS.
- [ ] **Step 5: Verify in the browser:** crea Tidal e un'assicurazione a due rate, ferma Tidal, poi cancella le voci di prova.
- [ ] **Step 6: Commit** `feat(spese-fisse): la pagina e il foglio`.

---

### Task 6: Storico, Modifica e doppioni

**Files:**
- Modify: `src/lib/data/transactions.ts` (il movimento sa se viene da una spesa fissa: `spesaFissaId: string | null`, letto dal registro)
- Modify: `src/app/history/page.tsx` e la riga dello storico (segno "fissa")
- Modify: il foglio di modifica del movimento usato da `history/page.tsx`: dopo un salvataggio con importo diverso dalla voce, la domanda "Usa {importo} anche le prossime volte?" con "Sì" e "No". "Sì" chiama `modificaSpesaFissaAzione`: con `importiRate` cambia solo quella rata, se no `importo`.
- Modify: `src/app/add/AddTransactionForm.tsx` (avviso "{nome} è già registrato ({quando})." se lo stesso conto e lo stesso importo hanno una spesa fissa registrata da sola nei 3 giorni prima. Il salvataggio resta possibile)
- Test: `tests/HistoryPage*.test.tsx`, `tests/AddTransactionForm.test.tsx` (aggiunte)

**Interfaces:**
- Consumes: `getAddebitiRecenti` (Task 3), `modificaSpesaFissaAzione` (Task 5).

- [ ] **Step 1: Write the failing tests.** Segno "fissa" sulla riga. Domanda dopo una modifica di importo, e nessuna domanda se l'importo non cambia. "Sì" su una voce a rate cambia solo la rata giusta. L'avviso doppione compare con stesso conto e stesso importo entro 3 giorni, e non compare con un conto diverso o un movimento cancellato.
- [ ] **Step 2: Run** i test. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(spese-fisse): storico, modifica e doppioni`.

---

### Task 7: Notifica dello spostamento

**Files:**
- Modify: `src/lib/calculations/supporto/notifiche.ts` (`TipoNotifica` aggiunge `'fissa'`; `StatoPersona.fissaDaSpostare: { marcatore: string; testo: string } | null` e `ultimaSpesaFissaAvvisata: string | null`)
- Modify: `src/lib/data/statoNotifiche.ts` (legge con il client admin voci, spostamenti e conti di chi ha le notifiche, poi calcola con `riservaSpeseFisse`)
- Modify: `src/app/api/promemoria/route.ts` (`aggiornamentoDopoInvio`: per `'fissa'` scrive `ultima_spesa_fissa_avvisata`)
- Test: `tests/notifiche.test.ts` (aggiunte)

**Interfaces:**
- Consumes: `riservaSpeseFisse` (Task 4).
- Produces: marcatore `"{voceId}:{yyyy-MM}"`: al massimo una notifica per voce e mese, il primo giorno in cui c'è da spostare.

- [ ] **Step 1: Write the failing tests.** Con una rata da spostare e un marcatore diverso: notifica "fissa" con testo "Tra 6 mesi arriva Assicurazione (230 €): sposta 38,33 € sul Conto riserva." e url `/?sposta=fissa-a`. Con il marcatore del mese: nessuna. Il limite di sempre vale ancora (una al giorno, `ultimaNotificaIl === oggi` → nessuna). La priorità viene dopo scadenze P.IVA e versamento della Casa, prima del promemoria spese.
- [ ] **Step 2: Run** i test. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(spese-fisse): la notifica dello spostamento`.

---

### Task 8: Documenti

**Files:**
- Modify: `PRODUCT.md` (Operating Context: un paragrafo su Spese fisse come quello di Rimetti a rate)
- Modify: `docs/ROADMAP.md` (stato, migrazione 0017 da lanciare, test SQL, prova dal vivo: Tidal sul personale, assicurazione sul conto riserva)

- [ ] **Step 1: Write** i due paragrafi.
- [ ] **Step 2: Run** `npx vitest run`, `npx tsc --noEmit`, `npx eslint .`. Expected: tutto pulito.
- [ ] **Step 3: Commit** `docs(spese-fisse): prodotto e roadmap`.
