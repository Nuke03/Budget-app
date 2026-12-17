import { describe, it, expect } from 'vitest';
import { accantonatoAllaPrimaScadenza, fineDelMese } from '@/lib/calculations/percorso/primiPassiFondi';

describe('accantonatoAllaPrimaScadenza', () => {
  it('fondo creato a metà ciclo: il primo giro si divide sui mesi che restano, alla scadenza c è tutto', () => {
    // 600 € ogni 12 mesi, scadenza 31/03/2027, si parte il 19/11/2026: 600 € in 4 mesi.
    expect(
      accantonatoAllaPrimaScadenza({ importo: 600, frequenzaMesi: 12, scadenza: '2027-03-31', oggi: '2026-11-19' })
    ).toBeCloseTo(600, 2);
  });

  it('con un ciclo intero davanti il fondo è completo', () => {
    expect(
      accantonatoAllaPrimaScadenza({ importo: 600, frequenzaMesi: 12, scadenza: fineDelMese('2027-11'), oggi: '2026-11-19' })
    ).toBeCloseTo(600, 2);
  });

  it('frequenza di 6 mesi, scadenza fra 2 mesi: tutto, in 2 mesi', () => {
    expect(
      accantonatoAllaPrimaScadenza({ importo: 300, frequenzaMesi: 6, scadenza: '2027-01-31', oggi: '2026-11-19' })
    ).toBeCloseTo(300, 2);
  });

  it('scadenza nel mese in corso: ancora niente', () => {
    expect(
      accantonatoAllaPrimaScadenza({ importo: 600, frequenzaMesi: 12, scadenza: '2026-11-30', oggi: '2026-11-19' })
    ).toBe(0);
  });
});
