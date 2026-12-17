import { describe, it, expect, vi, afterEach } from 'vitest';
import * as spostamentiData from '@/lib/data/spostamenti';
import { loadHomeData } from '@/lib/loadHomeData';
import { createFakeDb } from './helpers/fakeDb';

afterEach(() => vi.restoreAllMocks());

const GENNAIO = new Date('2027-01-05T12:00:00Z');
const DICEMBRE = new Date('2026-12-17T12:00:00Z');

const corrente = { id: 'cor', user_id: 'A', household_id: null, nome: 'Crédit Agricole', saldo_attuale: 1000, conta_in_disponibile: true, target_saldo: null };
const trade = { id: 'tr', user_id: 'A', household_id: null, nome: 'Trade Republic', saldo_attuale: 190, conta_in_disponibile: false, target_saldo: null };
const goal = (extra: Record<string, unknown>) => ({
  user_id: 'A', household_id: null, modalita: 'dilazionato', categoria_id: null, ricorrente: false, frequenza_mesi: null,
  stato: 'aperto', created_at: '2026-12-12T10:00:00Z', accantona_da: null, ruolo: null, account_id: 'tr', ...extra,
});
const tagliando = goal({ id: 'tag', nome: 'Tagliando', importo_target: 250, scadenza: '2027-09-14' });
const bollo = goal({ id: 'bol', nome: 'Bollo auto', importo_target: 160, scadenza: '2027-08-31', ricorrente: true, frequenza_mesi: 12, accantona_da: '2026-12-12' });
const revisione = goal({ id: 'rev', nome: 'Revisione auto', importo_target: 80, scadenza: '2027-12-01' });
const assicurazione = {
  id: 'ass', user_id: 'A', nome: 'Assicurazione auto', importo: 241.06, frequenza_mesi: 6, primo_addebito: '2027-06-12', giorno_addebito: 12,
  importi_rate: null, account_id: 'tr', categoria_id: null, stato: 'attiva', creata_il: '2026-12-12', fermata_il: null, modificata_il: '2026-12-12',
};
// Il 17 dicembre l'assicurazione di dicembre è già spostata.
const spostataDicembre = { id: 's0', user_id: 'A', da_account_id: 'cor', a_account_id: 'tr', importo: 40.18, data: '2026-12-17', created_at: '2026-12-17T10:00:00Z', spesa_fissa_id: 'ass', goal_id: null };

function db(extra: Record<string, Record<string, unknown>[]> = {}) {
  return createFakeDb(
    {
      accounts: [corrente, trade],
      budget_goals: [tagliando, bollo, revisione],
      transactions: [],
      categories: [],
      spese_fisse: [assicurazione],
      spese_fisse_addebiti: [],
      spostamenti: [spostataDicembre],
      ...extra,
    },
    { userId: 'A', membri: {} }
  );
}

const spostato = (id: string, extra: Record<string, unknown>) => ({
  id, user_id: 'A', da_account_id: 'cor', a_account_id: 'tr', data: '2027-01-05', created_at: '2027-01-05T10:00:00Z',
  spesa_fissa_id: null, goal_id: null, ...extra,
});

describe('loadHomeData: cassetti su un conto fuori dal disponibile', () => {
  it('a gennaio una scheda sola: 87,96 € sul Trade Republic, assicurazione compresa', async () => {
    const d = await loadHomeData(db().client, GENNAIO, null);
    expect(d.riservati.obiettivi).toBeCloseTo(47.78, 2);
    expect(d.riservati.fisse).toBeCloseTo(40.18, 2);
    expect(d.prossimo).toMatchObject({
      tipo: 'sposta',
      href: '/?sposta=conto-tr',
      testo: 'Sposta 87,96 € sul Trade Republic per Assicurazione auto, Bollo auto, Tagliando e Revisione auto.',
    });
    expect(d.prossimoDati.sposta).toHaveLength(1);
    expect(d.spostaConti).toHaveLength(1);
    expect(d.spostaConti[0]).toMatchObject({ accountId: 'tr', totale: 87.96 });
  });

  it('dopo il bonifico non chiede più niente e il disponibile non toglie due volte', async () => {
    const fatto = [
      spostataDicembre,
      spostato('s1', { importo: 40.18, spesa_fissa_id: 'ass' }),
      spostato('s2', { importo: 13.33, goal_id: 'bol' }),
      spostato('s3', { importo: 27.78, goal_id: 'tag' }),
      spostato('s4', { importo: 6.67, goal_id: 'rev' }),
    ];
    const d = await loadHomeData(db({ spostamenti: fatto }).client, GENNAIO, null);
    expect(d.riservati.obiettivi).toBe(0);
    expect(d.riservati.fisse).toBe(0);
    expect(d.prossimo).toBeNull();
    expect(d.spostaConti).toEqual([]);
    expect(d.disponibileReale).toBeCloseTo(1000, 2);
    expect(d.goals.find((g) => g.id === 'tag')).toMatchObject({ riservato: 0, suConto: { accountId: 'tr', spostato: 27.78 } });
  });

  it('a dicembre non c\'è niente da spostare', async () => {
    const d = await loadHomeData(db().client, DICEMBRE, null);
    expect(d.riservati.obiettivi).toBe(0);
    expect(d.prossimo).toBeNull();
  });

  it('un cassetto senza conto resta come prima', async () => {
    const d = await loadHomeData(db({ budget_goals: [{ ...tagliando, account_id: null }], spese_fisse: [] }).client, GENNAIO, null);
    expect(d.riservati.obiettivi).toBeCloseTo(27.78, 2);
    expect(d.prossimo).toBeNull();
    expect(d.goals[0].suConto).toBeNull();
  });

  it('se gli spostamenti dei cassetti non si leggono: riservati per intero, nessuna scheda per loro', async () => {
    vi.spyOn(spostamentiData, 'leggiSpostatoCassetti').mockResolvedValue(null);
    const d = await loadHomeData(db().client, GENNAIO, null);
    expect(d.riservati.obiettivi).toBeCloseTo(47.78, 2);
    expect(d.prossimo?.href).toBe('/?sposta=fissa-ass');
  });
});
