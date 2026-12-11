import { describe, it, expect, vi } from 'vitest';
import {
  getSpeseFisse,
  getUltimiRegistrati,
  getUltimoRegistrato,
  getAddebitiRecenti,
  registraDovuti,
  creaSpesaFissa,
  modificaSpesaFissa,
  fermaSpesaFissa,
  spostaPerSpesaFissa,
  getSpostatoFisse,
} from '@/lib/data/speseFisse';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Call = { table: string; method: string; args: unknown[] };
type Res = { data: unknown; error: unknown };

function fake(results: Record<string, Res>, rpcResults: ((name: string, args: any) => Res) | Res = { data: null, error: null }) {
  const calls: Call[] = [];
  const order: string[] = [];
  const from = vi.fn((table: string) => {
    const result = results[table] ?? { data: null, error: null };
    const b: any = {};
    for (const m of ['select', 'insert', 'update', 'eq', 'gte', 'not', 'order', 'limit']) {
      b[m] = (...args: unknown[]) => {
        calls.push({ table, method: m, args });
        if (m === 'update' || m === 'insert') order.push(`${m}:${table}`);
        return b;
      };
    }
    b.single = () => Promise.resolve(result);
    b.then = (res: (v: unknown) => void) => res(result);
    return b;
  });
  const rpc = vi.fn((name: string, args: any) => {
    order.push(`rpc:${name}`);
    const r = typeof rpcResults === 'function' ? rpcResults(name, args) : rpcResults;
    return Promise.resolve(r);
  });
  return { client: { from, rpc } as any, calls, rpc, order };
}
const arg = (calls: Call[], table: string, m: string) => calls.find((c) => c.table === table && c.method === m)?.args;

const riga = {
  id: 'f1', nome: 'Netflix', importo: '12.99', frequenza_mesi: 1, primo_addebito: '2026-01-15',
  giorno_addebito: 15, importi_rate: null, account_id: 'a1', categoria_id: 'c1', stato: 'attiva',
  creata_il: '2026-01-01', fermata_il: null, modificata_il: '2026-01-01',
};

describe('getSpeseFisse', () => {
  it('mappa le colonne e converte i numeri', async () => {
    const { client } = fake({ spese_fisse: { data: [riga, { ...riga, id: 'f2', importo: 30, frequenza_mesi: 6, importi_rate: ['10.5', 20], stato: 'fermata', fermata_il: '2026-03-01' }], error: null } });
    const r = await getSpeseFisse(client);
    expect(r[0]).toEqual({
      id: 'f1', nome: 'Netflix', importo: 12.99, frequenzaMesi: 1, primoAddebito: '2026-01-15', giornoAddebito: 15,
      importiRate: null, accountId: 'a1', categoriaId: 'c1', stato: 'attiva', creataIl: '2026-01-01', fermataIl: null, modificataIl: '2026-01-01',
    });
    expect(r[1].importiRate).toEqual([10.5, 20]);
    expect(r[1].fermataIl).toBe('2026-03-01');
  });
  it('rilancia l errore', async () => {
    const { client } = fake({ spese_fisse: { data: null, error: new Error('boom') } });
    await expect(getSpeseFisse(client)).rejects.toThrow('boom');
  });
});

describe('getUltimiRegistrati', () => {
  it('per voce prende la data più recente, anche se senza movimento', async () => {
    const { client } = fake({
      spese_fisse_addebiti: {
        data: [
          { spesa_fissa_id: 'f1', data: '2026-02-15', transaction_id: 't1' },
          { spesa_fissa_id: 'f1', data: '2026-03-15', transaction_id: null },
          { spesa_fissa_id: 'f2', data: '2026-01-10', transaction_id: 't2' },
        ],
        error: null,
      },
    });
    expect(await getUltimiRegistrati(client)).toEqual({ f1: '2026-03-15', f2: '2026-01-10' });
  });
  it('rilancia l errore', async () => {
    const { client } = fake({ spese_fisse_addebiti: { data: null, error: new Error('boom') } });
    await expect(getUltimiRegistrati(client)).rejects.toThrow('boom');
  });
});

describe('getUltimoRegistrato', () => {
  it('la data più recente della voce, anche senza movimento', async () => {
    const { client, calls } = fake({ spese_fisse_addebiti: { data: [{ data: '2026-12-15' }], error: null } });
    expect(await getUltimoRegistrato(client, 'f1')).toBe('2026-12-15');
    expect(arg(calls, 'spese_fisse_addebiti', 'eq')).toEqual(['spesa_fissa_id', 'f1']);
  });
  it('nessun addebito: null', async () => {
    const { client } = fake({ spese_fisse_addebiti: { data: [], error: null } });
    expect(await getUltimoRegistrato(client, 'f1')).toBeNull();
  });
  it('rilancia l errore', async () => {
    const { client } = fake({ spese_fisse_addebiti: { data: null, error: new Error('boom') } });
    await expect(getUltimoRegistrato(client, 'f1')).rejects.toThrow('boom');
  });
});

