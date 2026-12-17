import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fisseData from '@/lib/data/speseFisse';
import { loadHomeData } from '@/lib/loadHomeData';
import { createFakeDb } from './helpers/fakeDb';

const TODAY = new Date('2026-11-15T12:00:00Z');
afterEach(() => vi.restoreAllMocks());

const corrente = { id: 'cor', user_id: 'A', household_id: null, nome: 'Corrente', saldo_attuale: 1000, conta_in_disponibile: true, target_saldo: null };
const riserva = { id: 'ris', user_id: 'A', household_id: null, nome: 'Conto riserva', saldo_attuale: 500, conta_in_disponibile: false, target_saldo: null };
const archiviato = { id: 'arch', user_id: 'A', household_id: null, nome: 'Vecchio', saldo_attuale: 50, conta_in_disponibile: false, target_saldo: null, archiviato: true };
const spesa = {
  id: 't1', user_id: 'A', household_id: null, tipo: 'expense', importo: 5, data: '2026-11-14', categoria_id: null,
  account_id: null, goal_id: null, descrizione: 'Caffè', nota: null, created_at: '2026-11-14T10:00:00Z', stima: false,
};
const voce = (extra: Record<string, unknown>) => ({
  id: 'x', user_id: 'A', nome: 'Voce', importo: 10, frequenza_mesi: 1, primo_addebito: '2026-12-05', giorno_addebito: 5,
  importi_rate: null, account_id: 'cor', categoria_id: null, stato: 'attiva', creata_il: '2026-11-01', fermata_il: null,
  modificata_il: '2026-11-01', created_at: '2026-11-01T10:00:00Z', ...extra,
});
const tidal = voce({ id: 't', nome: 'Tidal', importo: 10.99 });
const assicurazione = voce({
  id: 'a', nome: 'Assicurazione', importo: 230, frequenza_mesi: 6, primo_addebito: '2027-05-15', giorno_addebito: 15, account_id: 'ris',
});
const addebito = (extra: Record<string, unknown>) => ({
  id: 'ad1', spesa_fissa_id: 't', data: '2026-11-15', importo: 10.99, transaction_id: 'tx1', ...extra,
});

function db(tabelle: Record<string, Record<string, unknown>[]> = {}) {
  return createFakeDb(
    { accounts: [corrente, riserva, archiviato], budget_goals: [], transactions: [spesa], categories: [], spese_fisse: [], spese_fisse_addebiti: [], spostamenti: [], ...tabelle },
    { userId: 'A', membri: {} }
  );
}

