import { formatNumero, giornoEMeseScadenza, nomeMese } from '../../format';
import type { PlanBundle } from '../../data/householdPlans';
import type { DebitoMembro } from './debitiMembri';
import { descriviOrigineDebito } from './debitiMembri';
import type { RigaMese } from './versamenti';
import { meseRomaISO } from './oggi';
import { meseDaControllare, mesePrecedente, speseMensiliDelMese } from './checkin';
import { pianoInVigore } from './versamenti';
import type { ParteQuota } from './scalaCredito';
import type { Transaction } from '../../types';

export interface StatoPromemoria {
  giornoVersamento: number | null;
  mesePiano: string | null;
  versamentoMese: { atteso: number; versato: number } | null;
  nomi: Record<string, string>;
  crediti: Record<string, number>;
  debiti: DebitoMembro[];
  // Come il credito di chi guarda si può scalare dalla sua quota, mese per mese.
  scala?: ParteQuota[];
  // Il controllo del saldo: ultimo è la data dell'ultimo controllo (null se mai fatto), riferimento
  // il giorno da cui si conta se non c'è mai stato. Senza conto il promemoria non compare.
  controllo?: { ultimo: string | null; riferimento: string; haConto: boolean };
  // Il check-in: mese è l'ultimo mese chiuso ancora da controllare, null se non c'è niente da fare.
  checkin?: { mese: string | null };
  // Rivedere la quota: il motivo per cui conviene farlo, null se non c'è (o se chi guarda non gestisce).
  quota?: { motivo: MotivoRivediQuota | null; validoDal: string | null };
}

export type MotivoRivediQuota = 'spese' | 'tempo';
const NUMERI: Record<number, string> = { 2: 'due', 3: 'tre', 4: 'quattro', 5: 'cinque', 6: 'sei' };

export interface AzionePromemoria {
  tipo: 'versamento' | 'rimborso' | 'restituisci' | 'controllo' | 'checkin' | 'quota' | 'scala_credito';
  etichetta: string;
  importo?: number;
  altroUserId?: string;
  href?: string;
  parti?: ParteQuota[];
}

export interface Promemoria {
  id: string;
  tipo: 'versamento' | 'credito' | 'debito' | 'controllo' | 'checkin' | 'quota';
  testo: string;
  azione: AzionePromemoria | null;
  // Gli id da nascondere insieme con "Va bene così" (i due motivi della quota).
  silenzia?: string[];
}

// Quanti promemoria mostrare insieme: il taglio si fa dopo aver tolto quelli rimandati.
export const MASSIMO_PROMEMORIA = 2;
const GIORNI_DI_PREAVVISO = 3;
// Dopo più di questi giorni dall'ultimo controllo del saldo il promemoria ricompare.
const GIORNI_CONTROLLO = 14;
// Rivedere la quota: spese reali oltre il previsto di più di questa quota per MESI_SOPRA_PREVISTO mesi completi
// di fila, oppure MESI_DALLA_QUOTA mesi dall'inizio della versione del piano in vigore.
export const SOGLIA_SOPRA_PREVISTO = 0.1;
export const MESI_SOPRA_PREVISTO = 2;
export const MESI_DALLA_QUOTA = 6;
const arrotonda = (n: number): number => Math.round(n * 100) / 100;
const euro = (n: number): string => `${formatNumero(n)} €`;

// Giorni di calendario fra due date YYYY-MM-DD (mai fra istanti, così nessun fuso li sposta).
function giorniTra(da: string, a: string): number {
  return (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000;
}

// Il primo giorno in cui il promemoria del versamento compare: tre giorni prima, ma dentro il mese.
function primoGiornoVisibile(mesePiano: string, giorno: number): string {
  const g = Math.max(1, giorno - GIORNI_DI_PREAVVISO);
  return `${mesePiano.slice(0, 7)}-${String(g).padStart(2, '0')}`;
}

function elencoMesi(mesi: string[]): string {
  const nomi = mesi.map(nomeMese);
  return nomi.length <= 1 ? (nomi[0] ?? '') : `${nomi.slice(0, -1).join(', ')} e ${nomi[nomi.length - 1]}`;
}

const indiceMese = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));

