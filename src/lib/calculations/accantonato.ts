import { addDays, addMonths, differenceInCalendarMonths, format, lastDayOfMonth, parseISO } from 'date-fns';
import type { GoalForCalc } from './types';

function eFineMese(d: Date): boolean {
  return addDays(d, 1).getDate() === 1;
}

// Una scadenza a fine mese resta a fine mese (30 nov + 3 mesi = 28 feb, poi
// 31 mag, non 28 mag); le altre scadenze si spostano come sempre.
// lastDayOfMonth (non endOfMonth) tiene la mezzanotte: niente 23:59:59.
function spostaMesi(d: Date, mesi: number, fineMese: boolean): Date {
  const spostata = addMonths(d, mesi);
  return fineMese ? lastDayOfMonth(spostata) : spostata;
}

export function nextOccurrence(scadenza: Date, frequenzaMesi: number, today: Date): Date {
  const fineMese = eFineMese(scadenza);
  let occurrence = scadenza;
  while (occurrence < today) {
    occurrence = spostaMesi(occurrence, frequenzaMesi, fineMese);
  }
  return occurrence;
}

export interface FinestraGoal {
  windowStart: Date;
  windowEnd: Date | null;
}

// Finestra temporale entro cui contare le spese collegate a un obiettivo
// (vedi computeAccantonatoFinora). Per un obiettivo ricorrente è il ciclo
// attuale, cosi pagare la rata di gennaio non azzera per sbaglio anche quella
// di aprile. Un obiettivo dilazionato ha sempre bisogno della scadenza per
// fare questo calcolo (lancia un errore se manca); un bloccato invece, se non
// ha una scadenza/ricorrenza valida (versamento unico, o dati creati prima
// che la scadenza diventasse obbligatoria per i ricorrenti), resta aperto da
// quando è stato creato: non c'è nulla da azzerare, solo da non far crashare.
export function computeFinestraGoal(goal: GoalForCalc, today: Date): FinestraGoal {
  const createdAtDate = parseISO(goal.createdAt);
  const haFrequenzaValida = goal.ricorrente && !!goal.frequenzaMesi && goal.frequenzaMesi > 0;

  if (goal.modalita === 'dilazionato') {
    if (!goal.scadenza) {
      throw new Error('Obiettivo dilazionato senza scadenza');
    }
    if (goal.ricorrente && !haFrequenzaValida) {
      throw new Error('Obiettivo ricorrente con frequenzaMesi non valida');
    }
    if (goal.ricorrente) {
      const scadenza = parseISO(goal.scadenza);
      const windowEnd = nextOccurrence(scadenza, goal.frequenzaMesi!, today);
      return {
        windowStart: spostaMesi(windowEnd, -goal.frequenzaMesi!, eFineMese(scadenza)),
        windowEnd,
      };
    }
    return { windowStart: createdAtDate, windowEnd: parseISO(goal.scadenza) };
  }

  if (haFrequenzaValida && goal.scadenza) {
    const scadenza = parseISO(goal.scadenza);
    const windowEnd = nextOccurrence(scadenza, goal.frequenzaMesi!, today);
    return {
      windowStart: spostaMesi(windowEnd, -goal.frequenzaMesi!, eFineMese(scadenza)),
      windowEnd,
    };
  }

  return { windowStart: createdAtDate, windowEnd: null };
}

// La finestra delle spese collegate, in date 'yyyy-MM-dd'. Per i cicli ricorrenti l'inizio è escluso:
// il giorno di scadenza appartiene al ciclo che finisce, non a quello che inizia. Per gli altri
// (nessun ciclo: l'inizio è la creazione) l'inizio resta incluso.
export interface FinestraSpese {
  da: string;
  daEscluso: boolean;
  a: string | null;
}

export function finestraSpeseGoal(goal: GoalForCalc, today: Date): FinestraSpese {
  const { windowStart, windowEnd } = computeFinestraGoal(goal, today);
  const haFrequenzaValida = goal.ricorrente && !!goal.frequenzaMesi && goal.frequenzaMesi > 0;
  const aCicli = haFrequenzaValida && (goal.modalita === 'dilazionato' || !!goal.scadenza);
  return {
    da: format(windowStart, 'yyyy-MM-dd'),
    daEscluso: aCicli,
    a: windowEnd ? format(windowEnd, 'yyyy-MM-dd') : null,
  };
}

export function dataNellaFinestraSpese(data: string, f: FinestraSpese): boolean {
  const dopoInizio = f.daEscluso ? data > f.da : data >= f.da;
  return dopoInizio && (f.a === null || data <= f.a);
}

