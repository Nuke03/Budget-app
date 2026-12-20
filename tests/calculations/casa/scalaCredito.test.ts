import { describe, it, expect } from 'vitest';
import { ripartisciCredito } from '@/lib/calculations/casa/scalaCredito';
import { righeVersamento } from '@/lib/calculations/casa/versamenti';
import { creditoMembro } from '@/lib/calculations/casa/crediti';
import type { PlanBundle } from '@/lib/data/householdPlans';
import type { Transfer } from '@/lib/types';

const riga = (mese: string, atteso: number, versato: number) => ({ mese, atteso, versato, mancano: Math.max(0, atteso - versato) });
const gennaio = { riga: riga('2027-01-01', 1000, 0), scadenza: '2027-01-01' };

describe('ripartisciCredito', () => {
  it('prima chiude il mese in corso, poi scala dal mese dopo', () => {
    expect(ripartisciCredito(105.05, [riga('2026-12-01', 390, 377)], gennaio)).toEqual([
      { mese: '2026-12-01', importo: 13, resta: 0 },
      { mese: '2027-01-01', importo: 92.05, resta: 907.95 },
    ]);
  });

  it('il mese più vecchio viene prima', () => {
    const righe = [riga('2026-12-01', 390, 0), riga('2026-11-01', 300, 250)];
    expect(ripartisciCredito(60, righe, gennaio).map((p) => [p.mese, p.importo])).toEqual([
      ['2026-11-01', 50],
      ['2026-12-01', 10],
    ]);
  });

  it('non scala mai più di quanto manca: il resto rimane credito', () => {
    const parti = ripartisciCredito(1500, [riga('2026-12-01', 390, 377)], gennaio);
    expect(parti.reduce((s, p) => s + p.importo, 0)).toBe(1013);
  });

  it('senza credito o senza quote da coprire: niente da scalare', () => {
    expect(ripartisciCredito(0, [riga('2026-12-01', 390, 377)], gennaio)).toEqual([]);
    expect(ripartisciCredito(50, [riga('2026-12-01', 390, 390)], null)).toEqual([]);
  });
});

describe('il credito scalato nei registri', () => {
  const scalato: Transfer = {
    id: 's', householdId: 'h1', userId: 'u1', daAccountId: null, aAccountId: null, importo: 13, data: '2026-12-20',
    causale: 'rimborso', beneficiarioUserId: 'u1', perContoDiUserId: null, meseCompetenza: '2026-12-01',
    soloRegistrazione: true, nota: null, createdAt: '2026-12-20T10:00:00Z',
  };
  const versato: Transfer = { ...scalato, id: 'v', importo: 377, causale: 'versamento', beneficiarioUserId: null, soloRegistrazione: false };
  const piano = {
    plan: { id: 'p', householdId: 'h1', validoDal: '2026-12-01', giornoVersamento: 1 },
    items: [],
    shares: [{ planId: 'p', slot: 1, userId: 'u1', quotaMensile: 390, inCasaDal: null, esceDal: null }],
  } as unknown as PlanBundle;
  const input = { userId: 'u1', oggi: '2026-12-20', piani: [piano], membri: [{ userId: 'u1', joinedAt: '2026-11-09T10:00:00Z' }] };

  it('conta come quota versata del suo mese', () => {
    expect(righeVersamento({ ...input, transfers: [versato, scalato] })).toEqual([
      { mese: '2026-12-01', atteso: 390, versato: 390, mancano: 0 },
    ]);
  });

  it('una rinuncia senza mese non copre nessuna quota', () => {
    expect(righeVersamento({ ...input, transfers: [versato, { ...scalato, meseCompetenza: null }] })[0].mancano).toBe(13);
  });

  it('toglie la stessa cifra dal credito', () => {
    expect(creditoMembro('u1', [{ tipo: 'expense', importo: 105.05, pagataDaUserId: 'u1' }], [versato, scalato])).toBe(92.05);
  });
});