// Perché proporre di rivedere la quota. Solo a chi gestisce la casa. Le spese sono quelle della stima contro reale
// (speseMensiliDelMese) degli ultimi mesi completi, ognuna contro il piano in vigore quel mese.
export function motivoRivediQuota(input: {
  gestisce: boolean;
  piani: PlanBundle[];
  spese: Transaction[];
  oggi: string;
}): MotivoRivediQuota | null {
  if (!input.gestisce) return null;
  const corrente = `${meseRomaISO(new Date(`${input.oggi}T12:00:00Z`)).slice(0, 7)}-01`;

  // Una revisione già fatta chiude la domanda: il piano non si salva con data passata, quindi le spese dei mesi
  // prima della revisione (o i mesi dall'ultima quota) la farebbero ricomparire per niente. Vale per entrambi i motivi.
  const mesi: string[] = [];
  let m = corrente;
  for (let i = 0; i < MESI_SOPRA_PREVISTO; i++) {
    m = mesePrecedente(m);
    mesi.push(m);
  }
  const inizioFinestra = mesi[mesi.length - 1];
  if (input.piani.some((p) => p.plan.validoDal > corrente)) return null;
  if (input.piani.some((p) => p.plan.createdAt && p.plan.createdAt.slice(0, 10) > inizioFinestra)) return null;

  let sopra = 0;
  for (const mese of mesi) {
    const { previstoMensili, spesoMensili } = speseMensiliDelMese(pianoInVigore(input.piani, mese), input.spese, mese);
    if (previstoMensili > 0 && spesoMensili > previstoMensili * (1 + SOGLIA_SOPRA_PREVISTO) + 1e-9) sopra++;
  }
  if (sopra === MESI_SOPRA_PREVISTO) return 'spese';

  const inVigore = pianoInVigore(input.piani, corrente);
  if (inVigore && indiceMese(corrente) - indiceMese(inVigore.plan.validoDal) >= MESI_DALLA_QUOTA) return 'tempo';
  return null;
}

// Dallo stato della casa di chi guarda ai dati dei promemoria: il giorno dal piano in vigore,
// il versamento dalla riga del mese corrente.
export function statoPromemoria(input: {
  piano: PlanBundle | null;
  righe: RigaMese[];
  // Le righe di tutta la casa, per il check-in: se mancano si usano quelle di chi guarda.
  righeCasa?: RigaMese[];
  oggi: string;
  nomi: Record<string, string>;
  crediti: Record<string, number>;
  debiti: DebitoMembro[];
  scala?: ParteQuota[];
  controllo?: StatoPromemoria['controllo'];
  ultimoCheckinMese?: string | null;
  // Se arriva, si valuta anche il promemoria della quota (oggi è quello di input.oggi).
  rivediQuota?: Omit<Parameters<typeof motivoRivediQuota>[0], 'oggi'> & { oggi?: string };
}): StatoPromemoria {
  const mese = meseRomaISO(new Date(`${input.oggi}T12:00:00Z`));
  const riga = input.righe.find((r) => r.mese === mese) ?? null;
  return {
    giornoVersamento: input.piano?.plan.giornoVersamento ?? null,
    mesePiano: riga ? mese : null,
    versamentoMese: riga ? { atteso: riga.atteso, versato: riga.versato } : null,
    nomi: input.nomi,
    crediti: input.crediti,
    debiti: input.debiti,
    scala: input.scala,
    controllo: input.controllo,
    quota: input.rivediQuota
      ? {
          motivo: motivoRivediQuota({ ...input.rivediQuota, oggi: input.rivediQuota.oggi ?? input.oggi }),
          validoDal: pianoInVigore(input.rivediQuota.piani, `${input.oggi.slice(0, 7)}-01`)?.plan.validoDal ?? null,
        }
      : undefined,
    checkin:
      input.ultimoCheckinMese === undefined
        ? undefined
        : {
            mese: meseDaControllare({ oggi: input.oggi, righe: input.righeCasa ?? input.righe, ultimoCheckinMese: input.ultimoCheckinMese }),
          },
  };
}

