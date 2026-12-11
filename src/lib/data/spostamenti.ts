import type { SupabaseClient } from '@supabase/supabase-js';
import { oggiRomaISO } from '../calculations/casa/oggi';
import type { Spostamento } from '../calculations/rientri';

const COLONNE_BASE = 'id, da_account_id, a_account_id, importo, data, created_at';
const COLONNE = `${COLONNE_BASE}, spesa_fissa_id`;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const arrotonda2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface SpostamentoRow {
  id: string;
  da_account_id: string | null;
  a_account_id: string | null;
  importo: number | string;
  data: string;
  created_at: string;
  spesa_fissa_id?: string | null;
}

// Dal più recente; `da` ('yyyy-MM-dd') tiene solo gli spostamenti da quel giorno in poi.
export async function getSpostamenti(supabase: SupabaseClient, da?: string): Promise<Spostamento[]> {
  const leggi = (colonne: string) => {
    let q = supabase.from('spostamenti').select(colonne);
    if (da) q = q.gte('data', da);
    return q.order('data', { ascending: false });
  };
  let { data, error } = await leggi(COLONNE);
  // Prima della migrazione 0017 la colonna spesa_fissa_id non c'è: si rilegge senza, come se nessuno spostamento fosse di una voce.
  if (error && (error as { code?: string }).code === '42703') ({ data, error } = await leggi(COLONNE_BASE));
  if (error) throw error;
  return ((data ?? []) as unknown as SpostamentoRow[]).map((r) => ({
    id: r.id,
    daAccountId: r.da_account_id,
    aAccountId: r.a_account_id,
    importo: Number(r.importo),
    data: r.data,
    createdAt: r.created_at,
    spesaFissaId: r.spesa_fissa_id ?? null,
  }));
}

export async function sposta(
  supabase: SupabaseClient,
  input: { daAccountId: string; aAccountId: string; importo: number; data: string },
  oggi: Date = new Date()
): Promise<string> {
  if (typeof input.importo !== 'number' || !Number.isFinite(input.importo) || input.importo <= 0 || input.importo >= 1e9) {
    throw new Error('Importo non valido');
  }
  const importo = arrotonda2(input.importo);
  if (importo <= 0) throw new Error('Importo non valido');
  const d = typeof input.data === 'string' && DATA_ISO.test(input.data) ? new Date(`${input.data}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== input.data || input.data > oggiRomaISO(oggi)) {
    throw new Error('Data non valida');
  }
  if (input.daAccountId === input.aAccountId) throw new Error('I due conti devono essere diversi');
  const { data, error } = await supabase.rpc('sposta_soldi', {
    p_da: input.daAccountId,
    p_a: input.aAccountId,
    p_importo: importo,
    p_data: input.data,
  });
  if (error) throw error;
  return data as string;
}

export async function annullaSpostamento(supabase: SupabaseClient, id: string): Promise<number> {
  const { data, error } = await supabase.rpc('annulla_spostamento', { p_id: id });
  if (error) throw error;
  return (data as number) ?? 0;
}
