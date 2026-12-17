import { describe, it, expect } from 'vitest';
import {
  conSuConto,
  daSpostareCassetto,
  riservatoObiettivo,
  sulConto,
  type SpostatoCassetto,
} from '@/lib/calculations/cassettiSuConto';
import { accantonatoObiettivo } from '@/lib/calculations/accantonato';
import { computeDisponibileLibero, riservatoObiettivi } from '@/lib/calculations/disponibile';
import type { BudgetGoal } from '@/lib/types';

// I tre cassetti dell'auto come sono nel database (dicembre 2026), tutti sul conto risparmio.
const tagliando: BudgetGoal = {
  id: 'tag', nome: 'Tagliando', importoTarget: 250, modalita: 'dilazionato', scadenza: '2027-09-14', categoriaId: null,
  ricorrente: false, frequenzaMesi: null, stato: 'aperto', createdAt: '2026-12-12', accantonaDa: null, accountId: 'tr',
};
const bollo: BudgetGoal = {
  ...tagliando, id: 'bol', nome: 'Bollo auto', importoTarget: 160, scadenza: '2027-08-31', ricorrente: true, frequenzaMesi: 12,
  accantonaDa: '2026-12-12',
};
const revisione: BudgetGoal = { ...tagliando, id: 'rev', nome: 'Revisione auto', importoTarget: 80, scadenza: '2027-12-01' };

const GEN = new Date(2027, 0, 5);
const DIC = new Date(2026, 11, 17);
const FEB = new Date(2027, 1, 3);

const sp = (goalId: string, importo: number, data: string, aAccountId: string | null = 'tr'): SpostatoCassetto => ({
  goalId,
  aAccountId,
  importo,
  data,
});

describe('daSpostareCassetto', () => {
  it('a gennaio chiede la prima rata; a dicembre ancora niente', () => {
    expect(daSpostareCassetto({ ...tagliando, suConto: { accountId: 'tr', spostato: 0 } }, GEN)).toBe(27.78);
    expect(daSpostareCassetto({ ...bollo, suConto: { accountId: 'tr', spostato: 0 } }, GEN)).toBe(13.33);
    expect(daSpostareCassetto({ ...revisione, suConto: { accountId: 'tr', spostato: 0 } }, GEN)).toBe(6.67);
    expect(daSpostareCassetto({ ...tagliando, suConto: { accountId: 'tr', spostato: 0 } }, DIC)).toBe(0);
  });

  it('dopo lo spostamento non chiede più niente fino al mese dopo', () => {
    expect(daSpostareCassetto({ ...tagliando, suConto: { accountId: 'tr', spostato: 27.78 } }, GEN)).toBe(0);
    expect(daSpostareCassetto({ ...tagliando, suConto: { accountId: 'tr', spostato: 27.78 } }, FEB)).toBe(27.78);
  });

  it('se ci si scorda, il mese dopo chiede anche quello arretrato', () => {
    expect(daSpostareCassetto({ ...tagliando, suConto: { accountId: 'tr', spostato: 0 } }, FEB)).toBe(55.56);
  });

  it('pagato il meccanico con i soldi del conto, non chiede più niente', () => {
    const settembre = new Date(2027, 8, 10);
    const pagato = { ...tagliando, specoCollegato: 250, suConto: { accountId: 'tr', spostato: 250 } };
    expect(daSpostareCassetto(pagato, settembre)).toBe(0);
  });

  it('una spesa pagata dal conto di tutti i giorni prima di spostare: chiede solo quello che manca', () => {
    const goal = { ...tagliando, importoTarget: 300, scadenza: '2027-12-12', specoCollegato: 50, suConto: { accountId: 'tr', spostato: 0 } };
    // 3 mesi su 12 di 300 = 75, meno i 50 già spesi
    expect(daSpostareCassetto(goal, new Date(2027, 2, 15))).toBe(25);
  });

  it('un cassetto senza conto non chiede niente', () => {
    expect(daSpostareCassetto(tagliando, GEN)).toBe(0);
  });

  it('un cassetto chiuso non chiede niente', () => {
    expect(daSpostareCassetto({ ...tagliando, stato: 'chiuso', suConto: { accountId: 'tr', spostato: 0 } }, GEN)).toBe(0);
  });
});

