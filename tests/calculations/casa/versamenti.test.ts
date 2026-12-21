import { describe, it, expect } from 'vitest';
import { prossimoVersamento, righeVersamento, riservaDaRighe, scadenzaDelMese, versatoInAnticipo } from '@/lib/calculations/casa/versamenti';
import type { PlanBundle } from '@/lib/data/householdPlans';
import type { PlanShare, Transfer } from '@/lib/types';

const OGGI = '2026-11-15';

const quota = (slot: number, userId: string | null, quotaMensile: number, extra: Partial<PlanShare> = {}): PlanShare => ({
  planId: 'p',
  slot,
  userId,
  displayName: `U${slot}`,
  redditoNettoMensile: 1000,
  redditoIrregolare: false,
  percentuale: null,
  inCasaDal: null,
  esceDal: null,
  quotaMensile,
  ...extra,
});

const piano = (validoDal: string, shares: PlanShare[]): PlanBundle => ({
  plan: {
    id: `p-${validoDal}`,
    householdId: 'h1',
    validoDal,
    giornoVersamento: 5,
    regola: 'proporzionale',
    cuscinettoObiettivo: 0,
    cuscinettoQuotaMensile: 0,
    arrotondamento: 10,
    totaleMensile: 0,
    createdAt: '2026-10-01T00:00:00Z',
  },
  items: [],
  shares,
});

const membri = [
  { userId: 'u1', joinedAt: '2026-09-10T10:00:00Z' },
  { userId: 'u2', joinedAt: '2026-09-12T10:00:00Z' },
];

const vers = (extra: Partial<Transfer>): Transfer => ({
  id: 't',
  householdId: 'h1',
  userId: 'u2',
  daAccountId: null,
  aAccountId: null,
  importo: 0,
  data: '2026-11-05',
  causale: 'versamento',
  beneficiarioUserId: null,
  perContoDiUserId: null,
  meseCompetenza: '2026-11-01',
  soloRegistrazione: false,
  nota: null,
  createdAt: '2026-11-05T00:00:00Z',
  ...extra,
});

const base = [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603)])];
const run = (userId: string, transfers: Transfer[] = [], piani = base, m = membri) =>
  righeVersamento({ userId, oggi: OGGI, piani, membri: m, transfers });

describe('righeVersamento', () => {
  it('u2 con un versamento proprio di 300 per novembre', () => {
    const r = run('u2', [vers({ importo: 300 })]);
    expect(r).toEqual([
      { mese: '2026-10-01', atteso: 603, versato: 0, mancano: 603 },
      { mese: '2026-11-01', atteso: 603, versato: 300, mancano: 303 },
    ]);
    expect(riservaDaRighe(r)).toBe(906);
  });

  it('u1 con 777 per ottobre e per novembre non ha arretrati', () => {
    const r = run('u1', [
      vers({ userId: 'u1', importo: 777, meseCompetenza: '2026-10-01' }),
      vers({ userId: 'u1', importo: 777 }),
    ]);
    expect(riservaDaRighe(r)).toBe(0);
  });

  it('un versamento per conto di chiude l arretrato di u2', () => {
    const t = vers({ userId: 'u1', perContoDiUserId: 'u2', importo: 603, meseCompetenza: '2026-10-01' });
    expect(run('u2', [t])[0]).toMatchObject({ mese: '2026-10-01', versato: 603, mancano: 0 });
    expect(run('u1', [t])[0]).toMatchObject({ mese: '2026-10-01', versato: 0, mancano: 777 });
  });

  it('un versamento di restituzione non conta come quota', () => {
    const t = vers({ userId: 'u2', beneficiarioUserId: 'u1', importo: 603, meseCompetenza: '2026-10-01' });
    expect(run('u2', [t])[0]).toMatchObject({ versato: 0, mancano: 603 });
  });

  it('un segnaposto senza utente rende il piano non attivo: nessuna riga', () => {
    const p = [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, null, 603)])];
    expect(run('u1', [], p)).toEqual([]);
  });

  it('una posizione a 0% ha righe con atteso 0', () => {
    const p = [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603), quota(3, 'u3', 0)])];
    const m = [...membri, { userId: 'u3', joinedAt: '2026-09-15T10:00:00Z' }];
    expect(run('u3', [], p, m).map((x) => [x.mese, x.atteso, x.mancano])).toEqual([
      ['2026-10-01', 0, 0],
      ['2026-11-01', 0, 0],
    ]);
  });

  it('inCasaDal nel mese successivo toglie le righe prima', () => {
    const p = [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603, { inCasaDal: '2026-11-01' })])];
    expect(run('u2', [], p).map((r) => r.mese)).toEqual(['2026-11-01']);
  });

  it('esceDal 2026-11-01 toglie novembre e lascia ottobre', () => {
    const p = [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603, { esceDal: '2026-11-01' })])];
    expect(run('u2', [], p).map((r) => r.mese)).toEqual(['2026-10-01']);
  });

  it('chi entra a novembre ha solo novembre e l ottobre dell altro non conta', () => {
    const m = [membri[0], { userId: 'u2', joinedAt: '2026-11-03T10:00:00Z' }];
    expect(run('u1', [], base, m).map((r) => r.mese)).toEqual(['2026-11-01']);
    expect(run('u2', [], base, m).map((r) => r.mese)).toEqual(['2026-11-01']);
  });

  it('una versione di piano cambiata a metà storia usa la quota giusta per mese', () => {
    const p = [
      piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603)]),
      piano('2026-11-01', [quota(1, 'u1', 700), quota(2, 'u2', 680)]),
    ];
    expect(run('u2', [], p).map((r) => r.atteso)).toEqual([603, 680]);
  });

  it('solo registrazione chiude la riserva', () => {
    const t = vers({ importo: 603, meseCompetenza: '2026-10-01', soloRegistrazione: true });
    expect(run('u2', [t])[0]).toMatchObject({ versato: 603, mancano: 0 });
  });

  it('senza piani non ci sono righe', () => {
    expect(run('u1', [], [])).toEqual([]);
  });
});

