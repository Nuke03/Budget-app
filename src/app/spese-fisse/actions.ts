'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { utenteOLogin } from '@/lib/utenteOLogin';
import { creaSpesaFissa, modificaSpesaFissa, fermaSpesaFissa } from '@/lib/data/speseFisse';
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

// Tutto quello che si può controllare senza il database. Il resto (conto e categoria propri) dopo l'utente.
function controlla(input: SpesaFissaInput, oggi: string) {
  if (typeof input.nome !== 'string') throw new Error('Nome non valido');
  const nome = input.nome.trim();
  if (nome.length < 1 || nome.length > 60) throw new Error('Nome non valido');

  const importo = importoValido(input.importo);

  if (!FREQUENZE_FISSE.includes(input.frequenzaMesi as FrequenzaFissa)) throw new Error('Frequenza non valida');
  const frequenzaMesi = input.frequenzaMesi as FrequenzaFissa;

  if (!Number.isInteger(input.giornoAddebito) || input.giornoAddebito < 1 || input.giornoAddebito > 31) {
    throw new Error('Giorno non valido');
  }
  const giornoAddebito = input.giornoAddebito;

  if (typeof input.primoAddebito !== 'string' || !dataEsiste(input.primoAddebito) || input.primoAddebito <= oggi) {
    throw new Error('Data non valida');
  }
  const primoAddebito = input.primoAddebito;
  // La data deve essere quella che il giorno scelto dà in quel mese (il 31 a febbraio cade il 28).
  if (dataAddebito({ primoAddebito, frequenzaMesi, giornoAddebito }, 0) !== primoAddebito) {
    throw new Error('Il giorno non corrisponde alla data');
  }
  // Ogni 2 mesi o più si sceglie la data: il giorno è quello della data.
  if (frequenzaMesi !== 1 && Number(primoAddebito.slice(8, 10)) !== giornoAddebito) {
    throw new Error('Il giorno non corrisponde alla data');
  }

  let importiRate: number[] | null = null;
  if (input.importiRate !== null) {
    if (!Array.isArray(input.importiRate) || input.importiRate.length !== 12 / frequenzaMesi) {
      throw new Error('Rate non valide');
    }
    importiRate = input.importiRate.map(importoValido);
  }

  const accountId = input.accountId === null ? null : idValido(input.accountId);
  const categoriaId = input.categoriaId === null ? null : idValido(input.categoriaId);

  return { nome, importo, frequenzaMesi, primoAddebito, giornoAddebito, importiRate, accountId, categoriaId };
}

type Controllata = ReturnType<typeof controlla>;

// Conto e categoria devono essere quelli personali dell'utente: conti attivi, categorie di spesa non archiviate.
async function controllaProprieta(supabase: Awaited<ReturnType<typeof createClient>>, dati: Controllata) {
  const [conti, categorie] = await Promise.all([
    dati.accountId === null ? Promise.resolve([]) : getAccounts(supabase),
    dati.categoriaId === null ? Promise.resolve([]) : getCategories(supabase),
  ]);
  if (dati.accountId !== null && !conti.some((c) => c.id === dati.accountId)) throw new Error('Conto non valido');
  if (
    dati.categoriaId !== null &&
    !categorie.some((c) => c.id === dati.categoriaId && c.tipo === 'expense' && !c.archiviata)
  ) {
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

export async function modificaSpesaFissaAzione(id: string, input: SpesaFissaInput): Promise<void> {
  const voce = idValido(id);
  const oggi = oggiRomaISO();
  const dati = controlla(input, oggi);
  const supabase = await createClient();
  await utenteOLogin(supabase);
  await controllaProprieta(supabase, dati);
  await modificaSpesaFissa(supabase, voce, dati, oggi);
  aggiorna();
}

export async function fermaSpesaFissaAzione(id: string): Promise<void> {
  const voce = idValido(id);
  const supabase = await createClient();
  await utenteOLogin(supabase);
  await fermaSpesaFissa(supabase, voce, oggiRomaISO());
  aggiorna();
}
