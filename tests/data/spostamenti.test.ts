import { describe, it, expect, vi } from 'vitest';
import { getSpostamenti, sposta, annullaSpostamento } from '@/lib/data/spostamenti';

/* eslint-disable @typescript-eslint/no-explicit-any */
function fakeRpc(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn().mockResolvedValue(result);
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: any = {};
  for (const m of ['select', 'gte', 'order']) {
    builder[m] = (...args: unknown[]) => {
      calls.push({ method: m, args });
      return builder;
    };
  }
  builder.then = (res: (v: unknown) => void) => res(result);
  return { client: { rpc, from: vi.fn(() => builder) } as any, rpc, calls };
}

const OGGI = new Date('2026-11-20T10:00:00Z');
const input = { daAccountId: 'a1', aAccountId: 'a2', importo: 50, data: '2026-11-20' };

describe('getSpostamenti', () => {
  const riga = { id: 's1', da_account_id: 'a1', a_account_id: null, importo: '50.00', data: '2026-11-10', created_at: '2026-11-10T08:00:00Z', spesa_fissa_id: null };
  it('mappa le colonne', async () => {
    const { client } = fakeRpc({ data: [riga], error: null });
    expect(await getSpostamenti(client)).toEqual([
      { id: 's1', daAccountId: 'a1', aAccountId: null, importo: 50, data: '2026-11-10', createdAt: '2026-11-10T08:00:00Z', spesaFissaId: null },
    ]);
  });
  it('con da filtra per data', async () => {
    const { client, calls } = fakeRpc({ data: [], error: null });
    await getSpostamenti(client, '2026-11-01');
    expect(calls.find((c) => c.method === 'gte')!.args).toEqual(['data', '2026-11-01']);
  });
  it('rilancia l errore', async () => {
    const { client } = fakeRpc({ data: null, error: new Error('boom') });
    await expect(getSpostamenti(client)).rejects.toThrow('boom');
  });
  it('prima della migrazione 0017 (42703) rilegge senza spesa_fissa_id', async () => {
    const selezioni: string[] = [];
    const risposte = [
      { data: null, error: { code: '42703', message: 'column spostamenti.spesa_fissa_id does not exist' } },
      { data: [{ id: 's1', da_account_id: 'a1', a_account_id: null, importo: '50.00', data: '2026-11-10', created_at: '2026-11-10T08:00:00Z' }], error: null },
    ];
    const builder: any = {};
    let n = 0;
    builder.select = (c: string) => { selezioni.push(c); n += 1; return builder; };
    builder.gte = () => builder;
    builder.order = () => builder;
    builder.then = (res: (v: unknown) => void) => res(risposte[n - 1]);
    const client: any = { from: () => builder };
    expect(await getSpostamenti(client, '2026-11-01')).toEqual([
      { id: 's1', daAccountId: 'a1', aAccountId: null, importo: 50, data: '2026-11-10', createdAt: '2026-11-10T08:00:00Z', spesaFissaId: null },
    ]);
    expect(selezioni).toHaveLength(2);
    expect(selezioni[0]).toContain('spesa_fissa_id');
    expect(selezioni[1]).not.toContain('spesa_fissa_id');
  });
  it('un altro errore non fa nessun secondo tentativo', async () => {
    const { client } = fakeRpc({ data: null, error: { code: '42501', message: 'nope' } });
    await expect(getSpostamenti(client)).rejects.toMatchObject({ code: '42501' });
    expect(client.from).toHaveBeenCalledTimes(1);
  });
});

describe('sposta', () => {
  it('manda i parametri giusti a sposta_soldi', async () => {
    const { client, rpc } = fakeRpc({ data: 's-1', error: null });
    await expect(sposta(client, input, OGGI)).resolves.toBe('s-1');
    expect(rpc).toHaveBeenCalledWith('sposta_soldi', { p_da: 'a1', p_a: 'a2', p_importo: 50, p_data: '2026-11-20' });
  });
  it.each([
    ['da = a', { ...input, aAccountId: 'a1' }],
    ['data futura', { ...input, data: '2026-11-21' }],
    ['data inesistente', { ...input, data: '2026-02-30' }],
    ['importo 0', { ...input, importo: 0 }],
    ['importo NaN', { ...input, importo: NaN }],
    ['importo 1e9', { ...input, importo: 1e9 }],
  ])('rifiuta %s senza chiamare la rpc', async (_n, i) => {
    const { client, rpc } = fakeRpc({ data: 'x', error: null });
    await expect(sposta(client, i, OGGI)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('rilancia l errore del database', async () => {
    const { client } = fakeRpc({ data: null, error: new Error('conto non tuo') });
    await expect(sposta(client, input, OGGI)).rejects.toThrow('conto non tuo');
  });
});

describe('annullaSpostamento', () => {
  it('chiama annulla_spostamento e torna le righe', async () => {
    const { client, rpc } = fakeRpc({ data: 1, error: null });
    await expect(annullaSpostamento(client, 's1')).resolves.toBe(1);
    expect(rpc).toHaveBeenCalledWith('annulla_spostamento', { p_id: 's1' });
  });
  it('rilancia l errore', async () => {
    const { client } = fakeRpc({ data: null, error: new Error('no') });
    await expect(annullaSpostamento(client, 's1')).rejects.toThrow('no');
  });
});