describe('righeVersamento: saldo_iniziale', () => {
  it('non entra nei versamenti del mese (ne per il debitore ne per il creditore)', () => {
    const s = vers({ causale: 'saldo_iniziale', userId: 'u1', beneficiarioUserId: 'u1', perContoDiUserId: 'u2', importo: 500, soloRegistrazione: true, meseCompetenza: null });
    expect(run('u2', [s])).toEqual(run('u2', []));
    expect(run('u1', [s])).toEqual(run('u1', []));
  });
});

describe('prossimoVersamento', () => {
  const soloU1 = [{ userId: 'u1', joinedAt: '2026-09-10T10:00:00Z' }];
  const pianoGennaio = { ...piano('2027-01-01', [quota(1, 'u1', 1030)]), plan: { ...piano('2027-01-01', []).plan, giornoVersamento: 1 } };

  it('a dicembre la quota di gennaio non ancora versata, con la sua scadenza', () => {
    const p = prossimoVersamento({ userId: 'u1', oggi: '2026-12-14', piani: [pianoGennaio], membri: soloU1, transfers: [] });
    expect(p).toEqual({ riga: { mese: '2027-01-01', atteso: 1030, versato: 0, mancano: 1030 }, scadenza: '2027-01-01' });
  });

  it('un versamento già fatto per gennaio riduce quello che manca', () => {
    const t = vers({ userId: 'u1', importo: 500, meseCompetenza: '2027-01-01', data: '2026-12-20' });
    const p = prossimoVersamento({ userId: 'u1', oggi: '2026-12-14', piani: [pianoGennaio], membri: soloU1, transfers: [t] });
    expect(p?.riga.mancano).toBe(530);
  });

  it('la scadenza usa il giorno del versamento del piano, al massimo la fine del mese', () => {
    const p5 = prossimoVersamento({ userId: 'u2', oggi: OGGI, piani: [piano('2026-10-01', [quota(1, 'u1', 777), quota(2, 'u2', 603)])], membri, transfers: [] });
    expect(p5?.scadenza).toBe('2026-12-05');
    const p31 = { ...pianoGennaio, plan: { ...pianoGennaio.plan, validoDal: '2026-10-01', giornoVersamento: 31 } };
    expect(prossimoVersamento({ userId: 'u1', oggi: '2027-01-20', piani: [p31], membri: soloU1, transfers: [] })?.scadenza).toBe('2027-02-28');
  });

  it('senza piano per il mese dopo, o senza quota per chi guarda: null', () => {
    expect(prossimoVersamento({ userId: 'u1', oggi: '2026-12-14', piani: [], membri: soloU1, transfers: [] })).toBeNull();
    expect(prossimoVersamento({ userId: 'u9', oggi: '2026-12-14', piani: [pianoGennaio], membri: soloU1, transfers: [] })).toBeNull();
  });
});

describe('scadenzaDelMese', () => {
  it('il giorno del piano in vigore nel mese, al massimo la fine del mese', () => {
    const p = piano('2026-10-01', [quota(1, 'u1', 777)]);
    expect(scadenzaDelMese([p], '2026-11-01')).toBe('2026-11-05');
    expect(scadenzaDelMese([{ ...p, plan: { ...p.plan, giornoVersamento: 31 } }], '2027-02-01')).toBe('2027-02-28');
  });
  it('senza piano in vigore: null', () => {
    expect(scadenzaDelMese([piano('2027-01-01', [])], '2026-12-01')).toBeNull();
  });
});

describe('versatoInAnticipo', () => {
  it('somma versamenti e crediti scalati dei mesi dopo, di tutti i membri, e lascia fuori il mese in corso', () => {
    const t = [
      vers({ importo: 377, meseCompetenza: '2026-12-01' }),
      vers({ importo: 907.95, meseCompetenza: '2027-01-01' }),
      vers({ userId: 'u1', beneficiarioUserId: 'u1', causale: 'rimborso', importo: 92.05, meseCompetenza: '2027-01-01', soloRegistrazione: true }),
    ];
    expect(versatoInAnticipo(t, '2026-12-01')).toEqual({ importo: 1000, mese: '2027-01-01' });
    // A gennaio quei soldi sono del mese in corso: tornano disponibili.
    expect(versatoInAnticipo(t, '2027-01-01')).toBeNull();
  });

  it('con più mesi davanti non dice un mese solo; senza mese di competenza non conta', () => {
    const t = [
      vers({ importo: 100, meseCompetenza: '2027-01-01' }),
      vers({ importo: 50, meseCompetenza: '2027-02-01' }),
      vers({ importo: 70, meseCompetenza: null }),
    ];
    expect(versatoInAnticipo(t, '2026-12-01')).toEqual({ importo: 150, mese: null });
  });
});