describe('getAddebitiRecenti', () => {
  it('solo righe con movimento, da una data', async () => {
    const { client, calls } = fake({
      spese_fisse_addebiti: { data: [{ spesa_fissa_id: 'f1', data: '2026-03-15', importo: '12.99', transaction_id: 't1' }], error: null },
    });
    expect(await getAddebitiRecenti(client, '2026-03-01')).toEqual([
      { spesaFissaId: 'f1', data: '2026-03-15', importo: 12.99, transactionId: 't1' },
    ]);
    expect(arg(calls, 'spese_fisse_addebiti', 'gte')).toEqual(['data', '2026-03-01']);
    expect(arg(calls, 'spese_fisse_addebiti', 'not')).toEqual(['transaction_id', 'is', null]);
  });
});

describe('registraDovuti', () => {
  const voce = (o: Record<string, unknown>) => ({ ...riga, ...o });
  it('chiama la rpc una volta per data, in ordine, e conta i creati', async () => {
    const { client, rpc } = fake(
      {
        spese_fisse: { data: [voce({})], error: null },
        spese_fisse_addebiti: { data: [{ spesa_fissa_id: 'f1', data: '2026-01-15', transaction_id: 't0' }], error: null },
      },
      () => ({ data: 'tx', error: null })
    );
    const n = await registraDovuti(client, '2026-04-20');
    expect(n).toBe(3);
    expect(rpc.mock.calls.map((c) => c)).toEqual([
      ['registra_addebito_fisso', { p_voce: 'f1', p_data: '2026-02-15', p_importo: 12.99 }],
      ['registra_addebito_fisso', { p_voce: 'f1', p_data: '2026-03-15', p_importo: 12.99 }],
      ['registra_addebito_fisso', { p_voce: 'f1', p_data: '2026-04-15', p_importo: 12.99 }],
    ]);
  });
  it('non conta le rpc che tornano null (già registrato)', async () => {
    const { client } = fake(
      { spese_fisse: { data: [voce({ modificata_il: '2026-04-01' })], error: null }, spese_fisse_addebiti: { data: [], error: null } },
      () => ({ data: null, error: null })
    );
    expect(await registraDovuti(client, '2026-04-20')).toBe(0);
  });
  it('un errore su una voce non ferma le altre e salta le sue date rimaste', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client, rpc } = fake(
      {
        spese_fisse: { data: [voce({ id: 'f1', modificata_il: '2026-01-01' }), voce({ id: 'f2', modificata_il: '2026-03-01' })], error: null },
        spese_fisse_addebiti: { data: [], error: null },
      },
      (_n, a) => (a.p_voce === 'f1' ? { data: null, error: new Error('conto non valido') } : { data: 'tx', error: null })
    );
    const n = await registraDovuti(client, '2026-04-20');
    expect(n).toBe(2);
    expect(rpc.mock.calls.filter((c) => c[1].p_voce === 'f1')).toHaveLength(1);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
  it('senza voci torna 0 e non legge il registro', async () => {
    const { client, calls, rpc } = fake({ spese_fisse: { data: [], error: null } });
    expect(await registraDovuti(client, '2026-04-20')).toBe(0);
    expect(calls.some((c) => c.table === 'spese_fisse_addebiti')).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('solo voci fermate senza addebiti dovuti: non legge il registro', async () => {
    const { client, calls } = fake({ spese_fisse: { data: [voce({ stato: 'fermata', fermata_il: '2026-01-01', modificata_il: '2026-01-01' })], error: null } });
    expect(await registraDovuti(client, '2026-04-20')).toBe(0);
    expect(calls.some((c) => c.table === 'spese_fisse_addebiti')).toBe(false);
  });
  it('se non legge le voci lancia', async () => {
    const { client } = fake({ spese_fisse: { data: null, error: new Error('boom') } });
    await expect(registraDovuti(client, '2026-04-20')).rejects.toThrow('boom');
  });
  it('se non legge il registro lancia', async () => {
    const { client } = fake({ spese_fisse: { data: [voce({})], error: null }, spese_fisse_addebiti: { data: null, error: new Error('boom') } });
    await expect(registraDovuti(client, '2026-04-20')).rejects.toThrow('boom');
  });
});

describe('creaSpesaFissa', () => {
  it('inserisce in snake_case con date di oggi e torna l id', async () => {
    const { client, calls } = fake({ spese_fisse: { data: { id: 'nuova' }, error: null } });
    const id = await creaSpesaFissa(
      client,
      { nome: 'Netflix', importo: 12.99, frequenzaMesi: 1, primoAddebito: '2026-05-15', giornoAddebito: 15, importiRate: null, accountId: 'a1', categoriaId: null },
      '2026-04-20'
    );
    expect(id).toBe('nuova');
    expect(arg(calls, 'spese_fisse', 'insert')![0]).toEqual({
      nome: 'Netflix', importo: 12.99, frequenza_mesi: 1, primo_addebito: '2026-05-15', giorno_addebito: 15,
      importi_rate: null, account_id: 'a1', categoria_id: null, stato: 'attiva', creata_il: '2026-04-20', modificata_il: '2026-04-20',
    });
  });
  it('rilancia l errore', async () => {
    const { client } = fake({ spese_fisse: { data: null, error: new Error('boom') } });
    await expect(
      creaSpesaFissa(client, { nome: 'x', importo: 1, frequenzaMesi: 1, primoAddebito: '2026-05-15', giornoAddebito: 15, importiRate: null, accountId: null, categoriaId: null }, '2026-04-20')
    ).rejects.toThrow('boom');
  });
});

describe('modificaSpesaFissa', () => {
  it('scrive solo i campi dati più modificata_il', async () => {
    const { client, calls } = fake({ spese_fisse: { data: null, error: null } });
    await modificaSpesaFissa(client, 'f1', { importo: 15, giornoAddebito: 20, importiRate: [1, 2] }, '2026-04-20');
    expect(arg(calls, 'spese_fisse', 'update')![0]).toEqual({ importo: 15, giorno_addebito: 20, importi_rate: [1, 2], modificata_il: '2026-04-20' });
    expect(arg(calls, 'spese_fisse', 'eq')).toEqual(['id', 'f1']);
  });
  it('una nuova data di partenza riporta anche creata_il', async () => {
    const { client, calls } = fake({ spese_fisse: { data: null, error: null } });
    await modificaSpesaFissa(client, 'f1', { primoAddebito: '2026-06-01', creataIl: '2026-04-20' }, '2026-04-20');
    expect(arg(calls, 'spese_fisse', 'update')![0]).toEqual({ primo_addebito: '2026-06-01', creata_il: '2026-04-20', modificata_il: '2026-04-20' });
  });
  it('rilancia l errore', async () => {
    const { client } = fake({ spese_fisse: { data: null, error: new Error('boom') } });
    await expect(modificaSpesaFissa(client, 'f1', { nome: 'x' }, '2026-04-20')).rejects.toThrow('boom');
  });
});

describe('fermaSpesaFissa', () => {
  it('registra i dovuti prima di fermare', async () => {
    const { client, calls, order } = fake(
      { spese_fisse: { data: [riga], error: null }, spese_fisse_addebiti: { data: [], error: null } },
      () => ({ data: 'tx', error: null })
    );
    await fermaSpesaFissa(client, 'f1', '2026-01-20');
    expect(order.indexOf('rpc:registra_addebito_fisso')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('rpc:registra_addebito_fisso')).toBeLessThan(order.indexOf('update:spese_fisse'));
    expect(arg(calls, 'spese_fisse', 'update')![0]).toEqual({ stato: 'fermata', fermata_il: '2026-01-20' });
    expect(arg(calls, 'spese_fisse', 'eq')).toEqual(['id', 'f1']);
  });
});

describe('spostaPerSpesaFissa', () => {
  it('manda i parametri giusti', async () => {
    const { client, rpc } = fake({}, { data: 's-1', error: null });
    await expect(spostaPerSpesaFissa(client, { spesaFissaId: 'f1', daAccountId: 'a2', importo: 38, data: '2026-04-20' })).resolves.toBe('s-1');
    expect(rpc).toHaveBeenCalledWith('sposta_per_spesa_fissa', { p_voce: 'f1', p_da: 'a2', p_importo: 38, p_data: '2026-04-20' });
  });
  it('rilancia l errore', async () => {
    const { client } = fake({}, { data: null, error: new Error('boom') });
    await expect(spostaPerSpesaFissa(client, { spesaFissaId: 'f1', daAccountId: 'a2', importo: 38, data: '2026-04-20' })).rejects.toThrow('boom');
  });
});

describe('getSpostatoFisse', () => {
  it('solo spostamenti di spese fisse, da una data', async () => {
    const { client, calls } = fake({ spostamenti: { data: [{ spesa_fissa_id: 'f1', importo: '38.00', data: '2026-04-20' }], error: null } });
    expect(await getSpostatoFisse(client, '2026-04-01')).toEqual([{ spesaFissaId: 'f1', importo: 38, data: '2026-04-20' }]);
    expect(arg(calls, 'spostamenti', 'gte')).toEqual(['data', '2026-04-01']);
    expect(arg(calls, 'spostamenti', 'not')).toEqual(['spesa_fissa_id', 'is', null]);
  });
});
