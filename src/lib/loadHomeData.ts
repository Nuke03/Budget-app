import type { SupabaseClient } from '@supabase/supabase-js';
import { format } from 'date-fns';
import { getAccounts } from '@/lib/data/accounts';
import { getCategories } from '@/lib/data/categories';
import { getOpenGoals } from '@/lib/data/goals';
import { getLastIncomeDate, getTransactions, haMovimentiPersonali } from '@/lib/data/transactions';
import { getSpecoCollegatoPerObiettivi } from '@/lib/data/goalSpending';
import { getConfermePerObiettivi, type ConfermeObiettivo } from '@/lib/data/goalVersamenti';
import { leggiRientriESpostamenti } from '@/lib/data/rientriLetti';
import { getAddebitiRecenti, getSpeseFisse, getSpostatoFisse } from '@/lib/data/speseFisse';
import {
  riservaSpeseFisse,
  ultimoAddebitoPrima,
  type SpesaFissa,
} from '@/lib/calculations/speseFisse';
import {
  maturatoPerCassetto,
  rientriEffettivi,
  contiDestinazioneRientri,
  type Rientro,
  type SituazioneRientroConto,
} from '@/lib/calculations/rientri';
import { PERSONALE, casa as scopeCasa } from '@/lib/data/scope';
import { getRientri } from '@/lib/data/rientri';
import { spesoDaRientrare } from '@/lib/calculations/rientri';
import { computeDisponibileLibero, riservatoObiettivi } from '@/lib/calculations/disponibile';
import { computeMargineGiornaliero } from '@/lib/calculations/margine';
import {
  fineMese,
  homeConStipendio,
  propostaStipendio,
  revisioneStipendio,
  speseDelMese,
} from '@/lib/calculations/stipendio';
import { anniScadenzeHome, casaDelMese, finestraIncassi, inizioLetturaIncassi, inizioMesiFa, speseUltimiMesi } from '@/lib/pivaHome';
import { stimaDataTarget } from '@/lib/calculations/stimaDataTarget';
import { anticipoVersamento, rinvioVersamento } from '@/lib/calculations/casa/riservoVersamento';
import { accantonatoObiettivo } from '@/lib/calculations/accantonato';
import { leggiSpostatoCassetti } from '@/lib/data/spostamenti';
import { conSuConto, daSpostareCassetto, riservatoObiettivo, type SpostatoCassetto } from '@/lib/calculations/cassettiSuConto';
import { schedeSposta, spostaPerConto, type SpostaConto } from '@/lib/calculations/spostaSulConto';
import { leggiPromemoriaUtenteCompleto } from '@/lib/data/notifiche';
import { euroInFrase, formatEuro } from '@/lib/format';
import { GIORNI_DOPPIONE, giorniPrima, oggiRomaData, oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { calcolaAndamento, type Andamento } from '@/lib/calculations/supporto/andamento';
import { scegliConsiglio, obiettiviCorti, type Consiglio } from '@/lib/calculations/supporto/consiglio';
import { periodoDaRecuperare } from '@/lib/calculations/supporto/notifiche';
import {
  righeLibretto,
  prossimaCosa,
  promemoriaDaCasa,
  promemoriaPiva,
  promemoriaVersamento,
  type RigaLibretto,
  type Prossimo,
  type InputProssimaCosa,
} from '@/lib/calculations/supporto/home';
import { creaCategorieIniziali, leggiListaAttesa, leggiPercorso } from '@/lib/data/percorso';
import { statoPrimiPassi, type PrimiPassi } from '@/lib/calculations/percorso/passi';
import { lezioneDelGiorno } from '@/lib/calculations/percorso/regole';
import type { ArgomentoId, PercorsoUtente, StatiLezioni, VoceAttesa } from '@/lib/percorso/tipi';
import { getMyHousehold } from '@/lib/data/households';
import { getSituazioneConApertura, getStatiVoci } from '@/lib/data/agevolazioni';
import { mesiPromemoriaAgevolazioni, promemoriaAgevolazioni } from '@/lib/agevolazioni/regole';
import { getPivaSettings } from '@/lib/data/pivaSettings';
import { assicuraScadenze, getAccantonamenti, getFatture, getQuoteScartate, getScadenze } from '@/lib/data/piva';
import { scadenzeDaCreare, type DatiScadenzaVaso } from '@/lib/calculations/pivaScadenze';
import {
  computeAliquotaSostitutiva,
  computePercentualeIncasso,
  quoteInSospeso,
  totaleInSospeso,
  type QuotaInSospeso,
} from '@/lib/calculations/piva';
import { loadCasaAggiunta, type CasaAggiunta } from '@/lib/loadCasaData';
import { loadCasaStato, type CasaStato } from '@/lib/loadCasaStato';
import type { Account, BudgetGoal, Category, PivaAccantonamento, PivaFattura, PivaScadenza, PivaSettings, Transaction } from '@/lib/types';

// Le due parti si leggono a parte: se manca lo stato, la casa esiste ma il disponibile
// personale non tiene conto della quota (la home lo dice).
export interface CasaPerHome {
  aggiunta: CasaAggiunta | null;
  stato: CasaStato | null;
}

// Lo stipendio fisso della P.IVA visto dalla home: quanto ne resta questo mese e quanti mesi copre il cuscinetto.
export interface StipendioHome {
  stipendio: number;
  rimasto: number;
  cuscinetto: number;
  mesiCoperti: number;
  // Se le spese hanno superato lo stipendio: la frase con l'eccedenza (la stessa dell'hub P.IVA).
  frase: string | null;
}

// La P.IVA guidata vista dalla home: dove vanno le tasse, quanto mettere da parte, quali quote
// aspettano ancora di essere spostate.
export interface PivaHome {
  contoTasseId: string;
  categoriaFatturatoId: string;
  percentuale: number;
  inSospeso: QuotaInSospeso[];
  stipendio: StipendioHome | null;
  // Le scadenze dell'anno corrente (e dell'anno dopo, da metà dicembre); vuote se non si leggono (la home si apre lo stesso).
  scadenze: PivaScadenza[];
  // Le fatture dell'utente; vuote se non si leggono (la home si apre lo stesso).
  fatture: PivaFattura[];
  // Quello che serve per il pezzo in più di un incasso verso la prossima scadenza; null se una lettura manca.
  scadenzaVaso?: DatiScadenzaVaso | null;
}

// La voce in attesa da rivedere più vecchia, già scritta per il "Da fare" della home.
function voceDaRivedere(voci: VoceAttesa[], oggi: string): { testo: string; href: string } | null {
  const scadute = voci.filter((v) => v.stato === 'in_attesa' && v.rivediIl <= oggi);
  scadute.sort((a, b) => a.rivediIl.localeCompare(b.rivediIl));
  const v = scadute[0];
  return v ? { testo: `Ci ripensi? ${v.nome}, ${formatEuro(v.importo)}`, href: '/impara/attesa' } : null;
}

// I soldi da spostare su un conto risparmio, già scritti per il "Da fare" della home.
// Senza il conto (eliminato o archiviato) non si propone nulla.
// Un rientro maturato è già dovuto: passa prima. Poi una scheda per conto (cassetti e spese fisse insieme: un
// bonifico solo), dalla voce più vicina.
function cosaSpostare(
  situazioni: SituazioneRientroConto[],
  accounts: Account[],
  gruppi: SpostaConto[] = [],
  oggi = ''
): { testo: string; href: string }[] {
  const rientri = situazioni.flatMap((s) => {
    const conto = s.daSpostare > 0 ? accounts.find((a) => a.id === s.rientro.accountId) : undefined;
    return conto ? [{ testo: `Sposta ${euroInFrase(s.daSpostare)} sul ${conto.nome}.`, href: `/?sposta=${s.rientro.id}` }] : [];
  });
  return [...rientri, ...schedeSposta(gruppi, oggi).map(({ testo, href }) => ({ testo, href }))];
}

export type FissaDaSpostare = { voce: SpesaFissa; rata: number; mesi: number };
export interface SpeseFisseLette {
  voci: SpesaFissa[];
  spostato: { spesaFissaId: string; importo: number; data: string }[];
}

// Le spese fisse con quanto è già stato spostato per loro. Non lancia mai: se non si leggono, null
// (la Home va avanti senza riserva, come per gli spostamenti dei rientri).
export async function leggiSpeseFisse(supabase: SupabaseClient, oggi: string): Promise<SpeseFisseLette | null> {
  try {
    const voci = await getSpeseFisse(supabase);
    if (voci.length === 0) return { voci, spostato: [] };
    const da = voci
      .map((v) => ultimoAddebitoPrima(v, oggi) ?? v.creataIl)
      .reduce((min, d) => (d < min ? d : min));
    return { voci, spostato: await getSpostatoFisse(supabase, da) };
  } catch {
    return null;
  }
}

export interface HomeData {
  disponibileLibero: number;
  // Il disponibile prima dell'adattamento allo stipendio, e i quattro riservati che lo compongono.
  disponibileReale: number;
  riservati: { obiettivi: number; casa: number; debiti: number; tasse: number; fisse: number };
  // Le somme dei rientri verso i conti risparmio non ancora spostate: tolte dal disponibile.
  riservaRientri: number;
  // Le spese fisse su un conto fuori dal disponibile che aspettano la rata di questo mese (già tolta dal disponibile).
  fisseDaSpostare: { voceId: string; nome: string; accountId: string; rata: number }[];
  // Per ogni conto fuori dal disponibile, quello che cassetti e spese fisse chiedono di spostarci: un bonifico solo.
  spostaConti: SpostaConto[];
  // Le spese fisse uscite da sola negli ultimi giorni, col loro movimento ancora in piedi.
  usciteOggi: { nome: string; importo: number; transactionId: string }[];
  // Gli stessi addebiti col conto della voce e la data: il modulo di aggiunta li confronta per avvisare di un doppione.
  fisseRegistrate: { nome: string; accountId: string | null; importo: number; data: string }[];
  // I rientri verso i conti con quanto è maturato, spostato e resta da spostare (vuoti se non si leggono).
  rientriConti: SituazioneRientroConto[];
  // I rientri personali (tutti), per le righe di Cassetti e Conti; vuoti se non si leggono.
  rientri: Rientro[];
  margineGiornaliero: number;
  dataTarget: Date;
  accounts: Account[];
  categories: Category[];
  // `versatoNellaFinestra` e `confermatoMese`: i versamenti confermati con "Ho messo da parte" (null/0 = nessuno).
  // `riservato`: quanto il cassetto toglie dal disponibile (per un cassetto su un conto, solo la parte da spostare).
  goals: (BudgetGoal & {
    accantonato: number;
    riservato: number;
    versatoNellaFinestra: number | null;
    confermatoMese: number;
    suConto: { accountId: string; spostato: number } | null;
  })[];
  casa: CasaPerHome | null;
  // null: P.IVA non attiva o guida non completata.
  piva: PivaHome | null;
  // La P.IVA è attiva (o potrebbe esserlo) ma non si legge: il disponibile non conta le tasse, e la Home lo dice.
  pivaNonLetta: boolean;
  righe: RigaLibretto[];
  // Le transazioni dei 3 mesi già lette per la Home: da qui si indovina la categoria di una nuova spesa.
  storico: Pick<Transaction, 'descrizione' | 'categoriaId' | 'data' | 'tipo'>[];
  andamento: Andamento;
  consiglio: Consiglio;
  prossimo: Prossimo | null;
  // Gli stessi dati da cui è nato `prossimo`, per ricalcolarlo nel browser senza i promemoria rimandati sul telefono.
  prossimoDati: InputProssimaCosa;
  // I giorni senza niente di segnato (la pagina "in pari"); null se si è in pari.
  inPari: { dal: string; al: string } | null;
  // null: non ha ancora risposto (o non si legge).
  notificheAttive: boolean | null;
  primiPassi: PrimiPassi;
  // La lezione da proporre oggi sotto il consiglio; null quando i primi passi sono visibili o non c'è nulla.
  lezioneDelGiorno: ArgomentoId | null;
}

// Senza categorie (primo accesso) si creano quelle di partenza, una sola volta, poi si rilegge.
// Chi ha già movimenti personali non è nuovo: le categorie le ha tolte lui, non si ricreano
// (la funzione SQL applica la stessa regola, con un blocco contro le aperture doppie).
// Se la creazione non riesce la home si apre lo stesso, senza categorie.
export async function categorieConPartenza(supabase: SupabaseClient): Promise<Category[]> {
  const categorie = await getCategories(supabase);
  if (categorie.length > 0) return categorie;
  try {
    if (await haMovimentiPersonali(supabase)) return categorie;
    await creaCategorieIniziali(supabase);
    return await getCategories(supabase);
  } catch {
    return categorie;
  }
}

// Primo giorno del mese di 3 mesi fa (YYYY-MM-DD), da un giorno YYYY-MM-DD.
function inizioFinestra(oggi: string): string {
  return inizioMesiFa(oggi, 3);
}

// Per "Rimetti a rate" sui fondi di casa: quanto è stato speso e non ancora rientrato. Se non si legge,
// la cifra non si propone, ma la casa resta.
export async function conSpesoDaRientrare(supabase: SupabaseClient, aggiunta: CasaAggiunta, now: Date): Promise<CasaAggiunta> {
  try {
    const scope = scopeCasa(aggiunta.householdId);
    const oggi = oggiRomaISO(now);
    const [speso, rientri] = await Promise.all([
      getSpecoCollegatoPerObiettivi(supabase, aggiunta.obiettivi, now, scope),
      getRientri(supabase, scope),
    ]);
    return {
      ...aggiunta,
      spesoDaRientrare: Object.fromEntries(
        aggiunta.obiettivi.map((g) => [g.id, spesoDaRientrare(speso[g.id], rientri, g.id, oggi)])
      ),
    };
  } catch {
    return aggiunta;
  }
}

// La parte di casa non deve mai rompere la home personale. Se non si legge la casa corrente
// si apre come senza casa; se si legge ma non il suo stato, si tiene il numero personale e
// si segnala che la quota non è inclusa.
export async function casaOpzionale(
  supabase: SupabaseClient,
  userId: string | null,
  now: Date,
  soloStato = false
): Promise<CasaPerHome | null> {
  if (!userId) return null;
  let corrente;
  try {
    corrente = await getMyHousehold(supabase, userId);
  } catch {
    return null;
  }
  if (!corrente) return null;
  const [aggiunta, stato] = await Promise.all([
    soloStato
      ? Promise.resolve(null)
      : loadCasaAggiunta(supabase, corrente)
          .then((a) => conSpesoDaRientrare(supabase, a, now))
          .catch(() => null),
    loadCasaStato(supabase, corrente, now).catch(() => null),
  ]);
  return { aggiunta, stato };
}

// La P.IVA non deve mai rompere la home: se non si legge, la home si apre come senza P.IVA, e lo dice.
// Le entrate e gli accantonamenti si leggono dal giorno della guida, anche oltre la finestra dei 3 mesi,
// e solo se la guida è completata: per gli altri nessuna lettura in più.
// Con lo stipendio fisso gli incassi si leggono anche per gli ultimi 6 mesi (stessa lettura, solo più indietro).
export interface PivaLetta {
  piva: PivaHome;
  settings: PivaSettings;
  incassi: Transaction[];
  accantonamenti: PivaAccantonamento[];
  // Gli incassi per cui si è scelto di non mettere niente da parte (vuoto se non si leggono).
  scartate: Set<string>;
  percentuale: number;
  // Le scadenze non si sono lette: niente pezzo in più per la scadenza.
  scadenzeNonLette: boolean;
}

// Con `leggera` non si creano né si leggono scadenze e fatture: servono ai promemoria della Home, non ai numeri.
export async function pivaOpzionale(
  supabase: SupabaseClient,
  settings: Promise<PivaSettings | null>,
  today: Date,
  nonLetta: () => void,
  leggera = false
): Promise<PivaLetta | null> {
  try {
    const s = await settings;
    if (!s || !s.attivo || !s.guidataDal || !s.contoTasseId || !s.categoriaFatturatoId) return null;
    const daIncassi =
      s.stipendioMensile !== null ? inizioLetturaIncassi(s.guidataDal, oggiRomaISO(today)) : s.guidataDal;
    // Le scadenze dell'anno (e, dopo il 15 dicembre, dell'anno dopo) si creano anche da qui, senza aspettare la pagina
    // P.IVA. Il database ignora i doppioni; un errore non rompe la Home.
    // Parte insieme alle altre letture; solo la lettura delle scadenze aspetta che le righe esistano.
    const guidataDal = s.guidataDal;
    const anni = anniScadenzeHome(oggiRomaISO(today));
    const scadenzeCreate = leggera
      ? Promise.resolve([])
      : Promise.all(anni.map((anno) => assicuraScadenze(supabase, scadenzeDaCreare(anno, guidataDal)).catch(() => {})));
    let scadenzeNonLette = false;
    const [incassi, accantonamenti, scadenze, fatture, scartate] = await Promise.all([
      getTransactions(supabase, PERSONALE, { da: daIncassi, tipo: 'income' }),
      getAccantonamenti(supabase, { da: s.guidataDal }),
      // Una scadenza che non si legge non toglie la P.IVA dalla home: niente promemoria di scadenza.
      // Dopo il 15 dicembre anche quelle dell'anno dopo.
      (leggera
        ? Promise.resolve([] as PivaScadenza[])
        : scadenzeCreate
            .then(() => Promise.all(anni.map((anno) => getScadenze(supabase, anno))))
            .then((perAnno) => perAnno.flat())
      )
        .catch(() => {
          scadenzeNonLette = true;
          return [] as PivaScadenza[];
        }),
      // Come le scadenze: una fattura che non si legge non toglie la P.IVA dalla home.
      leggera ? Promise.resolve([] as PivaFattura[]) : getFatture(supabase).catch(() => [] as PivaFattura[]),
      // Una scelta "Scarta" che non si legge non toglie la P.IVA dalla home: la quota resta da spostare.
      getQuoteScartate(supabase).catch(() => new Set<string>()),
    ]);
    const percentuale = computePercentualeIncasso(
      s.coefficienteRedditivita,
      computeAliquotaSostitutiva(s.dataApertura, oggiRomaData(today), s.aliquotaSostitutivaOverride),
      s.aliquotaContributoSoggettivo,
      s.aliquotaContributoIntegrativo
    );
    return {
      piva: {
        contoTasseId: s.contoTasseId,
        categoriaFatturatoId: s.categoriaFatturatoId,
        percentuale,
        inSospeso: quoteInSospeso(incassi, accantonamenti, percentuale, s.categoriaFatturatoId, s.guidataDal, {
          categoriaDal: s.categoriaDal,
          scartate,
        }),
        stipendio: null,
        scadenze,
        fatture,
      },
      settings: s,
      incassi,
      accantonamenti,
      scartate,
      percentuale,
      scadenzeNonLette,
    };
  } catch {
    // Non è "P.IVA spenta": non si riesce a leggere, e il disponibile non conta le tasse.
    nonLetta();
    return null;
  }
}

// Una sola riga leggera: la creazione più recente fra le righe di cui sono autore (personali e di casa).
async function ultimaCreazioneUtente(supabase: SupabaseClient, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await supabase
      .from('transactions')
      .select('created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as { created_at: string } | null)?.created_at ?? null;
  } catch {
    return null;
  }
}

// Le letture grezze della Home, per chi deve decidere sopra gli stessi dati (il percorso) senza
// rileggerli. Restano sul server: non fanno parte di HomeData, che va al client.
export interface GrezziHome {
  percorso: { utente: PercorsoUtente | null; lezioni: StatiLezioni };
  // Personali, ultimi 3 mesi.
  transazioni: Transaction[];
  ultimaEntrata: Date | null;
  pivaSettings: PivaSettings | null;
}

// Tutto ciò che la home mostra: solo dati personali (scope di default).
export async function loadHomeData(
  supabase: SupabaseClient,
  today: Date = new Date(),
  userId: string | null = null
): Promise<HomeData> {
  return (await loadHomeBase(supabase, today, userId)).home;
}

// I numeri del disponibile, in un posto solo: li usano la Home e il percorso, che non devono mai divergere.
// Cambia `pivaLetta.piva.inSospeso` (rifatto quando i conti sono noti), come ha sempre fatto la Home.
export function calcolaNumeriDisponibile(i: {
  contiLetti: Account[];
  goals: BudgetGoal[];
  speso: Record<string, number>;
  conferme: Record<string, ConfermeObiettivo>;
  rientriGrezzi: Awaited<ReturnType<typeof leggiRientriESpostamenti>>;
  pivaLetta: PivaLetta | null;
  stato: CasaStato | null;
  transazioni: Transaction[];
  today: Date;
  // null: non si leggono; assente: chi calcola non le usa.
  speseFisse?: SpeseFisseLette | null;
  // L'ultima entrata, per sapere se la quota di casa del mese dopo scade prima della prossima.
  // Assente: la quota del mese dopo non si mette da parte.
  ultimaEntrata?: Date | null;
  // Quando l'utente aspetta la prossima entrata (Primi passi): se è futura vale più della stima.
  entrataAttesaIl?: string | null;
  // Gli spostamenti fatti per i cassetti. null o assente: non si leggono, i cassetti restano riservati per intero.
  spostatoCassetti?: SpostatoCassetto[] | null;
}) {
  const { contiLetti, goals, speso, conferme, rientriGrezzi, pivaLetta, stato, transazioni, today } = i;
  const speseFisse = i.speseFisse ?? null;
  const oggi = oggiRomaISO(today);
  const piva = pivaLetta?.piva ?? null;
  // Con la P.IVA guidata il conto tasse non conta mai nel disponibile, qualunque sia il suo interruttore:
  // sono soldi delle tasse, e contarli due volte (nel saldo e nelle quote) gonfierebbe il numero.
  const accounts = piva
    ? contiLetti.map((a) => (a.id === piva.contoTasseId ? { ...a, contaInDisponibile: false } : a))
    : contiLetti;
  if (pivaLetta && piva) {
    // Un incasso su un conto che non conta nel disponibile non chiede la quota: ora che i conti sono noti si rifà il conto.
    const contiChePesano = new Set(accounts.filter((a) => a.contaInDisponibile).map((a) => a.id));
    piva.inSospeso = quoteInSospeso(
      pivaLetta.incassi,
      pivaLetta.accantonamenti,
      pivaLetta.percentuale,
      piva.categoriaFatturatoId,
      pivaLetta.settings.guidataDal,
      { categoriaDal: pivaLetta.settings.categoriaDal, contiChePesano, scartate: pivaLetta.scartate }
    );
  }
  // I conti che pesano sono quelli del disponibile (il conto tasse è già fuori): solo gli spostamenti da lì
  // portano soldi davvero fuori dal disponibile.
  const contiChePesanoPerRientri = new Set(accounts.filter((a) => a.contaInDisponibile).map((a) => a.id));
  const { rientri, rientriConti, riservaRientri } = rientriEffettivi(
    rientriGrezzi.rientri,
    rientriGrezzi.spostamenti,
    contiChePesanoPerRientri,
    contiDestinazioneRientri(accounts, piva?.contoTasseId ?? null),
    oggi
  );
  const fisse = speseFisse
    ? riservaSpeseFisse(
        speseFisse.voci,
        contiChePesanoPerRientri,
        new Set(accounts.filter((a) => !a.archiviato).map((a) => a.id)),
        speseFisse.spostato,
        oggi
      )
    : { riserva: 0, daSpostare: [] as FissaDaSpostare[] };
  // I cassetti su un conto personale fuori dal disponibile (non il conto tasse): tolgono solo quello da spostare.
  const contiFuori = new Set(
    accounts.filter((a) => !a.archiviato && !a.contaInDisponibile && a.id !== piva?.contoTasseId).map((a) => a.id)
  );
  const goalsConSpeso = conSuConto(
    goals.map((g) => ({
      ...g,
      specoCollegato: speso[g.id] ?? 0,
      versatoNellaFinestra: conferme[g.id]?.versato ?? null,
      confermatoMese: conferme[g.id]?.mese ?? 0,
      rientroMaturato: maturatoPerCassetto(rientri, g.id, oggi),
    })),
    i.spostatoCassetti ?? null,
    contiFuori,
    today
  );
  const cassettiDaSpostare = goalsConSpeso
    .map((g) => ({ goal: g, daSpostare: daSpostareCassetto(g, today) }))
    .filter((c) => c.daSpostare > 0);

  // Con lo stipendio fisso la quota di casa si conta sul mese dello stipendio: niente anticipo.
  const conStipendio = !!(pivaLetta && piva && pivaLetta.settings.stipendioMensile !== null);
  const prossimaEntrata =
    i.ultimaEntrata !== undefined && !conStipendio ? format(stimaDataTarget(i.ultimaEntrata, today, i.entrataAttesaIl ?? null), 'yyyy-MM-dd') : null;
  const anticipoCasa = prossimaEntrata ? anticipoVersamento(stato?.prossimo ?? null, prossimaEntrata) : 0;
  // La quota del mese che scade con la prossima entrata la paga quell'entrata: fino ad allora non si toglie.
  const rinvioCasa =
    prossimaEntrata && stato
      ? rinvioVersamento({ righe: stato.righe, scadenzaMese: stato.scadenzaMese ?? null, oggi, prossimaEntrata })
      : null;
  const riservati = {
    obiettivi: riservatoObiettivi(goalsConSpeso, today),
    casa: (stato?.riservaVersamento ?? 0) - (rinvioCasa?.mancano ?? 0) + anticipoCasa,
    debiti: stato?.debitoDaRestituire ?? 0,
    tasse: piva ? totaleInSospeso(piva.inSospeso) : 0,
    fisse: fisse.riserva,
  };
  const disponibileReale = computeDisponibileLibero(
    accounts,
    goalsConSpeso,
    today,
    riservati.casa,
    riservati.debiti,
    riservati.tasse,
    riservaRientri,
    riservati.fisse
  );

  // Con lo stipendio fisso si mostra il minore fra quello che c'è e quello che resta dello stipendio.
  let disponibileLibero = disponibileReale;
  let stipendio: ReturnType<typeof homeConStipendio> | null = null;
  let contiDisponibile: Set<string> | null = null;
  if (pivaLetta && piva && pivaLetta.settings.stipendioMensile !== null) {
    // Il conto tasse non entra mai fra i conti delle spese, anche se risultasse nel disponibile.
    contiDisponibile = new Set(
      accounts.filter((a) => a.contaInDisponibile && a.id !== piva.contoTasseId).map((a) => a.id)
    );
    const { versatoCasaMese } = casaDelMese(stato?.righe ?? null, oggi);
    stipendio = homeConStipendio({
      disponibileLibero: disponibileReale,
      stipendio: pivaLetta.settings.stipendioMensile,
      speseMese: speseDelMese(transazioni, contiDisponibile, oggi.slice(0, 7)),
      versatoCasaMese,
      riservaVersamento: stato?.riservaVersamento ?? 0,
    });
    disponibileLibero = stipendio.mostrato;
  }
  return {
    piva,
    accounts,
    rientri,
    rientriConti,
    riservaRientri,
    fisseDaSpostare: fisse.daSpostare,
    cassettiDaSpostare,
    goalsConSpeso,
    riservati,
    anticipoCasa,
    rinvioCasa,
    disponibileReale,
    disponibileLibero,
    stipendio,
    contiDisponibile,
  };
}

export async function loadHomeBase(
  supabase: SupabaseClient,
  today: Date = new Date(),
  userId: string | null = null
): Promise<{ home: HomeData; grezzi: GrezziHome }> {
  // Tutto parte insieme; lo speso collegato agli obiettivi segue subito la lettura degli obiettivi
  // (una sola query per tutti), senza aspettare la parte di casa.
  const obiettivi = getOpenGoals(supabase);
  const oggi = oggiRomaISO(today);
  // Le impostazioni P.IVA partono insieme al resto; chi non ha la P.IVA guidata non legge altro.
  // Se le impostazioni non si leggono non si sa se la P.IVA è in uso: la riga "non riesco a leggere la P.IVA"
  // è solo per chi la usa, quindi non compare (compare se si legge che è guidata ma il resto no).
  let pivaNonLetta = false;
  const pivaSettings = getPivaSettings(supabase).catch(() => null);
  // I rientri non devono rompere la home: se non si leggono, i numeri sono quelli senza rientri.
  // Se solo gli spostamenti non si leggono, i rientri verso i conti si ignorano (quelli verso i cassetti restano).
  const rientriLetti = leggiRientriESpostamenti(supabase);
  // Anche le spese fisse non devono rompere la home: se non si leggono, riserva 0 e nessuna riga.
  const speseFisseLette = leggiSpeseFisse(supabase, oggi);
  const recenti = getAddebitiRecenti(supabase, giorniPrima(oggi, GIORNI_DOPPIONE)).catch(() => []);
  // Gli spostamenti dei cassetti che stanno su un conto: non lancia (null se non si leggono).
  const spostatoCassetti = obiettivi.then((g) => leggiSpostatoCassetti(supabase, g, today)).catch(() => null);
  const [contiLetti, categories, goals, speso, conferme, ultimaEntrata, casa, transazioni, scelteLette, ultimaMia, pivaLetta, percorso, listaAttesa, pivaImpostazioni, rientriGrezzi, agevolazione, speseFisse, addebitiRecenti] = await Promise.all([
    getAccounts(supabase),
    categorieConPartenza(supabase),
    obiettivi,
    // Quanto di ogni obiettivo è già stato speso (transazioni esplicitamente
    // collegate): va sottratto da quanto resta riservato, altrimenti quei soldi
    // verrebbero contati sia come spesi dal conto sia come ancora bloccati.
    obiettivi.then((g) => getSpecoCollegatoPerObiettivi(supabase, g, today, PERSONALE)),
    // I versamenti confermati dall'utente, nella stessa finestra dello speso. Se non si leggono la Home si
    // apre con i numeri di sempre (riservato a tempo): è lo stesso risultato di chi non ha mai confermato.
    obiettivi
      .then((g) => getConfermePerObiettivi(supabase, g, today))
      .catch(() => ({}) as Record<string, ConfermeObiettivo>),
    getLastIncomeDate(supabase),
    casaOpzionale(supabase, userId, today),
    // Una sola lettura: righe, andamento, stime e ultimo giorno segnato.
    getTransactions(supabase, PERSONALE, { da: inizioFinestra(oggi) }),
    // Le scelte sui promemoria e i "Più tardi" della Casa (che valgono anche qui) stanno nella stessa riga: una
    // lettura sola. Non devono rompere la home: se non si leggono, niente è rimandato.
    leggiPromemoriaUtenteCompleto(supabase).catch(() => ({
      notificheAttive: null,
      nessunaSpesaFinoAl: null,
      rimandati: {} as Record<string, string>,
    })),
    // L'ultima riga scritta da te in qualunque spazio (anche Casa): conta per "in pari".
    ultimaCreazioneUtente(supabase, userId),
    pivaOpzionale(supabase, pivaSettings, today, () => {
      pivaNonLetta = true;
    }),
    // Il percorso non deve rompere la home: se non si legge, i primi passi partono da zero.
    leggiPercorso(supabase).catch(() => ({ utente: null, lezioni: {} as StatiLezioni })),
    // Anche la lista d'attesa non deve rompere la home.
    leggiListaAttesa(supabase).catch(() => [] as VoceAttesa[]),
    pivaSettings,
    rientriLetti,
    // Anche le agevolazioni non devono rompere la home: se non si leggono, niente promemoria. Il promemoria può
    // scattare solo in alcuni mesi (gennaio, il mese dei bandi): negli altri non si legge niente. Una lettura per
    // tabella; la P.IVA non serve a questa regola.
    mesiPromemoriaAgevolazioni().includes(Number(oggi.slice(5, 7)))
      ? Promise.all([getSituazioneConApertura(supabase, false), getStatiVoci(supabase)])
          .then(([{ situazione, aperta }, stati]) => promemoriaAgevolazioni(situazione, stati, aperta, oggi))
          .then((p) => (p ? { id: p.id, testo: p.testo, href: p.href } : null))
          .catch(() => null)
      : Promise.resolve(null),
    speseFisseLette,
    recenti,
  ]);
  const spostatiCassetti = await spostatoCassetti;
  const { rimandati, ...scelte } = scelteLette;
  const entrataAttesaIl = percorso.utente?.entrataAttesaIl ?? null;
  const {
    piva,
    accounts,
    rientri,
    rientriConti,
    riservaRientri,
    fisseDaSpostare,
    cassettiDaSpostare,
    goalsConSpeso,
    riservati,
    disponibileReale,
    disponibileLibero: disponibileMostrato,
    stipendio: homeStipendio,
    contiDisponibile,
      anticipoCasa,
    rinvioCasa,
  } = calcolaNumeriDisponibile({ contiLetti, goals, speso, conferme, rientriGrezzi, pivaLetta, stato: casa?.stato ?? null, transazioni, today, speseFisse, ultimaEntrata, entrataAttesaIl, spostatoCassetti: spostatiCassetti });
  // La Home mostra la quota del mese dopo fra le cose di casa messe da parte: stessa cifra del disponibile.
  const casaHome: CasaPerHome | null =
    casa?.stato && (anticipoCasa > 0 || rinvioCasa)
      ? {
          ...casa,
          stato: {
            ...casa.stato,
            riservaVersamento: casa.stato.riservaVersamento + anticipoCasa - (rinvioCasa?.mancano ?? 0),
            anticipo: anticipoCasa > 0 && casa.stato.prossimo ? { ...casa.stato.prossimo.riga, mancano: anticipoCasa } : null,
            rinviata: rinvioCasa,
          },
        }
      : casa;
  if (pivaLetta && piva) {
    // Il pezzo in più per la scadenza: con i dati già letti; se le scadenze o il conto tasse mancano, null.
    const contoTasse = accounts.find((a) => a.id === piva.contoTasseId);
    piva.scadenzaVaso =
      pivaLetta.scadenzeNonLette || !contoTasse
        ? null
        : {
            scadenze: piva.scadenze,
            saldoVaso: contoTasse.saldoAttuale,
            inSospeso: totaleInSospeso(piva.inSospeso),
            incassiMensili: finestraIncassi(pivaLetta.incassi, piva.categoriaFatturatoId, oggi).incassiMensili,
          };
  }

  // Con lo stipendio fisso la home mostra il minore fra quello che c'è e quello che resta dello stipendio,
  // e il margine arriva a fine mese. Senza stipendio nulla cambia.
  const disponibileLibero = disponibileMostrato;
  let dataTarget = stimaDataTarget(ultimaEntrata, today, entrataAttesaIl);
  let revisione: string | null = null;
  if (pivaLetta && piva && homeStipendio && contiDisponibile) {
    const { settings } = pivaLetta;
    const stipendio = settings.stipendioMensile as number;
    const { quotaCasaMensile } = casaDelMese(casa?.stato?.righe ?? null, oggi);
    dataTarget = fineMese(oggi);
    piva.stipendio = {
      stipendio,
      rimasto: homeStipendio.rimasto,
      cuscinetto: homeStipendio.cuscinetto,
      mesiCoperti: homeStipendio.mesiCoperti,
      frase: homeStipendio.frase,
    };
    const { incassiMensili, mesiConIncassi } = finestraIncassi(pivaLetta.incassi, piva.categoriaFatturatoId, oggi);
    const { proposta } = propostaStipendio({
      incassiMensili,
      mesiConIncassi,
      percentuale: pivaLetta.percentuale,
      speseMensili: speseUltimiMesi(transazioni, contiDisponibile, oggi),
      quotaCasaMensile,
      incassoMeseMagro: settings.incassoMeseMagro,
    });
    revisione = revisioneStipendio(stipendio, proposta, settings.stipendioRivistoIl, oggi);
  }
  const margineGiornaliero = computeMargineGiornaliero(disponibileLibero, dataTarget, today);

  // Il breakdown mostrato in HomeDashboard deve riconciliarsi con `disponibileLibero`:
  // per gli obiettivi dilazionati questo significa mostrare quanto è stato effettivamente
  // accantonato finora (non l'intero importoTarget), esattamente come fa computeDisponibileLibero.
  const goalsWithAccantonato = goalsConSpeso.map((g) => ({
    ...g,
    accantonato: accantonatoObiettivo(g, today),
    riservato: riservatoObiettivo(g, today),
  }));
  // Un bonifico per conto: i cassetti e le spese fisse che stanno lì.
  const spostaConti = spostaPerConto(cassettiDaSpostare, fisseDaSpostare, accounts.filter((a) => !a.archiviato), oggi);

  const andamento = calcolaAndamento(transazioni, oggi);
  const spesoStime = transazioni
    .filter((t) => t.tipo === 'expense' && t.stima && t.data.slice(0, 7) === oggi.slice(0, 7) && t.data <= oggi)
    .reduce((tot, t) => tot + t.importo, 0);
  const consiglio = scegliConsiglio({
    andamento,
    spesoStime,
    nomiCategorie: Object.fromEntries(categories.map((c) => [c.id, c.nome])),
    obiettiviCorti: obiettiviCorti(goalsConSpeso, disponibileLibero, today),
    oggi,
  });
  const ultimaCreazione = transazioni.reduce<string | null>(
    (max, t) => (max === null || t.createdAt > max ? t.createdAt : max),
    ultimaMia
  );
  const inPari = periodoDaRecuperare(
    ultimaCreazione ? oggiRomaISO(new Date(ultimaCreazione)) : null,
    scelte.nessunaSpesaFinoAl,
    oggi
  );
  // I dati di prossimaCosa vanno anche al browser: il server toglie i rimandati del database, il browser quelli
  // che il telefono ha solo in localStorage (se il salvataggio nel database non era riuscito), e ricalcola.
  const datiProssimo: InputProssimaCosa = {
    inPari,
    promemoriaCasa: promemoriaDaCasa(casa, oggi)
      .filter((p) => !((rimandati[p.id] ?? '') > oggi))
      .map((p) => ({ id: p.id, testo: p.testo, href: p.azione?.href })),
    promemoriaPiva: piva
      ? promemoriaPiva(
          { scadenze: piva.scadenze, fatture: piva.fatture, inSospeso: totaleInSospeso(piva.inSospeso), revisioneStipendio: revisione },
          oggi
        )
      : [],
    agevolazione: agevolazione && !((rimandati[agevolazione.id] ?? '') > oggi) ? agevolazione : null,
    attesa: voceDaRivedere(listaAttesa, oggi),
    sposta: cosaSpostare(rientriConti, accounts, spostaConti, oggi),
    versamento: promemoriaVersamento(goalsConSpeso, today),
  };
  const prossimo = prossimaCosa(datiProssimo);

  const primiPassi = statoPrimiPassi({
    conti: accounts,
    goals: goalsWithAccantonato,
    percorso: percorso.utente,
    pivaGuidata: !!pivaImpostazioni?.guidataDal,
    oggi,
  });
  const lezioneOggi = lezioneDelGiorno({
    oggi,
    transazioni,
    categorie: categories,
    goals: goalsWithAccantonato,
    lezioni: percorso.lezioni,
    percorso: percorso.utente,
    disponibileReale,
    disponibileLibero,
    ultimaEntrataIl: ultimaEntrata ? format(ultimaEntrata, 'yyyy-MM-dd') : null,
    primiPassiVisibili: primiPassi.visibile,
  });

  // Gli addebiti recenti la cui voce si è letta: da qui sia "Oggi è uscito" sia l'avviso doppione.
  const usciteConVoce = addebitiRecenti.flatMap((a) => {
    const v = speseFisse?.voci.find((x) => x.id === a.spesaFissaId);
    return v ? [{ v, a }] : [];
  });

  const home: HomeData = {
    disponibileLibero,
    disponibileReale,
    riservati,
    riservaRientri,
    spostaConti,
    fisseDaSpostare: fisseDaSpostare.flatMap((f) =>
      f.voce.accountId ? [{ voceId: f.voce.id, nome: f.voce.nome, accountId: f.voce.accountId, rata: f.rata }] : []
    ),
    usciteOggi: usciteConVoce.map(({ v, a }) => ({ nome: v.nome, importo: a.importo, transactionId: a.transactionId })),
    fisseRegistrate: usciteConVoce.map(({ v, a }) => ({ nome: v.nome, accountId: v.accountId, importo: a.importo, data: a.data })),
    rientriConti,
    rientri,
    margineGiornaliero,
    dataTarget,
    accounts,
    categories,
    goals: goalsWithAccantonato,
    casa: casaHome,
    piva,
    pivaNonLetta,
    righe: righeLibretto(transazioni, oggi, 4, categories),
    storico: transazioni.map((t) => ({
      descrizione: t.descrizione,
      categoriaId: t.categoriaId,
      data: t.data,
      tipo: t.tipo,
    })),
    andamento,
    consiglio,
    prossimo,
    prossimoDati: datiProssimo,
    inPari,
    notificheAttive: scelte.notificheAttive,
    primiPassi,
    lezioneDelGiorno: lezioneOggi,
  };
  return {
    home,
    grezzi: { percorso, transazioni, ultimaEntrata, pivaSettings: pivaImpostazioni },
  };
}