describe('loadHomeData: spese fisse', () => {
  it('Tidal sul conto personale: il disponibile scende di 10,99', async () => {
    const senza = await loadHomeData(db().client, TODAY, null);
    const d = await loadHomeData(db({ spese_fisse: [tidal] }).client, TODAY, null);
    expect(senza.disponibileReale - d.disponibileReale).toBeCloseTo(10.99, 2);
    expect(d.riservati.fisse).toBeCloseTo(10.99, 2);
    expect(d.prossimo).toBeNull();
  });

  it('assicurazione su un conto riserva: scende di 38,33 e propone di spostare', async () => {
    const senza = await loadHomeData(db().client, TODAY, null);
    const d = await loadHomeData(db({ spese_fisse: [assicurazione] }).client, TODAY, null);
    expect(senza.disponibileReale - d.disponibileReale).toBeCloseTo(38.33, 2);
    expect(d.prossimo).toMatchObject({ tipo: 'sposta', href: '/?sposta=fissa-a' });
    expect(d.prossimo?.testo).toBe('Tra 6 mesi arriva Assicurazione (230 €): sposta 38,33 € sul Conto riserva.');
    expect(d.fisseDaSpostare).toEqual([{ voceId: 'a', nome: 'Assicurazione', accountId: 'ris', rata: 38.33 }]);
  });

  it('dopo lo spostamento di 38,33 nel mese il disponibile torna su', async () => {
    const sp = { id: 's1', da_account_id: 'cor', a_account_id: 'ris', importo: 38.33, data: '2026-11-10', created_at: '2026-11-10T10:00:00Z', spesa_fissa_id: 'a' };
    const senza = await loadHomeData(db().client, TODAY, null);
    const d = await loadHomeData(db({ spese_fisse: [assicurazione], spostamenti: [sp] }).client, TODAY, null);
    expect(d.disponibileReale).toBeCloseTo(senza.disponibileReale, 2);
    expect(d.prossimo).toBeNull();
    expect(d.fisseDaSpostare).toEqual([]);
  });

  it('una voce su un conto archiviato non pesa e non dà errore', async () => {
    const senza = await loadHomeData(db().client, TODAY, null);
    const d = await loadHomeData(db({ spese_fisse: [voce({ id: 'v', account_id: 'arch' })] }).client, TODAY, null);
    expect(d.disponibileReale).toBe(senza.disponibileReale);
    expect(d.prossimo).toBeNull();
  });

  it('una voce senza conto (eliminato) conta come nel disponibile', async () => {
    const senza = await loadHomeData(db().client, TODAY, null);
    const d = await loadHomeData(db({ spese_fisse: [tidal, voce({ id: 'v', account_id: null, importo: 20 })] }).client, TODAY, null);
    expect(senza.disponibileReale - d.disponibileReale).toBeCloseTo(30.99, 2);
  });

  it('se le letture delle spese fisse falliscono la Home va avanti con riserva 0', async () => {
    const senza = await loadHomeData(db().client, TODAY, null);
    vi.spyOn(fisseData, 'getSpeseFisse').mockRejectedValue(new Error('giù'));
    const d = await loadHomeData(db({ spese_fisse: [tidal] }).client, TODAY, null);
    expect(d.disponibileReale).toBe(senza.disponibileReale);
    expect(d.riservati.fisse).toBe(0);
    expect(d.fisseDaSpostare).toEqual([]);
  });

  it('usciteOggi: gli addebiti degli ultimi 3 giorni con il loro movimento', async () => {
    const d = await loadHomeData(
      db({
        spese_fisse: [tidal],
        spese_fisse_addebiti: [
          addebito({}),
          addebito({ id: 'ad2', data: '2026-11-13', importo: 10.99, transaction_id: 'tx2' }),
          addebito({ id: 'ad3', data: '2026-11-12', transaction_id: 'tx3' }),
          addebito({ id: 'ad4', data: '2026-11-15', transaction_id: null }),
        ],
      }).client,
      TODAY,
      null
    );
    expect(d.usciteOggi).toEqual([
      { nome: 'Tidal', importo: 10.99, transactionId: 'tx1' },
      { nome: 'Tidal', importo: 10.99, transactionId: 'tx2' },
    ]);
  });

  it('fisseRegistrate: nome, conto della voce, importo e data degli addebiti recenti col movimento', async () => {
    const d = await loadHomeData(
      db({
        spese_fisse: [tidal],
        spese_fisse_addebiti: [addebito({}), addebito({ id: 'ad4', data: '2026-11-14', transaction_id: null })],
      }).client,
      TODAY,
      null
    );
    expect(d.fisseRegistrate).toEqual([{ nome: 'Tidal', accountId: 'cor', importo: 10.99, data: '2026-11-15' }]);
  });

  it('un addebito con il movimento cancellato non compare', async () => {
    const d = await loadHomeData(db({ spese_fisse: [tidal], spese_fisse_addebiti: [addebito({ transaction_id: null })] }).client, TODAY, null);
    expect(d.usciteOggi).toEqual([]);
  });

  it('con un rientro e una spesa fissa da spostare propone quello del rientro', async () => {
    const rientro = {
      id: 'r1', user_id: 'A', household_id: null, goal_id: null, account_id: 'ris', importo: 300, mesi: 3,
      creato_il: '2026-11-01', stato: 'aperto', fermato_il: null,
    };
    const d = await loadHomeData(db({ spese_fisse: [assicurazione], rientri: [rientro] }).client, TODAY, null);
    expect(d.prossimo).toMatchObject({ tipo: 'sposta', href: '/?sposta=r1' });
  });

  it('se i soldi da spostare sono per più cose le dà tutte: i rientri, poi una scheda per conto', async () => {
    const rientro = {
      id: 'r1', user_id: 'A', household_id: null, goal_id: null, account_id: 'ris', importo: 300, mesi: 3,
      creato_il: '2026-11-01', stato: 'aperto', fermato_il: null,
    };
    const bollo = voce({
      id: 'b', nome: 'Bollo', importo: 160, frequenza_mesi: 12, primo_addebito: '2027-02-20', giorno_addebito: 20, account_id: 'ris',
    });
    const d = await loadHomeData(db({ spese_fisse: [assicurazione, bollo], rientri: [rientro] }).client, TODAY, null);
    // due spese fisse sullo stesso conto: un bonifico solo
    expect(d.prossimoDati.sposta?.map((s) => s.href)).toEqual(['/?sposta=r1', '/?sposta=conto-ris']);
  });
});
