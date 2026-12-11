import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const creaSpesaFissa = vi.fn<(...a: unknown[]) => Promise<string>>(async () => 'nuova');
const modificaSpesaFissa = vi.fn<(...a: unknown[]) => Promise<void>>(async () => {});
const fermaSpesaFissa = vi.fn<(...a: unknown[]) => Promise<void>>(async () => {});
const getSpeseFisse = vi.fn<(...a: unknown[]) => Promise<unknown[]>>(async () => []);
const getUltimoRegistrato = vi.fn<(...a: unknown[]) => Promise<string | null>>(async () => null);
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
vi.mock('@/lib/utenteOLogin', () => ({ utenteOLogin: async () => ({ id: 'u1' }) }));
vi.mock('@/lib/data/speseFisse', () => ({
  creaSpesaFissa: (...a: unknown[]) => creaSpesaFissa(...a),
  modificaSpesaFissa: (...a: unknown[]) => modificaSpesaFissa(...a),
  fermaSpesaFissa: (...a: unknown[]) => fermaSpesaFissa(...a),
  getSpeseFisse: (...a: unknown[]) => getSpeseFisse(...a),
  getUltimoRegistrato: (...a: unknown[]) => getUltimoRegistrato(...a),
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
  const chiamata = () => modificaSpesaFissa.mock.calls[0] as unknown as [unknown, string, Record<string, unknown>, string];

  it('solo il nome: scrive solo il nome, senza toccare data o creata_il', async () => {
    await modificaSpesaFissaAzione('abc', { nome: '  Tidal HiFi ' });
    const [, id, patch, oggi] = chiamata();
    expect(id).toBe('abc');
    expect(patch).toEqual({ nome: 'Tidal HiFi' });
    expect(oggi).toBe('2026-12-11');
    expect(revalidatePath).toHaveBeenCalledWith('/spese-fisse');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });
  it('cambia il programma senza addebiti già registrati: creata_il non si manda', async () => {
    getUltimoRegistrato.mockResolvedValue(null);
    await modificaSpesaFissaAzione('abc', { frequenzaMesi: 1, primoAddebito: '2027-01-05', giornoAddebito: 5 });
    expect(chiamata()[2]).toEqual({ frequenzaMesi: 1, primoAddebito: '2027-01-05', giornoAddebito: 5 });
    expect(chiamata()[2]).not.toHaveProperty('creataIl');
  });
  it('cambia il programma dopo un addebito: creata_il è la data dell ultimo addebito registrato, non oggi', async () => {
    getUltimoRegistrato.mockResolvedValue('2026-12-15');
    await modificaSpesaFissaAzione('abc', { frequenzaMesi: 6, primoAddebito: '2027-06-20', giornoAddebito: 20 });
    expect(getUltimoRegistrato).toHaveBeenCalledWith(expect.anything(), 'abc');
    expect(chiamata()[2]).toEqual({ frequenzaMesi: 6, primoAddebito: '2027-06-20', giornoAddebito: 20, creataIl: '2026-12-15' });
  });
  it('un input completo senza addebiti non porta creata_il', async () => {
    await modificaSpesaFissaAzione('abc', tidal);
    expect(chiamata()[2]).toEqual(tidal);
  });
  it('senza cambio di programma non si legge il registro', async () => {
    await modificaSpesaFissaAzione('abc', { importo: 12.4 });
    expect(getUltimoRegistrato).not.toHaveBeenCalled();
  });
  it('conto non toccato: nessun accountId nella scrittura', async () => {
    await modificaSpesaFissaAzione('abc', { importo: 12.4 });
    expect(chiamata()[2]).toEqual({ importo: 12.4 });
    expect(chiamata()[2]).not.toHaveProperty('accountId');
  });
  it('conto e categoria cambiati vengono controllati e scritti', async () => {
    await modificaSpesaFissaAzione('abc', { accountId: null, categoriaId: 'cat1' });
    expect(chiamata()[2]).toEqual({ accountId: null, categoriaId: 'cat1' });
    modificaSpesaFissa.mockClear();
    await expect(modificaSpesaFissaAzione('abc', { accountId: 'estraneo' })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { categoriaId: 'cat-entrata' })).rejects.toThrow();
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
  it('rate senza nuova frequenza: contate sulla frequenza della voce', async () => {
    getSpeseFisse.mockResolvedValue([{ id: 'abc', frequenzaMesi: 6 }]);
    await modificaSpesaFissaAzione('abc', { importo: 190, importiRate: [190, 230] });
    expect(chiamata()[2]).toEqual({ importo: 190, importiRate: [190, 230] });
    modificaSpesaFissa.mockClear();
    await expect(modificaSpesaFissaAzione('abc', { importiRate: [190] })).rejects.toThrow();
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
  it('rate senza nuova frequenza su una voce che non si trova: rifiutate', async () => {
    getSpeseFisse.mockResolvedValue([]);
    await expect(modificaSpesaFissaAzione('abc', { importiRate: [1, 2] })).rejects.toThrow();
  });
  it('rate a null non hanno bisogno di leggere la voce', async () => {
    await modificaSpesaFissaAzione('abc', { importiRate: null, importo: 10 });
    expect(chiamata()[2]).toEqual({ importiRate: null, importo: 10 });
    expect(getSpeseFisse).not.toHaveBeenCalled();
  });
  it('niente da modificare: non scrive', async () => {
    await modificaSpesaFissaAzione('abc', {});
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
  it('rifiuta frequenza 4, importo 0, nome vuoto e rate di lunghezza sbagliata', async () => {
    await expect(modificaSpesaFissaAzione('abc', { ...tidal, frequenzaMesi: 4 })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { importo: 0 })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { nome: ' ' })).rejects.toThrow();
    await expect(modificaSpesaFissaAzione('abc', { ...assicurazione, importiRate: [1] })).rejects.toThrow();
    expect(modificaSpesaFissa).not.toHaveBeenCalled();
  });
  it.each([
    ['solo la frequenza', { frequenzaMesi: 6 }],
    ['solo la data', { primoAddebito: '2027-01-05' }],
    ['data nel passato', { frequenzaMesi: 1, primoAddebito: '2026-12-05', giornoAddebito: 5 }],
    ['giorno che non è quello della data', { frequenzaMesi: 6, primoAddebito: '2027-03-15', giornoAddebito: 1 }],
  ])('programma incompleto o sbagliato: %s', async (_n, input) => {
    await expect(modificaSpesaFissaAzione('abc', input)).rejects.toThrow();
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
