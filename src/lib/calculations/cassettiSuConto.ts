import { accantonatoObiettivo, finestraSpeseGoal } from './accantonato';
import type { GoalForCalc } from './types';
import type { BudgetGoal } from '../types';

// Uno spostamento fatto per un cassetto (spostamenti.goal_id).
export interface SpostatoCassetto {
  goalId: string;
  aAccountId: string | null;
  importo: number;
  data: string;
}

const arrotonda2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Quanto del cassetto è già sul suo conto: lo spostato meno quello che si è già speso.
export function sulConto(goal: GoalForCalc): number {
  if (!goal.suConto) return 0;
  return Math.max(0, arrotonda2(goal.suConto.spostato - (goal.specoCollegato ?? 0)));
}

// Quanto spostare oggi sul conto del cassetto: quello che il cassetto dovrebbe avere meno quello che c'è già.
// Un mese scordato resta: il mese dopo si chiede anche quello. 0 per i cassetti senza conto o chiusi.
export function daSpostareCassetto(goal: GoalForCalc, today: Date): number {
  if (!goal.suConto || goal.stato !== 'aperto') return 0;
  const dovuto = arrotonda2(accantonatoObiettivo(goal, today));
  return Math.max(0, arrotonda2(dovuto - sulConto(goal)));
}

// Quello che il cassetto toglie dal disponibile. Sul conto di tutti i giorni: quanto ha messo da parte finora.
// Su un conto fuori dal disponibile: solo la parte non ancora spostata (il resto è già fuori dal disponibile).
export function riservatoObiettivo(goal: GoalForCalc, today: Date): number {
  return goal.suConto ? daSpostareCassetto(goal, today) : accantonatoObiettivo(goal, today);
}

// Aggiunge `suConto` ai cassetti che stanno su uno dei `contiFuori` (conti personali non archiviati fuori dal
// disponibile). Contano gli spostamenti verso quel conto dall'inizio della finestra del cassetto, anche dopo la
// scadenza. Con `spostati` null (non si leggono) nessun cassetto è sul conto: il riservato resta per intero.
export function conSuConto<G extends BudgetGoal>(
  goals: G[],
  spostati: SpostatoCassetto[] | null,
  contiFuori: Set<string>,
  today: Date
): (G & { suConto: { accountId: string; spostato: number } | null })[] {
  return goals.map((g) => {
    const accountId = g.accountId ?? null;
    if (spostati === null || accountId === null || !contiFuori.has(accountId)) return { ...g, suConto: null };
    let dentro: (data: string) => boolean = () => true;
    try {
      const f = finestraSpeseGoal(g, today);
      dentro = (data) => (f.daEscluso ? data > f.da : data >= f.da);
    } catch {
      // dati incompleti: contano tutti gli spostamenti del cassetto
    }
    const spostato = spostati
      .filter((s) => s.goalId === g.id && s.aAccountId === accountId && dentro(s.data))
      .reduce((t, s) => t + s.importo, 0);
    return { ...g, suConto: { accountId, spostato: arrotonda2(spostato) } };
  });
}
