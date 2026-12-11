import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const creaSpesaFissa = vi.fn(async (..._a: unknown[]) => 'nuova');
const modificaSpesaFissa = vi.fn(async (..._a: unknown[]) => {});
const fermaSpesaFissa = vi.fn(async (..._a: unknown[]) => {});
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
vi.mock('@/lib/utenteOLogin', () => ({ utenteOLogin: async () => ({ id: 'u1' }) }));
vi.mock('@/lib/data/speseFisse', () => ({
  creaSpesaFissa: (...a: unknown[]) => creaSpesaFissa(...a),
  modificaSpesaFissa: (...a: unknown[]) => modificaSpesaFissa(...a),
  fermaSpesaFissa: (...a: unknown[]) => fermaSpesaFissa(...a),
}));
vi.mock('@/lib/data/accounts', () => ({ getAccounts: async () => [{ id: 'c1', nome: 'Conto' }] }));
vi.mock('@/lib/data/categories', () => ({
  getCategories: async () => [
    { id: 'cat1', nome: 'Abbonamenti', tipo: 'expense', archiviata: false },
    { id: 'cat-vecchia', nome: 'Vecchia', tipo: 'expense', archiviata: true },
    { id: 'cat-entrata', nome: 'Stipendio', tipo: 'income', archiviata: false },
  ],
}));

import { creaSpesaFissaAzione, modificaSpesaFissaAzione, fermaSpesaFissaAzione } from '@/app/spese-fisse/actions';

const tidal = {
  nome: 'Tidal',
  importo: 10.99,
  frequenzaMesi: 1,
  primoAddebito: '2027-01-05',
  giornoAddebito: 5,
  importiRate: null,
  accountId: 'c1',
  categoriaId: 'cat1',
};
const assicurazione = {
  nome: 'Assicurazione',
  importo: 230,
  frequenzaMesi: 6,
  primoAddebito: '2027-03-15',
  giornoAddebito: 15,
  importiRate: [230, 190],
  accountId: 'c1',
  categoriaId: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
  vi.resetAllMocks();
});
afterEach(() => vi.useRealTimers());

describe('creaSpesaFissaAzione', () => {
  it('salva, ripulisce il nome, arrotonda e ricarica pagina e Home', async () => {
    await creaSpesaFissaAzione({ ...tidal, nome: '  Tidal  ', importo: 10.994 });
    const [, input, oggi] = creaSpesaFissa.mock.calls[0] as unknown as [unknown, unknown, string];
    expect(input).toEqual({ ...tidal, importo: 10.99 });
    expect(oggi).toBe('2026-12-11');
    expect(revalidatePath).toHaveBeenCalledWith('/spese-fisse');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });
  it('voce a rate: le rate valgono', async () => {
    await creaSpesaFissaAzione(assicurazione);
    expect(creaSpesaFissa).toHaveBeenCalledTimes(1);
  });
  it('conto e categoria possono mancare', async () => {
    await creaSpesaFissaAzione({ ...tidal, accountId: null, categoriaId: null });
    expect(creaSpesaFissa).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['frequenza 4', { frequenzaMesi: 4 }],
    ['frequenza 0', { frequenzaMesi: 0 }],
    ['importo 0', { importo: 0 }],
    ['importo negativo', { importo: -3 }],
    ['importo NaN', { importo: NaN }],
    ['importo troppo grande', { importo: 1_000_000_000 }],
    ['importo che arrotonda a zero', { importo: 0.004 }],
    ['nome vuoto', { nome: '' }],
    ['nome di soli spazi', { nome: '   ' }],
    ['nome di 61 caratteri', { nome: 'a'.repeat(61) }],
    ['giorno 0', { giornoAddebito: 0 }],
    ['giorno 32', { giornoAddebito: 32 }],
    ['giorno non intero', { giornoAddebito: 5.5 }],
    ['data inesistente', { primoAddebito: '2027-02-30' }],
    ['data scritta male', { primoAddebito: '5/1/2027' }],
    ['data oggi', { primoAddebito: '2026-12-11', giornoAddebito: 11 }],
    ['data nel passato', { primoAddebito: '2026-12-05', giornoAddebito: 5 }],
    ['giorno che non è quello della data', { giornoAddebito: 6 }],
    ['rate su voce mensile di lunghezza sbagliata', { importiRate: [10, 20] }],
    ['conto di altri', { accountId: 'estraneo' }],
    ['categoria che non esiste', { categoriaId: 'estranea' }],
    ['categoria archiviata', { categoriaId: 'cat-vecchia' }],
    ['categoria di entrata', { categoriaId: 'cat-entrata' }],
  ])('rifiuta: %s', async (_nome, cambio) => {
    await expect(creaSpesaFissaAzione({ ...tidal, ...cambio })).rejects.toThrow();
    expect(creaSpesaFissa).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ['una rata di meno', { importiRate: [230] }],
    ['una rata di più', { importiRate: [230, 190, 100] }],
    ['rata zero', { importiRate: [230, 0] }],
    ['rata non numero', { importiRate: [230, NaN] }],
    ['rate che non sono una lista', { importiRate: 'x' }],
  ])('voce a 6 mesi rifiuta: %s', async (_nome, cambio) => {
    await expect(
      creaSpesaFissaAzione({ ...assicurazione, ...(cambio as object) } as typeof assicurazione)
    ).rejects.toThrow();
    expect(creaSpesaFissa).not.toHaveBeenCalled();
  });

  it('voce a 6 mesi: il giorno è quello della data', async () => {
    await expect(creaSpesaFissaAzione({ ...assicurazione, giornoAddebito: 1 })).rejects.toThrow();
  });

  it('voce mensile del 31: il primo addebito può cadere a fine mese', async () => {
    await creaSpesaFissaAzione({ ...tidal, giornoAddebito: 31, primoAddebito: '2027-02-28' });
    expect(creaSpesaFissa).toHaveBeenCalledTimes(1);
  });
});

describe('modificaSpesaFissaAzione', () => {
  it('modifica la voce con le stesse regole', async () => {
    await modificaSpesaFissaAzione('abc', tidal);
    const [, id, input, oggi] = modificaSpesaFissa.mock.calls[0] as unknown as [unknown, string, unknown, string];
    expect(id).toBe('abc');
    expect(input).toEqual(tidal);
    expect(oggi).toBe('2026-12-11');
    expect(revalidatePath).toHaveBeenCalledWith('/spese-fisse');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });
  it('rifiuta frequenza 4, importo 0, nome vuoto e rate di lunghezza sbagliata', async () => {
    await expect(modificaSpesaFissaAzione('abc', { ...tidal, frequenzaMesi: 4 })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { ...tidal, importo: 0 })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { ...tidal, nome: ' ' })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { ...assicurazione, importiRate: [1] })).rejects.toThrow();
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
  it('rifiuta un id vuoto', async () => {
    await expect(modificaSpesaFissaAzione('', tidal)).rejects.toThrow();
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
});

describe('fermaSpesaFissaAzione', () => {
  it('ferma con la data di oggi a Roma e ricarica', async () => {
    await fermaSpesaFissaAzione('abc');
    const [, id, oggi] = fermaSpesaFissa.mock.calls[0] as unknown as [unknown, string, string];
    expect(id).toBe('abc');
    expect(oggi).toBe('2026-12-11');
    expect(revalidatePath).toHaveBeenCalledWith('/spese-fisse');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });
  it('rifiuta un id vuoto', async () => {
    await expect(fermaSpesaFissaAzione('')).rejects.toThrow();
    expect(fermaSpesaFissa).not.toHaveBeenCalled();
  });
});