describe('riservatoObiettivo', () => {
  it('sul conto: toglie dal disponibile solo quello ancora da spostare', () => {
    expect(riservatoObiettivo({ ...tagliando, suConto: { accountId: 'tr', spostato: 0 } }, FEB)).toBe(55.56);
    expect(riservatoObiettivo({ ...tagliando, suConto: { accountId: 'tr', spostato: 55.56 } }, FEB)).toBe(0);
  });

  it('senza conto è il riservato di sempre', () => {
    expect(riservatoObiettivo(tagliando, FEB)).toBe(accantonatoObiettivo(tagliando, FEB));
  });

  it('sul conto le conferme di "Ho messo da parte" non contano', () => {
    const conConferma = { ...tagliando, versatoNellaFinestra: 0, suConto: { accountId: 'tr', spostato: 0 } };
    expect(riservatoObiettivo(conConferma, FEB)).toBe(55.56);
  });

  it('il disponibile non conta due volte i soldi già spostati', () => {
    const conti = [{ saldoAttuale: 1000, contaInDisponibile: true }, { saldoAttuale: 55.56, contaInDisponibile: false }];
    const goals = [{ ...tagliando, suConto: { accountId: 'tr', spostato: 55.56 } }];
    expect(riservatoObiettivi(goals, FEB)).toBe(0);
    expect(computeDisponibileLibero(conti, goals, FEB)).toBe(1000);
  });
});

describe('sulConto', () => {
  it('quanto è già sul conto: lo spostato meno lo speso', () => {
    expect(sulConto({ ...tagliando, specoCollegato: 20, suConto: { accountId: 'tr', spostato: 55.56 } })).toBe(35.56);
    expect(sulConto({ ...tagliando, specoCollegato: 80, suConto: { accountId: 'tr', spostato: 55.56 } })).toBe(0);
    expect(sulConto(tagliando)).toBe(0);
  });
});

describe('conSuConto', () => {
  const fuori = new Set(['tr']);

  it('somma gli spostamenti del cassetto verso il suo conto, dentro la finestra', () => {
    const spostati = [
      sp('tag', 27.78, '2027-01-02'),
      sp('tag', 10, '2027-01-03', 'altro'),
      sp('bol', 13.33, '2027-01-02'),
      // prima dell'inizio del ciclo del bollo (31 agosto escluso): non conta
      sp('bol', 99, '2026-08-31'),
    ];
    const [t, b] = conSuConto([tagliando, bollo], spostati, fuori, GEN);
    expect(t.suConto).toEqual({ accountId: 'tr', spostato: 27.78 });
    expect(b.suConto).toEqual({ accountId: 'tr', spostato: 13.33 });
  });

  it('dopo la scadenza uno spostamento in ritardo conta lo stesso', () => {
    const [t] = conSuConto([tagliando], [sp('tag', 250, '2027-10-01')], fuori, new Date(2027, 9, 2));
    expect(t.suConto?.spostato).toBe(250);
  });

  it('conto nel disponibile, archiviato o assente: il cassetto resta come prima', () => {
    const [a, b] = conSuConto([{ ...tagliando, accountId: 'cor' }, { ...bollo, accountId: null }], [], fuori, GEN);
    expect(a.suConto).toBeNull();
    expect(b.suConto).toBeNull();
  });

  it('se gli spostamenti non si leggono il cassetto resta come prima (riservato per intero)', () => {
    const [t] = conSuConto([tagliando], null, fuori, GEN);
    expect(t.suConto).toBeNull();
  });

  it('un cassetto con dati incompleti non rompe niente', () => {
    const [t] = conSuConto([{ ...tagliando, scadenza: null }], [], fuori, GEN);
    expect(t.suConto).toEqual({ accountId: 'tr', spostato: 0 });
  });
});
