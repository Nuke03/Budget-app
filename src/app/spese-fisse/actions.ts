'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { utenteOLogin } from '@/lib/utenteOLogin';
import { creaSpesaFissa, modificaSpesaFissa, fermaSpesaFissa, getSpeseFisse, getUltimoRegistrato } from '@/lib/data/speseFisse';
import { getAccounts } from '@/lib/data/accounts';
import { getCategories } from '@/lib/data/categories';
import { dataAddebito, FREQUENZE_FISSE, type FrequenzaFissa } from '@/lib/calculations/speseFisse';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';

export interface SpesaFissaInput {
  nome: string;
  importo: number;
  frequenzaMesi: number;
  primoAddebito: string;
  giornoAddebito: number;
  importiRate: number[] | null;
  accountId: string | null;
  categoriaId: string | null;
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function aggiorna(): void {
  revalidatePath('/spese-fisse');
  revalidatePath('/');
}

function dataEsiste(data: string): boolean {
  if (!DATA_ISO.test(data)) return false;
  const d = new Date(`${data}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === data;
}

// Ai centesimi, poi il controllo: 0,004 fa zero e 999999999,996 fa un miliardo, e non valgono.
function importoValido(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Importo non valido');
  const n = Math.round(v * 100) / 100;
  if (n <= 0 || n >= 1_000_000_000) throw new Error('Importo non valido');
  return n;
}

function idValido(id: unknown): string {
  if (typeof id !== 'string' || id.trim() === '') throw new Error('Spesa fissa non valida');
  return id;
}

function validaNome(v: unknown): string {
  if (typeof v !== 'string') throw new Error('Nome non valido');
  const nome = v.trim();
  if (nome.length < 1 || nome.length > 60) throw new Error('Nome non valido');
  return nome;
}

function validaFrequenza(v: unknown): FrequenzaFissa {
  if (!FREQUENZE_FISSE.includes(v as FrequenzaFissa)) throw new Error('Frequenza non valida');
  return v as FrequenzaFissa;
}

// Frequenza, giorno e prima data vanno insieme: la data dipende dagli altri due.
function validaProgramma(frequenza: unknown, giorno: unknown, primo: unknown, oggi: string) {
  const frequenzaMesi = validaFrequenza(frequenza);
  if (typeof giorno !== 'number' || !Number.isInteger(giorno) || giorno < 1 || giorno > 31) {
    throw new Error('Giorno non valido');
  }
  if (typeof primo !== 'string' || !dataEsiste(primo) || primo <= oggi) throw new Error('Data non valida');
  // La data deve essere quella che il giorno scelto dà in quel mese (il 31 a febbraio cade il 28).
  if (dataAddebito({ primoAddebito: primo, frequenzaMesi, giornoAddebito: giorno }, 0) !== primo) {
    throw new Error('Il giorno non corrisponde alla data');
  }
  // Ogni 2 mesi o più si sceglie la data: il giorno è quello della data.
  if (frequenzaMesi !== 1 && Number(primo.slice(8, 10)) !== giorno) throw new Error('Il giorno non corrisponde alla data');
  return { frequenzaMesi, giornoAddebito: giorno, primoAddebito: primo };
}

function validaRate(rate: unknown, frequenzaMesi: number): number[] | null {
  if (rate === null) return null;
  if (!Array.isArray(rate) || rate.length !== 12 / frequenzaMesi) throw new Error('Rate non valide');
  return rate.map(importoValido);
}

function validaId(v: unknown): string | null {
  return v === null ? null : idValido(v);
}

function controlla(input: SpesaFissaInput, oggi: string) {
  return {
    nome: validaNome(input.nome),
    importo: importoValido(input.importo),
    ...validaProgramma(input.frequenzaMesi, input.giornoAddebito, input.primoAddebito, oggi),
    importiRate: validaRate(input.importiRate, input.frequenzaMesi),
    accountId: validaId(input.accountId),
    categoriaId: validaId(input.categoriaId),
  };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Conto e categoria devono essere quelli personali dell'utente: conti attivi, categorie di spesa non archiviate.
async function controllaProprieta(supabase: Supabase, dati: { accountId?: string | null; categoriaId?: string | null }) {
  const cercaConto = typeof dati.accountId === 'string';
  const cercaCategoria = typeof dati.categoriaId === 'string';
  const [conti, categorie] = await Promise.all([
    cercaConto ? getAccounts(supabase) : Promise.resolve([]),
    cercaCategoria ? getCategories(supabase) : Promise.resolve([]),
  ]);
  if (cercaConto && !conti.some((c) => c.id === dati.accountId)) throw new Error('Conto non valido');
  if (cercaCategoria && !categorie.some((c) => c.id === dati.categoriaId && c.tipo === 'expense' && !c.archiviata)) {
    throw new Error('Categoria non valida');
  }
}

export async function creaSpesaFissaAzione(input: SpesaFissaInput): Promise<void> {
  const oggi = oggiRomaISO();
  const dati = controlla(input, oggi);
  const supabase = await createClient();
  await utenteOLogin(supabase);
  await controllaProprieta(supabase, dati);
  await creaSpesaFissa(supabase, dati, oggi);
  aggiorna();
}

// La modifica porta solo i campi cambiati. Se cambia il programma (frequenza, giorno, prima data) il ciclo
// riparte dall'ultimo addebito già registrato (la sua creata_il): quello che si è messo da parte non si perde.
// Senza addebiti la creata_il resta com'è.
export async function modificaSpesaFissaAzione(id: string, input: Partial<SpesaFissaInput>): Promise<void> {
  const voce = idValido(id);
  const oggi = oggiRomaISO();
  const patch: Parameters<typeof modificaSpesaFissa>[2] = {};
  let cambiaProgramma = false;
  if (input.nome !== undefined) patch.nome = validaNome(input.nome);
  if (input.importo !== undefined) patch.importo = importoValido(input.importo);
  if (input.frequenzaMesi !== undefined || input.giornoAddebito !== undefined || input.primoAddebito !== undefined) {
    Object.assign(patch, validaProgramma(input.frequenzaMesi, input.giornoAddebito, input.primoAddebito, oggi));
    cambiaProgramma = true;
  }
  if (input.accountId !== undefined) patch.accountId = validaId(input.accountId);
  if (input.categoriaId !== undefined) patch.categoriaId = validaId(input.categoriaId);

  const supabase = await createClient();
  await utenteOLogin(supabase);
  if (cambiaProgramma) {
    const ultimo = await getUltimoRegistrato(supabase, voce);
    if (ultimo) patch.creataIl = ultimo;
  }
  if (input.importiRate !== undefined) {
    // Senza una nuova frequenza le rate si contano sulla frequenza che la voce ha già.
    let frequenza: number | undefined = patch.frequenzaMesi;
    if (frequenza === undefined && input.importiRate !== null) {
      frequenza = (await getSpeseFisse(supabase)).find((v) => v.id === voce)?.frequenzaMesi;
      if (frequenza === undefined) throw new Error('Spesa fissa non trovata');
    }
    patch.importiRate = validaRate(input.importiRate, frequenza ?? 1);
  }
  if (Object.keys(patch).length === 0) return;
  await controllaProprieta(supabase, patch);
  await modificaSpesaFissa(supabase, voce, patch, oggi);
  aggiorna();
}

export async function fermaSpesaFissaAzione(id: string): Promise<void> {
  const voce = idValido(id);
  const supabase = await createClient();
  await utenteOLogin(supabase);
  await fermaSpesaFissa(supabase, voce, oggiRomaISO());
  aggiorna();
}
