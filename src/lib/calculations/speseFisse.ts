import { addDays, addMonths, differenceInCalendarMonths, format, lastDayOfMonth } from 'date-fns';

export type FrequenzaFissa = 1 | 2 | 3 | 6 | 12;
export const FREQUENZE_FISSE: FrequenzaFissa[] = [1, 2, 3, 6, 12];

export interface SpesaFissa {
  id: string;
  nome: string;
  importo: number;
  frequenzaMesi: FrequenzaFissa;
  primoAddebito: string;
  // Giorno scelto (1..31): nei mesi più corti l'addebito cade sull'ultimo giorno.
  giornoAddebito: number;
  // Se c'è, ha 12 / frequenzaMesi valori: la rata k usa importiRate[k % n].
  importiRate: number[] | null;
  accountId: string | null;
  categoriaId: string | null;
  stato: 'attiva' | 'fermata';
  creataIl: string;
  fermataIl: string | null;
  modificataIl: string;
}

function arrotonda2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// 'yyyy-MM-dd' <-> Date locale a mezzanotte: nessuno scarto di fuso.
function leggi(iso: string): Date {
  const [a, m, g] = iso.split('-').map(Number);
  return new Date(a, m - 1, g);
}

function scrivi(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

// Mese dal primo addebito + k volte la frequenza (mai dalla data precedente); il giorno
// scelto resta quello, limitato alla fine del mese: il 31 dà 28 febbraio e di nuovo 31 marzo.
export function dataAddebito(
  voce: Pick<SpesaFissa, 'primoAddebito' | 'frequenzaMesi' | 'giornoAddebito'>,
  k: number
): string {
  const p = leggi(voce.primoAddebito);
  const mese = addMonths(new Date(p.getFullYear(), p.getMonth(), 1), k * voce.frequenzaMesi);
  return scrivi(new Date(mese.getFullYear(), mese.getMonth(), Math.min(voce.giornoAddebito, lastDayOfMonth(mese).getDate())));
}

export function importoAddebito(voce: SpesaFissa, data: string): number {
  if (!voce.importiRate || voce.importiRate.length === 0) return voce.importo;
  const n = voce.importiRate.length;
  const k = Math.round(differenceInCalendarMonths(leggi(data), leggi(voce.primoAddebito)) / voce.frequenzaMesi);
  return voce.importiRate[((k % n) + n) % n];
}

// Fine del periodo in cui la voce può ancora addebitare, o null se senza fine.
function limiteFermata(voce: SpesaFissa): string | null {
  return voce.stato === 'fermata' ? voce.fermataIl : null;
}

export function addebitiDovuti(
  voce: SpesaFissa,
  ultimoRegistrato: string | null,
  oggi: string
): { data: string; importo: number }[] {
  const giornoPrimaModifica = scrivi(addDays(leggi(voce.modificataIl), -1));
  const dopo = ultimoRegistrato && ultimoRegistrato > giornoPrimaModifica ? ultimoRegistrato : giornoPrimaModifica;
  const fine = limiteFermata(voce);
  const dovuti: { data: string; importo: number }[] = [];
  for (let k = 0; ; k++) {
    const data = dataAddebito(voce, k);
    if (data > oggi || (fine !== null && data > fine)) break;
    if (data > dopo) dovuti.push({ data, importo: importoAddebito(voce, data) });
  }
  return dovuti;
}

export function prossimoAddebito(voce: SpesaFissa, oggi: string): string | null {
  if (voce.stato === 'fermata') return null;
  for (let k = 0; ; k++) {
    const data = dataAddebito(voce, k);
    if (data > oggi) return data;
  }
}

// null se non c'è ancora stato nessun addebito (oggi prima del primo).
export function ultimoAddebitoPrima(voce: SpesaFissa, oggi: string): string | null {
  let ultimo: string | null = null;
  for (let k = 0; ; k++) {
    const data = dataAddebito(voce, k);
    if (data > oggi) return ultimo;
    ultimo = data;
  }
}

// Il primo giorno-del-mese dopo oggi (oggi escluso), limitato alla fine del mese.
export function primoAddebitoMensile(giorno: number, oggi: string): string {
  const o = leggi(oggi);
  const nelMese = (mese: Date) => new Date(mese.getFullYear(), mese.getMonth(), Math.min(giorno, lastDayOfMonth(mese).getDate()));
  const questo = nelMese(o);
  return scrivi(scrivi(questo) > oggi ? questo : nelMese(addMonths(new Date(o.getFullYear(), o.getMonth(), 1), 1)));
}

// Quanto della voce è già "messo da parte" dentro il disponibile.
export function riservaInDisponibile(voce: SpesaFissa, oggi: string): number {
  const prossimo = prossimoAddebito(voce, oggi);
  if (prossimo === null) return 0;
  const importoProssima = importoAddebito(voce, prossimo);
  if (voce.frequenzaMesi === 1) return importoProssima;
  const ultimo = ultimoAddebitoPrima(voce, oggi);
  const inizio = ultimo && ultimo > voce.creataIl ? ultimo : voce.creataIl;
  const mesiTotali = differenceInCalendarMonths(leggi(prossimo), leggi(inizio));
  if (mesiTotali <= 0) return importoProssima;
  const mesiPassati = differenceInCalendarMonths(leggi(oggi), leggi(inizio));
  return importoProssima * Math.min(1, Math.max(0, mesiPassati / mesiTotali));
}

// Quanto spostare questo mese sul conto dedicato per arrivare alla prossima rata.
export function rataDaSpostare(
  voce: SpesaFissa,
  oggi: string,
  spostatoPrimaDelMese: number,
  spostatoNelMese: number
): number {
  const prossimo = prossimoAddebito(voce, oggi);
  if (prossimo === null) return 0;
  const residuo = importoAddebito(voce, prossimo) - spostatoPrimaDelMese;
  const mesi = differenceInCalendarMonths(leggi(prossimo), leggi(oggi));
  if (mesi <= 0) return Math.max(0, arrotonda2(residuo - spostatoNelMese));
  return Math.max(0, arrotonda2(arrotonda2(residuo / mesi) - spostatoNelMese));
}

export function riepilogoFisse(voci: SpesaFissa[]): { mensile: number; annuale: number } {
  let annuale = 0;
  for (const v of voci) {
    if (v.stato !== 'attiva') continue;
    annuale += v.importiRate && v.importiRate.length > 0
      ? v.importiRate.reduce((s, x) => s + x, 0)
      : (v.importo * 12) / v.frequenzaMesi;
  }
  annuale = arrotonda2(annuale);
  return { mensile: annuale / 12, annuale };
}
