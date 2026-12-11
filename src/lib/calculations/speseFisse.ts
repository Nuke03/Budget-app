import { euroInFrase } from '../format';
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

// Quale rata (0, 1, 2 ...) cade nella data: i mesi dal primo addebito diviso la frequenza.
function indiceRata(voce: Pick<SpesaFissa, 'primoAddebito' | 'frequenzaMesi'>, data: string): number {
  return Math.round(differenceInCalendarMonths(leggi(data), leggi(voce.primoAddebito)) / voce.frequenzaMesi);
}

export function importoAddebito(voce: SpesaFissa, data: string): number {
  if (!voce.importiRate || voce.importiRate.length === 0) return voce.importo;
  const n = voce.importiRate.length;
  return voce.importiRate[((indiceRata(voce, data) % n) + n) % n];
}

// Cosa mandare alla voce per usare `importo` anche le prossime volte: con le rate cambia solo la rata
// di quella data (e `importo` resta la prima rata), senza rate cambia l'importo.
export function modificaPerNuovoImporto(
  voce: SpesaFissa,
  data: string,
  importo: number
): { importo: number; importiRate?: number[] } {
  if (!voce.importiRate || voce.importiRate.length === 0) return { importo };
  const n = voce.importiRate.length;
  const rate = [...voce.importiRate];
  rate[((indiceRata(voce, data) % n) + n) % n] = importo;
  return { importiRate: rate, importo: rate[0] };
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
  const ultimo = ultimoAddebitoPrima(voce, oggi);
  // Il giorno dell'addebito la rata appena uscita è già nel saldo: il ciclo dopo parte dal giorno dopo.
  if (ultimo === oggi) return 0;
  const importoProssima = importoAddebito(voce, prossimo);
  if (voce.frequenzaMesi === 1) return importoProssima;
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

// Cosa le spese fisse tolgono dal disponibile. Voce sul conto del disponibile o senza conto: la parte
// già "messa da parte". Voce su un conto fuori dal disponibile: la rata di questo mese, finché non è
// spostata. Voce su un conto archiviato (o non fra i validi): niente. Degli spostamenti contano solo
// quelli della voce dal giorno dell'ultimo addebito in poi (o dalla creazione, se non ce n'è stato nessuno).
export function riservaSpeseFisse(
  voci: SpesaFissa[],
  contiNelDisponibile: Set<string>,
  contiValidi: Set<string>,
  spostato: { spesaFissaId: string; importo: number; data: string }[],
  oggi: string
): { riserva: number; daSpostare: { voce: SpesaFissa; rata: number; mesi: number }[] } {
  let riserva = 0;
  const daSpostare: { voce: SpesaFissa; rata: number; mesi: number }[] = [];
  const mese = oggi.slice(0, 7);
  for (const voce of voci) {
    if (voce.accountId === null || contiNelDisponibile.has(voce.accountId)) {
      riserva += riservaInDisponibile(voce, oggi);
      continue;
    }
    if (!contiValidi.has(voce.accountId)) continue;
    const prossimo = prossimoAddebito(voce, oggi);
    if (prossimo === null) continue;
    const dopo = ultimoAddebitoPrima(voce, oggi);
    // Il giorno dell'addebito il ciclo nuovo non è ancora partito: niente da spostare.
    if (dopo === oggi) continue;
    let prima = 0;
    let nelMese = 0;
    for (const s of spostato) {
      if (s.spesaFissaId !== voce.id) continue;
      // Il giorno dell'addebito appartiene al ciclo dopo: uno spostamento fatto quel giorno conta.
      if (dopo !== null ? s.data < dopo : s.data < voce.creataIl) continue;
      if (s.data.slice(0, 7) === mese) nelMese += s.importo;
      else prima += s.importo;
    }
    const rata = rataDaSpostare(voce, oggi, arrotonda2(prima), arrotonda2(nelMese));
    if (rata <= 0) continue;
    riserva += rata;
    daSpostare.push({ voce, rata, mesi: Math.max(0, differenceInCalendarMonths(leggi(prossimo), leggi(oggi))) });
  }
  return { riserva, daSpostare };
}

// La frase della Home e della notifica: una sola, perché non si dicano due cose diverse.
export function testoSpostaFissa(
  f: { voce: SpesaFissa; rata: number; mesi: number },
  nomeConto: string,
  prossimo: string
): string {
  const importo = euroInFrase(importoAddebito(f.voce, prossimo));
  if (f.mesi <= 0) return `Questo mese arriva ${f.voce.nome} (${importo}): sposta ${euroInFrase(f.rata)} sul ${nomeConto}.`;
  return `Tra ${f.mesi} ${f.mesi === 1 ? 'mese' : 'mesi'} arriva ${f.voce.nome} (${importo}): sposta ${euroInFrase(f.rata)} sul ${nomeConto}.`;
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