export function computeReminders(stato: StatoPromemoria, utente: { userId: string }, oggi: string): Promemoria[] {
  const me = utente.userId;
  const nome = (id: string): string => stato.nomi[id] ?? 'Un altro membro';
  const out: Promemoria[] = [];

  // Con le spese già pagate di tasca propria la quota si può coprire senza bonifico: si propone per prima.
  const mioCredito = stato.crediti[me] ?? 0;
  const scala = mioCredito > 0 ? (stato.scala ?? []) : [];
  if (scala.length > 0) {
    out.push({
      id: `credito:${me}`,
      tipo: 'credito',
      testo: `Hai anticipato ${euro(mioCredito)} per la casa: puoi scalarli dalla tua quota.`,
      azione: {
        tipo: 'scala_credito',
        etichetta: 'Scala dalla quota',
        importo: arrotonda(scala.reduce((s, p) => s + p.importo, 0)),
        parti: scala,
      },
    });
  }

  const { giornoVersamento, mesePiano, versamentoMese } = stato;
  if (giornoVersamento !== null && mesePiano !== null && versamentoMese && versamentoMese.versato < versamentoMese.atteso) {
    if (oggi >= primoGiornoVisibile(mesePiano, giornoVersamento)) {
      const importo = arrotonda(versamentoMese.atteso - versamentoMese.versato);
      const scadenza = `${mesePiano.slice(0, 7)}-${String(giornoVersamento).padStart(2, '0')}`;
      const testo =
        versamentoMese.versato > 0
          ? `Per ${nomeMese(mesePiano)} hai versato ${euro(versamentoMese.versato)} su ${euro(versamentoMese.atteso)}: mancano ${euro(importo)}.`
          : oggi < scadenza
          ? `Il tuo versamento di ${euro(importo)} è da fare entro il ${giornoEMeseScadenza(mesePiano, giornoVersamento)}.`
          : `Il versamento di ${nomeMese(mesePiano)} non risulta ancora. L'hai già fatto? Segnalalo qui.`;
      out.push({
        id: `versamento:${mesePiano}`,
        tipo: 'versamento',
        testo,
        azione: { tipo: 'versamento', etichetta: 'Registra', importo },
      });
    }
  }

  if (mioCredito > 0 && scala.length === 0) {
    out.push({ id: `credito:${me}`, tipo: 'credito', testo: `In attesa del rimborso: ${euro(mioCredito)}.`, azione: null });
  }
  for (const [id, importo] of Object.entries(stato.crediti)) {
    if (id === me || importo <= 0) continue;
    out.push({
      id: `credito:${id}`,
      tipo: 'credito',
      testo: `A ${nome(id)} spettano ${euro(importo)} per spese anticipate.`,
      azione: { tipo: 'rimborso', etichetta: 'Rimborsa', importo, altroUserId: id },
    });
  }

  for (const d of stato.debiti) {
    if (d.debitoreId === me) {
      out.push({
        id: `debito:${d.creditoreId}>${me}`,
        tipo: 'debito',
        testo: `Resta da restituire a ${nome(d.creditoreId)}: ${euro(d.importo)} (${descriviOrigineDebito(d.mesi, elencoMesi)}). Anche a rate, quando puoi.`,
        azione: { tipo: 'restituisci', etichetta: 'Restituisci', importo: d.importo, altroUserId: d.creditoreId },
      });
    } else if (d.creditoreId === me) {
      out.push({
        id: `debito:${me}>${d.debitoreId}`,
        tipo: 'debito',
        testo: `${nome(d.debitoreId)} deve ancora ${euro(d.importo)} a te.`,
        azione: null,
      });
    }
  }

  const meseCheckin = stato.checkin?.mese ?? null;
  if (meseCheckin) {
    out.push({
      id: `checkin:${meseCheckin}`,
      tipo: 'checkin',
      testo: `Il check-in di ${nomeMese(meseCheckin)} è pronto: due minuti per vedere com'è andato il mese.`,
      azione: { tipo: 'checkin', etichetta: 'Apri', href: '/casa/controllo' },
    });
  }

  const controllo = stato.controllo;
  if (controllo?.haConto) {
    const da = controllo.ultimo ?? controllo.riferimento;
    if (giorniTra(da, oggi) > GIORNI_CONTROLLO) {
      out.push({
        id: `controllo:${da}`,
        tipo: 'controllo',
        testo: 'Un controllo veloce del conto comune? Confrontate il saldo con quello della banca.',
        azione: { tipo: 'controllo', etichetta: 'Controlla', href: '/casa/controllo/conto' },
      });
    }
  }

  const motivoQuota = stato.quota?.motivo ?? null;
  if (motivoQuota) {
    const validoDal = stato.quota?.validoDal ?? '';
    const idTempo = `quota:tempo:${validoDal}`;
    out.push({
      id: motivoQuota === 'spese' ? 'quota:spese' : idTempo,
      tipo: 'quota',
      testo:
        motivoQuota === 'spese'
          ? `Le spese della casa sono sopra il previsto da ${NUMERI[MESI_SOPRA_PREVISTO] ?? MESI_SOPRA_PREVISTO} mesi: rivedere la quota?`
          : `Sono passati ${MESI_DALLA_QUOTA} mesi dall'ultima quota: vale un controllo?`,
      azione: { tipo: 'quota', etichetta: 'Rivedi', href: '/casa/quota' },
      silenzia: ['quota:spese', idTempo],
    });
  }

  return out;
}