// Mesi di calendario del ciclo (`totale`) e mesi già maturati (`trascorsi`, senza il tetto al totale).
// Un obiettivo creato a metà ciclo matura "da adesso": i mesi si contano da accantonaDa.
// Fondo di casa: la quota resta quella del ciclo intero, la prima volta il resto viene dal cuscinetto.
// Cassetto personale (`primoGiroPieno`): il primo giro si divide sui mesi che restano fino alla scadenza,
// così alla scadenza c'è tutto (18 dicembre 2026). Dal giro dopo, ciclo intero.
export function computeMesiGoal(goal: GoalForCalc, today: Date): { totale: number; trascorsi: number } {
  const { windowStart, windowEnd } = computeFinestraGoal(goal, today);
  const inizio =
    goal.accantonaDa && parseISO(goal.accantonaDa) > windowStart
      ? parseISO(goal.accantonaDa)
      : windowStart;
  const totale = Math.max(1, differenceInCalendarMonths(windowEnd!, goal.primoGiroPieno ? inizio : windowStart));
  return { totale, trascorsi: Math.max(differenceInCalendarMonths(today, inizio), 0) };
}

function computeAccantonatoTeorico(goal: GoalForCalc, today: Date): number {
  if (goal.modalita === 'bloccato') {
    return goal.importoTarget;
  }

  const { totale, trascorsi } = computeMesiGoal(goal, today);
  const quotaMensile = goal.importoTarget / totale;
  return quotaMensile * Math.min(trascorsi, totale);
}

// `specoCollegato` è il totale delle spese che l'utente ha esplicitamente
// collegato a questo obiettivo (vedi il selettore "Obiettivo" nel form di
// aggiunta transazione), nella finestra data da computeFinestraGoal. Una
// volta speso, quel denaro è già uscito dal saldo del conto — tenerlo anche
// riservato qui lo conterebbe due volte, quindi lo sottraiamo dal teorico
// (mai sotto zero).
export function computeAccantonatoFinora(
  goal: GoalForCalc,
  today: Date,
  specoCollegato: number = 0
): number {
  const teorico = computeAccantonatoTeorico(goal, today);
  return Math.max(0, teorico - specoCollegato);
}

// Il riservato di un obiettivo. Senza conferme (`versatoNellaFinestra` null) o se non è dilazionato vale la
// quota a tempo (o l'intero, per i bloccati) meno lo speso collegato, più i rientri già maturati, col tetto
// alla quota a tempo. Con almeno un versamento confermato nella finestra corrente (vedi goalVersamenti.ts)
// contano i soldi veri: quanto confermato meno lo speso, col tetto alla quota a tempo; il rientro non entra.
export function computeAccantonatoConVersamenti(
  goal: GoalForCalc,
  today: Date,
  specoCollegato: number,
  versatoNellaFinestra: number | null,
  rientroMaturato: number = 0
): number {
  const teorico = computeAccantonatoTeorico(goal, today);
  rientroMaturato = Math.max(rientroMaturato, 0);
  if (versatoNellaFinestra === null || goal.modalita !== 'dilazionato') {
    return Math.max(0, Math.min(teorico, teorico - specoCollegato + rientroMaturato));
  }
  return Math.max(0, Math.min(teorico, versatoNellaFinestra - specoCollegato));
}

// Il riservato di un obiettivo, letto dai suoi campi (speso collegato e versato nella finestra): è il
// numero che Home, card degli obiettivi, "Come si calcola?" e percorso devono mostrare.
// Un cassetto su un conto (suConto) non usa le conferme di "Ho messo da parte": contano gli spostamenti.
export function accantonatoObiettivo(goal: GoalForCalc, today: Date): number {
  const versato = goal.suConto ? null : (goal.versatoNellaFinestra ?? null);
  return computeAccantonatoConVersamenti(goal, today, goal.specoCollegato ?? 0, versato, goal.rientroMaturato ?? 0);
}

// Quanto spostare in un mese/ricorrenza "tipica" verso un fondo separato
// (es. un conto non incluso nel disponibile) — a differenza di
// computeAccantonatoFinora, che dice quanto è già stato maturato/riservato ad
// oggi (al netto di quanto già speso), questa dice quanto spostare ogni volta
// per restare al passo, indipendentemente da quanto già speso in questo
// ciclo. Per un obiettivo bloccato non ricorrente non esiste una quota
// periodica: è un versamento unico già interamente riservato dal giorno
// della creazione.
export function computeQuotaMensile(goal: GoalForCalc, today: Date): number | null {
  if (goal.modalita === 'bloccato') {
    return goal.ricorrente ? goal.importoTarget : null;
  }

  return goal.importoTarget / computeMesiGoal(goal, today).totale;
}
