import type { Transfer } from '../../types';
import type { PlanBundle } from '../../data/householdPlans';
import { meseRomaISO } from './oggi';

export interface RigaMese {
  mese: string;
  atteso: number;
  versato: number;
  mancano: number;
}

const arrotonda = (n: number): number => Math.round(n * 100) / 100;

function meseSuccessivo(mese: string): string {
  const anno = Number(mese.slice(0, 4));
  const m = Number(mese.slice(5, 7));
  return m === 12 ? `${anno + 1}-01-01` : `${anno}-${String(m + 1).padStart(2, '0')}-01`;
}

// Come getPlanForMonth: la versione in vigore nel mese, altrimenti la prima futura.
export function pianoDelMese(piani: PlanBundle[], mese: string): PlanBundle | null {
  let attuale: PlanBundle | null = null;
  for (const p of piani) if (p.plan.validoDal <= mese) attuale = p;
  return attuale ?? piani[0] ?? null;
}

// Il piano in vigore nel mese: null se nessuna versione è ancora partita.
export function pianoInVigore(piani: PlanBundle[], mese: string): PlanBundle | null {
  let attuale: PlanBundle | null = null;
  for (const p of piani) if (p.plan.validoDal <= mese) attuale = p;
  return attuale;
}

// Un credito scalato dalla quota: la rinuncia al proprio rimborso con un mese. Vale come quota versata.
function creditoScalato(t: Transfer, userId: string): boolean {
  return t.causale === 'rimborso' && t.userId === userId && t.beneficiarioUserId === userId && t.meseCompetenza !== null;
}

// Le quote mensili che un membro avrebbe dovuto versare, mese per mese, e quanto ha versato davvero.
// Rispecchia _casa_arretrati.
export function righeVersamento(input: {
  userId: string;
  oggi: string;
  piani: PlanBundle[];
  membri: { userId: string; joinedAt: string }[];
  transfers: Transfer[];
}): RigaMese[] {
  const { userId, oggi, membri, transfers } = input;
  const piani = [...input.piani].sort((a, b) => a.plan.validoDal.localeCompare(b.plan.validoDal));
  if (piani.length === 0) return [];

  const meseOggi = meseRomaISO(new Date(`${oggi}T12:00:00Z`));
  const meseDi = (iso: string): string => meseRomaISO(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
  const entratoDopo = (id: string | null, mese: string): boolean => {
    if (!id) return false;
    const m = membri.find((x) => x.userId === id);
    return !!m && meseRomaISO(new Date(m.joinedAt)) > mese;
  };

  const righe: RigaMese[] = [];
  for (let mese = meseDi(piani[0].plan.validoDal); mese <= meseOggi; mese = meseSuccessivo(mese)) {
    let piano: PlanBundle | null = null;
    for (const p of piani) if (p.plan.validoDal <= mese) piano = p;
    if (!piano) continue;

    const attivo = !piano.shares.some(
      (s) =>
        s.quotaMensile > 0 &&
        (s.esceDal === null || s.esceDal > mese) &&
        (s.userId === null || entratoDopo(s.userId, mese)),
    );
    if (!attivo) continue;

    const quota = piano.shares.find((s) => s.userId === userId);
    if (!quota) continue;
    if (quota.inCasaDal !== null && meseDi(quota.inCasaDal) > mese) continue;
    if (quota.esceDal !== null && quota.esceDal <= mese) continue;
    if (entratoDopo(userId, mese)) continue;

    const versato = transfers
      .filter(
        (t) =>
          t.meseCompetenza === mese &&
          ((t.causale === 'versamento' &&
            ((t.userId === userId && !t.perContoDiUserId && !t.beneficiarioUserId) || t.perContoDiUserId === userId)) ||
            creditoScalato(t, userId)),
      )
      .reduce((s, t) => s + t.importo, 0);
    const atteso = quota.quotaMensile;
    righe.push({ mese, atteso, versato: arrotonda(versato), mancano: Math.max(0, arrotonda(atteso - versato)) });
  }
  return righe;
}

// La quota del mese dopo per chi guarda, con il giorno entro cui va versata (il giorno del piano,
// al massimo l'ultimo del mese). null se il mese dopo non ha una quota per lui.
export function prossimoVersamento(input: {
  userId: string;
  oggi: string;
  piani: PlanBundle[];
  membri: { userId: string; joinedAt: string }[];
  transfers: Transfer[];
}): { riga: RigaMese; scadenza: string } | null {
  const mese = meseSuccessivo(meseRomaISO(new Date(`${input.oggi}T12:00:00Z`)));
  const riga = righeVersamento({ ...input, oggi: mese }).find((r) => r.mese === mese);
  const scadenza = scadenzaDelMese(input.piani, mese);
  if (!riga || !scadenza) return null;
  return { riga, scadenza };
}

// I soldi già sul conto comune che servono per i mesi dopo quello dato: quote versate in anticipo e crediti
// scalati, di tutti i membri. mese è null se i mesi sono più di uno; null se non c'è niente.
export interface VersatoDopo {
  importo: number;
  mese: string | null;
}
export function versatoInAnticipo(transfers: Transfer[], mese: string): VersatoDopo | null {
  const dopo = transfers.filter(
    (t) => t.meseCompetenza !== null && t.meseCompetenza > mese && (t.causale === 'versamento' || creditoScalato(t, t.userId)),
  );
  const importo = arrotonda(dopo.reduce((s, t) => s + t.importo, 0));
  if (importo <= 0) return null;
  const mesi = new Set(dopo.map((t) => t.meseCompetenza));
  return { importo, mese: mesi.size === 1 ? dopo[0].meseCompetenza : null };
}

// Il giorno entro cui va versata la quota del mese (primo giorno, YYYY-MM-01): il giorno del piano in
// vigore quel mese, al massimo l'ultimo del mese. null se nessun piano è in vigore.
export function scadenzaDelMese(piani: PlanBundle[], mese: string): string | null {
  const ordinati = [...piani].sort((a, b) => a.plan.validoDal.localeCompare(b.plan.validoDal));
  const piano = pianoInVigore(ordinati, mese);
  if (!piano) return null;
  const ultimo = new Date(Date.UTC(Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), 0)).getUTCDate();
  const giorno = Math.min(Math.max(1, piano.plan.giornoVersamento), ultimo);
  return `${mese.slice(0, 8)}${String(giorno).padStart(2, '0')}`;
}

export function riservaDaRighe(righe: RigaMese[]): number {
  return arrotonda(righe.reduce((s, r) => s + r.mancano, 0));
}
