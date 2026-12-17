'use client';

import { useEffect, useState } from 'react';
import { useThrowToBoundary } from '@/lib/useThrowToBoundary';
import { createClient } from '@/lib/supabase/client';
import { getTransactions } from '@/lib/data/transactions';
import { getAccounts } from '@/lib/data/accounts';
import {
  accantonaTasse,
  assicuraScadenze,
  creaFattura,
  getAccantonamenti,
  getFatture,
  getQuoteScartate,
  getScadenze,
  scartaQuota,
} from '@/lib/data/piva';
import { leggiRientriESpostamenti } from '@/lib/data/rientriLetti';
import { contiDestinazioneRientri, maturatoPerCassetto, rientriEffettivi, type Rientro, type Spostamento } from '@/lib/calculations/rientri';
import { computeDisponibileLibero } from '@/lib/calculations/disponibile';
import { conSuConto, type SpostatoCassetto } from '@/lib/calculations/cassettiSuConto';
import { leggiSpostatoCassetti } from '@/lib/data/spostamenti';
import { riservaSpeseFisse } from '@/lib/calculations/speseFisse';
import { leggiSpeseFisse, type SpeseFisseLette } from '@/lib/loadHomeData';
import { homeConStipendio, propostaStipendio, speseDelMese } from '@/lib/calculations/stipendio';
import {
  anniScadenzeHome,
  casaDelMese,
  finestraIncassi,
  inizioMesiFa,
  leggiCasaPerStipendio,
  leggiGoalsConSpeso,
  speseUltimiMesi,
} from '@/lib/pivaHome';
import type { CasaStato } from '@/lib/loadCasaStato';
import { contoPerIncasso } from '@/lib/calculations/pivaFatture';
import { pezzoInPiuScadenza, prossimaScadenza, scadenzeDaCreare } from '@/lib/calculations/pivaScadenze';
import {
  computeAliquotaSostitutiva,
  computeFatturatoAnnuo,
  computePercentualeIncasso,
  computeStimaAnno,
  confrontoAnno,
  quoteInSospeso,
  totaleInSospeso,
} from '@/lib/calculations/piva';
import { oggiRomaData, oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { formatDataLunga, formatEuro, formatNumero, giornoEMeseScadenza } from '@/lib/format';
import { dividiCifra } from '../home/formati';
import type { PivaSettingsInput } from '@/lib/data/pivaSettings';
import { CoverHeader } from '../CoverHeader';
import { FumettoPrimaVolta } from '@/app/fumetti/FumettoPrimaVolta';
import { FoglioInferiore } from '../FoglioInferiore';
import { CLASSE_NEUTRO, CLASSE_PRIMARIO, CLASSE_SCHEDA, CLASSE_SECONDARIO } from '../casa/CampiMovimento';
import { PercheQuote, PerchePercentuale, PercheSaldoVaso, PercheVaso } from './PerchePiva';
import { FattureInAttesa } from './FattureInAttesa';
import { NuovaFattura, type ValoriFattura } from './NuovaFattura';
import { contoDaCuiSpostare, euroInFrase, PromptQuota } from './PromptQuota';
import { ScadenzePiva } from './ScadenzePiva';
import { StipendioPiva, type RigaStipendio } from './StipendioPiva';
import type {
  Account,
  BudgetGoal,
  PivaAccantonamento,
  PivaFattura,
  PivaScadenza,
  PivaSettings,
  Transaction,
} from '@/lib/types';

// Il primo giorno da cui servono i dati: l'inizio dell'anno (per "messi quest'anno") o, se prima, il giorno della guida.
function leggiDal(guidataDal: string | null, anno: number): string {
  const inizioAnno = `${anno}-01-01`;
  return guidataDal && guidataDal < inizioAnno ? guidataDal : inizioAnno;
}

// I campi dello stipendio che la pagina sa salvare.
export type CampiStipendio = Partial<
  Pick<PivaSettingsInput, 'stipendioMensile' | 'stipendioRivistoIl' | 'incassoMeseMagro'>
>;

// Quello che serve per lo stipendio oltre ai conti e agli incassi: le spese dei mesi scorsi e di questo,
// la casa e gli obiettivi (per il cuscinetto). null: non si leggono, e lo stipendio non si calcola.
export interface DatiStipendio {
  spese: Transaction[];
  casa: CasaStato | null;
  goals: (BudgetGoal & { specoCollegato: number; versatoNellaFinestra?: number | null })[];
  // I rientri personali e gli spostamenti (null: non si leggono, i rientri verso i conti si ignorano): per il
  // disponibile, che deve essere quello della Home.
  rientri: Rientro[];
  spostamenti: Spostamento[] | null;
  // Le spese fisse con quanto è già spostato (null o assente: non si leggono, riserva 0 come nella Home).
  speseFisse?: SpeseFisseLette | null;
  // Gli spostamenti dei cassetti che stanno su un conto (null o assente: non si leggono, riservati per intero).
  spostatoCassetti?: SpostatoCassetto[] | null;
}

// Tutto quello che la pagina legge. Si passa già pronto solo per l'anteprima, senza rete.
export interface DatiPivaHub {
  acc: Account[];
  tx: Transaction[];
  accant: PivaAccantonamento[];
  scad: PivaScadenza[] | null;
  // Le scadenze che legge anche la Home (assente: solo quelle di scad).
  scadHome?: PivaScadenza[];
  fatt: PivaFattura[] | null;
  stip: DatiStipendio | null;
  // Gli incassi per cui si è scelto di non mettere niente da parte (assente: nessuno).
  scart?: Set<string>;
}

// La pagina P.IVA a guida finita: quanto mettere da parte, il conto tasse, le quote ancora da spostare.
export function PivaHub({
  settings,
  onModifica,
  onDisattiva,
  onSalvaStipendio,
  datiIniziali,
}: {
  settings: PivaSettings;
  onModifica: () => void;
  onDisattiva: () => Promise<void>;
  onSalvaStipendio: (campi: CampiStipendio) => Promise<void>;
  // Se c'è, la pagina non legge dal database: usa questi dati (anteprima).
  datiIniziali?: DatiPivaHub;
}) {
  const fail = useThrowToBoundary();
  const [conti, setConti] = useState<Account[]>([]);
  const [incassi, setIncassi] = useState<Transaction[]>([]);
  const [accantonamenti, setAccantonamenti] = useState<PivaAccantonamento[]>([]);
  const [scadenze, setScadenze] = useState<PivaScadenza[]>([]);
  // Le scadenze che legge anche la Home (dopo il 15 dicembre pure l'anno dopo): per il pezzo in più.
  const [scadenzeHome, setScadenzeHome] = useState<PivaScadenza[]>([]);
  const [scadenzeNonCaricate, setScadenzeNonCaricate] = useState(false);
  const [fatture, setFatture] = useState<PivaFattura[]>([]);
  const [fattureNonCaricate, setFattureNonCaricate] = useState(false);
  const [datiStipendio, setDatiStipendio] = useState<DatiStipendio | null>(null);
  const [scartate, setScartate] = useState<Set<string>>(new Set());
  // La quota per cui si sta chiedendo conferma di "Scarta".
  const [scartaAperta, setScartaAperta] = useState<string | null>(null);
  const [caricato, setCaricato] = useState(false);
  // La quota per cui è aperto il foglio "Fatto" (importo modificabile).
  const [quotaAperta, setQuotaAperta] = useState<string | null>(null);
  // Il foglio della nuova fattura: dal "+ Incasso" parte già pagata.
  const [nuova, setNuova] = useState<'fattura' | 'incasso' | null>(null);
  const [impostazioni, setImpostazioni] = useState(false);
  // Le quote con "Fatto" in corso: un solo tocco conta.
  const [inCorso, setInCorso] = useState<Set<string>>(new Set());
  const [errore, setErrore] = useState<string | null>(null);

  const oggi = oggiRomaData();
  const anno = oggi.getFullYear();
  const categoriaId = settings.categoriaFatturatoId;
  const contoTasseId = settings.contoTasseId;

  // Legge tutto senza toccare lo stato: così l'effetto imposta lo stato solo dopo l'attesa.
  async function leggi(): Promise<DatiPivaHub> {
    if (datiIniziali) return datiIniziali;
    const supabase = createClient();
    const da = leggiDal(settings.guidataDal, anno);
    const oggiISO = oggiRomaISO();
    const adesso = new Date();
    // Per la media degli incassi servono gli ultimi 6 mesi interi, anche se l'anno è appena iniziato.
    const daIncassi = da < inizioMesiFa(oggiISO, 6) ? da : inizioMesiFa(oggiISO, 6);
    // Le scadenze mancanti si creano all'apertura; quelle tolte non tornano (il database ignora i doppioni).
    // Un errore sulle scadenze non deve fermare vaso e quote: la lista resta vuota con una riga calma.
    const leggiScadenze = async (): Promise<{ anno: PivaScadenza[]; home: PivaScadenza[] } | null> => {
      try {
        if (settings.guidataDal) await assicuraScadenze(supabase, scadenzeDaCreare(anno, settings.guidataDal));
        // Dopo il 15 dicembre la Home legge anche l'anno dopo: le righe devono esistere. Se non si creano, l'anno corrente resta.
        const prossimi: number[] = [];
        for (const prossimo of anniScadenzeHome(oggiISO).filter((a) => a > anno)) {
          try {
            if (settings.guidataDal) await assicuraScadenze(supabase, scadenzeDaCreare(prossimo, settings.guidataDal));
            prossimi.push(prossimo);
          } catch {
            // niente: le scadenze di quest'anno si vedono lo stesso
          }
        }
        const corrente = await getScadenze(supabase, anno);
        const altre: PivaScadenza[] = [];
        for (const prossimo of prossimi) {
          try {
            altre.push(...(await getScadenze(supabase, prossimo)));
          } catch {
            // niente: il pezzo in più userà solo quelle di quest'anno
          }
        }
        return { anno: corrente, home: [...corrente, ...altre] };
      } catch {
        return null;
      }
    };
    // Una scelta "Scarta" che non si legge lascia la quota da spostare: meglio una quota in più che una persa.
    const leggiScartate = async (): Promise<Set<string>> => {
      try {
        return await getQuoteScartate(supabase);
      } catch {
        return new Set<string>();
      }
    };
    // Come le scadenze: se le fatture non si leggono, il resto della pagina funziona.
    const leggiFatture = async (): Promise<PivaFattura[] | null> => {
      try {
        return await getFatture(supabase);
      } catch {
        return null;
      }
    };
    // Le letture dello stipendio non fermano il resto: se falliscono lo stipendio non si calcola.
    const leggiStipendio = async (): Promise<DatiStipendio | null> => {
      try {
        const [spese, casa, goals, { rientri, spostamenti }, speseFisse] = await Promise.all([
          getTransactions(supabase, undefined, { da: inizioMesiFa(oggiISO, 3), tipo: 'expense' }),
          leggiCasaPerStipendio(supabase, adesso),
          leggiGoalsConSpeso(supabase, adesso),
          leggiRientriESpostamenti(supabase),
          // Non lancia mai: se non si leggono, niente riserva (come nella Home).
          leggiSpeseFisse(supabase, oggiISO),
        ]);
        const spostatoCassetti = await leggiSpostatoCassetti(supabase, goals, adesso);
        return { spese, casa, goals, rientri, spostamenti, speseFisse, spostatoCassetti };
      } catch {
        return null;
      }
    };
    // getAccounts senza scope: i conti personali.
    const [acc, tx, accant, scad, fatt, stip, scart] = await Promise.all([
      getAccounts(supabase),
      getTransactions(supabase, undefined, { da: daIncassi, tipo: 'income' }),
      getAccantonamenti(supabase, { da }),
      leggiScadenze(),
      leggiFatture(),
      leggiStipendio(),
      leggiScartate(),
    ]);
    return { acc, tx, accant, scad: scad?.anno ?? null, scadHome: scad?.home, fatt, stip, scart };
  }

  function applica(d: Awaited<ReturnType<typeof leggi>>) {
    setConti(d.acc);
    setIncassi(d.tx);
    setAccantonamenti(d.accant);
    setScadenze(d.scad ?? []);
    setScadenzeHome(d.scadHome ?? d.scad ?? []);
    setScadenzeNonCaricate(d.scad === null);
    setFatture(d.fatt ?? []);
    setFattureNonCaricate(d.fatt === null);
    setDatiStipendio(d.stip);
    setScartate(d.scart ?? new Set());
    setCaricato(true);
  }

  async function carica() {
    applica(await leggi());
  }

  useEffect(() => {
    leggi().then(applica).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fail]);

  const contoTasse = conti.find((c) => c.id === contoTasseId);
  if (!caricato || !contoTasse || !contoTasseId) return null;

  const percentuale = computePercentualeIncasso(
    settings.coefficienteRedditivita,
    computeAliquotaSostitutiva(settings.dataApertura, oggi, settings.aliquotaSostitutivaOverride),
    settings.aliquotaContributoSoggettivo,
    settings.aliquotaContributoIntegrativo
  );
  const aliquota = computeAliquotaSostitutiva(settings.dataApertura, oggi, settings.aliquotaSostitutivaOverride);

  const fatturato = categoriaId ? computeFatturatoAnnuo(incassi, categoriaId, anno) : 0;
  const stima = computeStimaAnno(settings, fatturato, oggi);
  const messi = accantonamenti
    .filter((a) => a.data.slice(0, 4) === String(anno))
    .reduce((tot, a) => tot + a.importo, 0);
  const confronto = confrontoAnno(stima.totale, messi);
  const prossima = prossimaScadenza(scadenze, oggiRomaISO());
  const frasePossima = prossima
    ? prossima.tipo === 'f24'
      ? `Prossima scadenza: F24 (il modulo per pagare le tasse), ${giornoEMeseScadenza(prossima.data, Number(prossima.data.slice(8, 10)))}.`
      : `Prossimo versamento ${settings.preset === 'enpap' ? "all'ENPAP" : 'alla cassa'}: ${giornoEMeseScadenza(prossima.data, Number(prossima.data.slice(8, 10)))}.`
    : null;
  // Il saldo grande senza ",00" se è tondo; altrimenti i centesimi più piccoli, come in Home.
  const saldoTondo = Math.round(contoTasse.saldoAttuale * 100) % 100 === 0;
  const saldoVaso = saldoTondo ? { intero: euroInFrase(contoTasse.saldoAttuale), resto: '' } : dividiCifra(formatEuro(contoTasse.saldoAttuale));
  const inSospeso = categoriaId
    ? quoteInSospeso(incassi, accantonamenti, percentuale, categoriaId, settings.guidataDal, {
        categoriaDal: settings.categoriaDal,
        // Un incasso su un conto che non conta nel disponibile non chiede la quota (come nella Home).
        contiChePesano: new Set(conti.filter((c) => c.contaInDisponibile && c.id !== contoTasseId).map((c) => c.id)),
        scartate,
      })
    : [];
  const quotaDaSpostare = inSospeso.find((x) => x.transactionId === quotaAperta) ?? null;
  // Il pezzo in più per la scadenza: l'in sospeso senza la quota di questo incasso, che si somma a parte.
  const pezzoQuota = quotaDaSpostare
    ? pezzoInPiuScadenza({
        scadenze: scadenzeHome,
        saldoVaso: contoTasse.saldoAttuale,
        inSospeso: totaleInSospeso(inSospeso) - quotaDaSpostare.quota,
        incassiMensili: categoriaId ? finestraIncassi(incassi, categoriaId, oggiRomaISO()).incassiMensili : [],
        importo: quotaDaSpostare.importo,
        quotaBase: quotaDaSpostare.quota,
        oggi: oggiRomaISO(),
      })
    : null;
  // Sul conto tasse non entrano incassi: gli altri conti sono personali (getAccounts senza scope).
  const contiIncasso = conti.filter((c) => c.id !== contoTasseId);
  const contoIniziale = contoPerIncasso(incassi, conti, categoriaId, contoTasseId);

  // Lo stipendio, con le stesse funzioni della Home: la proposta, e se c'è già quanto resta e il cuscinetto.
  const oggiISO = oggiRomaISO();
  const contiDisponibile = new Set(conti.filter((c) => c.contaInDisponibile && c.id !== contoTasseId).map((c) => c.id));
  let calcoloStipendio: ReturnType<typeof propostaStipendio> | null = null;
  let rigaStipendio: RigaStipendio | null = null;
  if (datiStipendio && categoriaId) {
    const { incassiMensili, mesiConIncassi } = finestraIncassi(incassi, categoriaId, oggiISO);
    const { quotaCasaMensile, versatoCasaMese } = casaDelMese(datiStipendio.casa?.righe ?? null, oggiISO);
    calcoloStipendio = propostaStipendio({
      incassiMensili,
      mesiConIncassi,
      percentuale,
      speseMensili: speseUltimiMesi(datiStipendio.spese, contiDisponibile, oggiISO),
      quotaCasaMensile,
      incassoMeseMagro: settings.incassoMeseMagro,
    });
    if (settings.stipendioMensile !== null) {
      const riservaVersamento = datiStipendio.casa?.riservaVersamento ?? 0;
      const effettivi = rientriEffettivi(
        datiStipendio.rientri,
        datiStipendio.spostamenti,
        contiDisponibile,
        contiDestinazioneRientri(conti, contoTasseId),
        oggiISO
      );
      // Come nella Home: un cassetto su un conto fuori dal disponibile toglie solo quello da spostare.
      const goalsConRientri = conSuConto(
        datiStipendio.goals.map((g) => ({
          ...g,
          rientroMaturato: maturatoPerCassetto(effettivi.rientri, g.id, oggiISO),
        })),
        datiStipendio.spostatoCassetti ?? null,
        new Set(conti.filter((c) => !c.archiviato && !c.contaInDisponibile && c.id !== contoTasseId).map((c) => c.id)),
        oggi
      );
      // La riserva delle spese fisse è quella della Home: gli stessi conti del disponibile, i conti non archiviati come validi.
      const fisse = datiStipendio.speseFisse
        ? riservaSpeseFisse(
            datiStipendio.speseFisse.voci,
            contiDisponibile,
            new Set(conti.filter((c) => !c.archiviato).map((c) => c.id)),
            datiStipendio.speseFisse.spostato,
            oggiISO
          ).riserva
        : 0;
      const disponibile = computeDisponibileLibero(
        // Il conto tasse non conta mai nel disponibile, anche se il suo interruttore fosse acceso.
        conti.map((c) => (c.id === contoTasseId ? { ...c, contaInDisponibile: false } : c)),
        goalsConRientri,
        oggi,
        riservaVersamento,
        datiStipendio.casa?.debitoDaRestituire ?? 0,
        totaleInSospeso(inSospeso),
        effettivi.riservaRientri,
        fisse
      );
      const { rimastoMostrato, cuscinetto, mesiCoperti, frase: fraseStipendio } = homeConStipendio({
        disponibileLibero: disponibile,
        stipendio: settings.stipendioMensile,
        speseMese: speseDelMese(datiStipendio.spese, contiDisponibile, oggiISO.slice(0, 7)),
        versatoCasaMese,
        riservaVersamento,
      });
      rigaStipendio = { rimasto: rimastoMostrato, cuscinetto, mesiCoperti, frase: fraseStipendio };
    }
  }

  // Dopo un'azione riuscita la ricarica può fallire: non è un'azione fallita, si segnala a parte.
  // true se la pagina è stata riletta.
  async function ricarica(): Promise<boolean> {
    try {
      await carica();
      return true;
    } catch {
      setErrore('Fatto, ma non riesco ad aggiornare la pagina. Riaprila tra poco.');
      return false;
    }
  }

  // "Scarta": non si mette da parte niente per questo incasso. La riga resta nel database, e la quota sparisce.
  async function scarta(transactionId: string) {
    if (inCorso.has(transactionId)) return;
    setErrore(null);
    setInCorso((prima) => new Set(prima).add(transactionId));
    try {
      await scartaQuota(createClient(), transactionId, oggiRomaISO());
    } catch {
      setErrore('Non è riuscito. Riprova.');
      return;
    } finally {
      setInCorso((prima) => {
        const dopo = new Set(prima);
        dopo.delete(transactionId);
        return dopo;
      });
    }
    setScartaAperta(null);
    await ricarica();
  }

  // true se i soldi sono stati registrati come spostati.
  async function sposta(transactionId: string, quota: number): Promise<boolean> {
    if (inCorso.has(transactionId) || !contoTasseId) return false;
    const incasso = incassi.find((t) => t.id === transactionId);
    const da = contoDaCuiSpostare(incasso?.accountId ?? null, conti, contoTasseId);
    if (!da) {
      setErrore('Non trovo un conto da cui spostare i soldi.');
      return false;
    }
    setErrore(null);
    setInCorso((prima) => new Set(prima).add(transactionId));
    try {
      await accantonaTasse(createClient(), {
        importo: quota,
        data: oggiRomaISO(),
        daAccountId: da,
        aAccountId: contoTasseId,
        transactionId,
      });
    } catch {
      setErrore('Non è riuscito. Riprova.');
      return false;
    } finally {
      setInCorso((prima) => {
        const dopo = new Set(prima);
        dopo.delete(transactionId);
        return dopo;
      });
    }
    await ricarica();
    return true;
  }

  // Crea la fattura; con "Pagata adesso" nasce già incassata e subito dopo compare la quota tasse.
  // Dopo che la fattura esiste nulla deve lanciare: un secondo tentativo ne farebbe un doppione.
  async function salvaNuova(v: ValoriFattura) {
    const id = await creaFattura(createClient(), {
      cliente: v.cliente,
      importo: v.importo,
      dataEmissione: v.dataEmissione,
      nota: v.nota,
      ...(v.pagataAdesso && v.accountId ? { incassaSu: { accountId: v.accountId, categoriaId } } : {}),
    });
    setNuova(null);
    try {
      const d = await leggi();
      applica(d);
      const transazione = d.fatt?.find((f) => f.id === id)?.transactionId;
      if (v.pagataAdesso && transazione) setQuotaAperta(transazione);
    } catch {
      setErrore('Fatto, ma non riesco ad aggiornare la pagina. Riaprila tra poco.');
    }
  }

  return (
    <>
      <CoverHeader titolo="P.IVA" />
      <main className="mx-auto flex max-w-md flex-col gap-3.5 px-3 pb-28 pt-3.5">
        <FumettoPrimaVolta
          id="piva"
          ancora="piva"
          testo="Qui vedi quanto c'è da parte per le tasse e le prossime scadenze."
        />
        <section aria-label="Stipendio" className={CLASSE_SCHEDA}>
          <StipendioPiva
            stipendio={settings.stipendioMensile}
            oggi={oggiISO}
            calcolo={calcoloStipendio}
            riga={rigaStipendio}
            onSalva={onSalvaStipendio}
            onMeseMagro={(incassoMeseMagro) => onSalvaStipendio({ incassoMeseMagro })}
          />
        </section>

        <section aria-label="Conto tasse" className={CLASSE_SCHEDA}>
          <h2 className="text-[13px] text-ink-2">{contoTasse.nome}</h2>
          <p data-testid="saldo-vaso" data-fumetto="piva" className="num font-serif text-[40px] font-bold leading-none">
            {saldoVaso.intero}
            {saldoVaso.resto ? <span className="text-[22px]">{saldoVaso.resto}</span> : null}
          </p>
          <PercheSaldoVaso nomeConto={contoTasse.nome} />
          <p className="num text-[15px]">Di ogni incasso metti da parte il {formatNumero(percentuale)}%.</p>
          <PerchePercentuale settings={settings} aliquota={aliquota} percentuale={percentuale} />
          <div>
            <p className="text-[15px]">
              Quest&apos;anno servono circa {euroInFrase(Math.round(confronto.servono))}, ne hai messi da parte{' '}
              {euroInFrase(Math.round(confronto.messi))}.
            </p>
            <p className="text-[13px] text-ink-2">Sono stime: le cifre vere le conferma il commercialista.</p>
          </div>
          {frasePossima ? <p className="num text-[15px] text-ink-2">{frasePossima}</p> : null}
          <PercheVaso settings={settings} fatturato={fatturato} stima={stima} messi={messi} />
        </section>

        <section aria-label="Da spostare" className={CLASSE_SCHEDA}>
          <h2 className="font-serif text-lg font-semibold">Da spostare</h2>
          {inSospeso.length === 0 ? (
            <p className="text-[15px] text-ink-2">Niente da spostare: sei in pari con gli incassi.</p>
          ) : (
            <>
              <ul>
                {inSospeso.map((q) => {
                  const incasso = incassi.find((t) => t.id === q.transactionId);
                  return (
                    <li
                      key={q.transactionId}
                      className="flex min-h-12 items-center justify-between gap-3 border-t border-rule py-2 first:border-t-0"
                    >
                      <div className="min-w-0">
                        <p className="num text-[15px] font-medium">Metti da parte {euroInFrase(q.quota)}</p>
                        <p className="num text-[13px] text-ink-2">
                          Incasso di {euroInFrase(q.importo)}
                          {incasso ? ` del ${formatDataLunga(incasso.data)}` : ''}
                        </p>
                      </div>
                      {scartaAperta === q.transactionId ? (
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <p className="text-[15px]">Non metti da parte niente per questo incasso.</p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void scarta(q.transactionId)}
                              disabled={inCorso.has(q.transactionId)}
                              className={CLASSE_PRIMARIO}
                            >
                              Sì, scarta
                            </button>
                            <button
                              type="button"
                              onClick={() => setScartaAperta(null)}
                              disabled={inCorso.has(q.transactionId)}
                              className={CLASSE_NEUTRO}
                            >
                              Tieni
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setErrore(null);
                              setScartaAperta(q.transactionId);
                            }}
                            disabled={inCorso.has(q.transactionId)}
                            className={CLASSE_NEUTRO}
                          >
                            Scarta
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuotaAperta(q.transactionId)}
                            disabled={inCorso.has(q.transactionId)}
                            className={CLASSE_SECONDARIO}
                          >
                            Fatto
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <PercheQuote percentuale={percentuale} />
            </>
          )}
          {errore ? (
            <p role="alert" className="text-[15px] font-medium text-danger">
              {errore}
            </p>
          ) : null}
        </section>

        <section aria-label="Fatture in attesa" className={CLASSE_SCHEDA}>
          {fattureNonCaricate ? (
            <>
              <h2 className="font-serif text-lg font-semibold">Fatture in attesa</h2>
              <p className="text-[15px] text-ink-2">Le fatture non si caricano ora.</p>
            </>
          ) : (
            <FattureInAttesa
              fatture={fatture}
              oggi={oggiRomaISO()}
              conti={contiIncasso}
              contoIniziale={contoIniziale}
              categoriaId={categoriaId}
              incassi={incassi}
              onIncassata={async (transazione) => {
                // Se la pagina non si è riletta la quota non c'è ancora: non si tiene un id che potrebbe saltare fuori dopo.
                if (await ricarica()) setQuotaAperta(transazione);
              }}
              onCambiato={async () => { await ricarica(); }}
              onTolta={(id) => setFatture((prima) => prima.filter((f) => f.id !== id))}
            />
          )}
        </section>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setNuova('incasso')} className={CLASSE_PRIMARIO}>
            + Incasso
          </button>
          <button type="button" onClick={() => setNuova('fattura')} className={CLASSE_SECONDARIO}>
            + Fattura
          </button>
        </div>

        {settings.guidataDal ? (
          <section aria-label="Scadenze dell'anno" className={CLASSE_SCHEDA}>
            <ScadenzePiva
              scadenze={scadenze}
              saldoVaso={contoTasse.saldoAttuale}
              contoTasseId={contoTasseId}
              guidataDal={settings.guidataDal}
              anno={anno}
              oggi={oggiRomaISO()}
              nonCaricate={scadenzeNonCaricate}
              onCambiato={async () => { await ricarica(); }}
              onNascosta={(id) => setScadenze((prima) => prima.map((x) => (x.id === id ? { ...x, nascosta: true } : x)))}
            />
          </section>
        ) : null}

        <section className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={impostazioni}
            onClick={() => setImpostazioni((v) => !v)}
            className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-brand-dark"
          >
            Impostazioni
          </button>
          {impostazioni ? (
            <div className="flex flex-col gap-2">
              <button type="button" onClick={onModifica} className={CLASSE_SECONDARIO}>
                Modifica i parametri
              </button>
              <button type="button" onClick={() => onDisattiva().catch(fail)} className={CLASSE_NEUTRO}>
                Disattiva gestione P.IVA
              </button>
            </div>
          ) : null}
        </section>
      </main>

      {quotaDaSpostare ? (
              <PromptQuota
                importo={quotaDaSpostare.importo}
                quota={quotaDaSpostare.quota}
                contoTasse={contoTasse.nome}
                inPiu={pezzoQuota ? { importo: pezzoQuota.importo, data: pezzoQuota.scadenza.data } : null}
                onFatto={async (spostato) => {
                  if (!(await sposta(quotaDaSpostare.transactionId, spostato))) throw new Error('non spostato');
                  setQuotaAperta(null);
                }}
                onPiuTardi={() => setQuotaAperta(null)}
              />
      ) : null}

      {nuova ? (
        <FoglioInferiore titolo={nuova === 'incasso' ? 'Nuovo incasso' : 'Nuova fattura'} onClose={() => setNuova(null)}>
          <NuovaFattura
            pagataAdessoIniziale={nuova === 'incasso'}
            conti={contiIncasso}
            contoIniziale={contoIniziale}
            oggi={oggiRomaISO()}
            onSalva={salvaNuova}
          />
        </FoglioInferiore>
      ) : null}
    </>
  );
}
