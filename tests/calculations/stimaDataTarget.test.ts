import { describe, it, expect } from 'vitest';
import { stimaDataTarget } from '@/lib/calculations/stimaDataTarget';

describe('stimaDataTarget', () => {
  it('usa il mese successivo se non ci sono entrate storiche', () => {
    const result = stimaDataTarget(null, new Date(2026, 5, 10));
    expect(result).toEqual(new Date(2026, 6, 10));
  });

  it('rimane nel mese corrente se il giorno dell\'ultima entrata non è ancora passato', () => {
    const ultimaEntrata = new Date(2026, 4, 27); // 27 del mese scorso
    const result = stimaDataTarget(ultimaEntrata, new Date(2026, 5, 10));
    expect(result).toEqual(new Date(2026, 5, 27));
  });

  it('passa al mese successivo se il giorno dell\'ultima entrata è già passato questo mese', () => {
    const ultimaEntrata = new Date(2026, 4, 27);
    const result = stimaDataTarget(ultimaEntrata, new Date(2026, 5, 30));
    expect(result).toEqual(new Date(2026, 6, 27));
  });

  it('uno stipendio del 31 resta a fine mese nei mesi più corti', () => {
    const result = stimaDataTarget(new Date(2027, 0, 31), new Date(2027, 1, 10));
    expect(result).toEqual(new Date(2027, 1, 28));
  });

  it('passato il 28 febbraio, lo stipendio del 31 torna al 31 marzo', () => {
    const result = stimaDataTarget(new Date(2027, 0, 31), new Date(2027, 1, 28));
    expect(result).toEqual(new Date(2027, 2, 31));
  });
});

describe('stimaDataTarget con la data attesa scritta dall utente', () => {
  // Lo stipendio di dicembre arriva il 15, il prossimo a fine gennaio.
  const DIC15 = new Date(2026, 11, 15);

  it('una data attesa futura vale più del giorno dell ultima entrata', () => {
    expect(stimaDataTarget(DIC15, new Date(2026, 11, 16), '2027-01-29')).toEqual(new Date(2027, 0, 29));
  });

  it('vale anche senza entrate storiche', () => {
    expect(stimaDataTarget(null, new Date(2026, 11, 16), '2027-01-29')).toEqual(new Date(2027, 0, 29));
  });

  it('una data attesa passata non conta: torna il giorno dell ultima entrata', () => {
    expect(stimaDataTarget(new Date(2027, 0, 29), new Date(2027, 1, 5), '2027-01-29')).toEqual(new Date(2027, 1, 28));
  });

  it('il giorno atteso è già passato: si guarda al mese dopo', () => {
    expect(stimaDataTarget(DIC15, new Date(2027, 0, 29), '2027-01-29')).toEqual(new Date(2027, 1, 15));
  });

  it('se lo stipendio è arrivato qualche giorno prima, la data attesa è già soddisfatta', () => {
    expect(stimaDataTarget(new Date(2027, 0, 27), new Date(2027, 0, 28), '2027-01-29')).toEqual(new Date(2027, 1, 27));
  });
});
