import { addMonths, differenceInCalendarDays, getDaysInMonth, parseISO, set, setDate } from 'date-fns';

// Un'entrata arrivata al massimo tanti giorni prima della data attesa è quella attesa, solo in anticipo.
const GIORNI_ANTICIPO = 10;

// Il giorno scelto nel mese di `mese`, al massimo l'ultimo: il 31 di febbraio è il 28, non il 3 marzo.
function giornoNelMese(mese: Date, giorno: number): Date {
  return setDate(mese, Math.min(giorno, getDaysInMonth(mese)));
}

// Quando arriva la prossima entrata. La data scritta dall'utente nei Primi passi vale finché è futura e
// l'entrata attesa non è già arrivata; altrimenti si guarda il giorno del mese dell'ultima entrata.
export function stimaDataTarget(ultimaEntrata: Date | null, today: Date, attesaIl: string | null = null): Date {
  if (attesaIl) {
    const attesa = parseISO(attesaIl);
    const giaArrivata = ultimaEntrata !== null && differenceInCalendarDays(attesa, ultimaEntrata) <= GIORNI_ANTICIPO;
    if (differenceInCalendarDays(attesa, today) > 0 && !giaArrivata) {
      // Stessa ora di oggi, come le altre stime: così il giorno non cambia passando da un fuso all'altro.
      return set(today, { year: attesa.getFullYear(), month: attesa.getMonth(), date: attesa.getDate() });
    }
  }

  if (!ultimaEntrata) {
    return addMonths(today, 1);
  }

  const giorno = ultimaEntrata.getDate();
  const candidate = giornoNelMese(today, giorno);
  return candidate <= today ? giornoNelMese(addMonths(today, 1), giorno) : candidate;
}
