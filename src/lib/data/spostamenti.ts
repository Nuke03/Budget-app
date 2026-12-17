import type { SupabaseClient } from '@supabase/supabase-js';
import { oggiRomaISO } from '../calculations/casa/oggi';
import type { Spostamento } from '../calculations/rientri';
import type { SpostatoCassetto } from '../calculations/cassettiSuConto';
import type { VoceSposta } from '../calculations/spostaSulConto';
import { finestraSpeseGoal } from '../calculations/accantonato';
import type { BudgetGoal } from '../types';

const COLONNE_BASE = 'id, da_account_id, a_account_id, importo, data, created_at';
const COLONNE = `${COLONNE_BASE}, spesa_fissa_id, goal_id`;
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
  goal_id?: string | null;
}

// Dal più recente; `da` ('yyyy-MM-dd') tiene solo gli spostamenti da quel giorno in poi.
export async function getSpostamenti(supabase: SupabaseClient, da?: string): Promise<Spostamento[]> {
  const leggi = (colonne: string) => {
    let q = supabase.from('spostamenti').select(colonne);
    if (da) q = q.gte('data', da);
    return q.order('data', { ascending: false });
  };
  let { data, error } = await leggi(COLONNE);
  // Prima delle migrazioni 0017 e 0018 le colonne spesa_fissa_id e goal_id non ci sono: si rilegge senza, come se
  // nessuno spostamento fosse di una voce o di un cassetto.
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
    goalId: r.goal_id ?? null,
  }));
}

// Gli spostamenti fatti per i cassetti, dal giorno `da` in poi.
export async function getSpostatoCassetti(supabase: SupabaseClient, da: string): Promise<SpostatoCassetto[]> {
  const { data, error } = await supabase
    .from('spostamenti')
    .select('goal_id, a_account_id, importo, data')
    .gte('data', da)
    .not('goal_id', 'is', null);
  if (error) throw error;
  return ((data ?? []) as { goal_id: string; a_account_id: string | null; importo: number | string; data: string }[]).map((r) => ({
    goalId: r.goal_id,
    aAccountId: r.a_account_id,
    importo: Number(r.importo),
    data: r.data,
  }));
}

// Come sopra, per i cassetti dati: dal primo inizio finestra fra quelli con un conto. Nessuna lettura se nessun
// cassetto ha un conto. Non lancia: se non si legge torna null (i cassetti restano riservati per intero).
export async function leggiSpostatoCassetti(
  supabase: SupabaseClient,
  goals: BudgetGoal[],
  today: Date
): Promise<SpostatoCassetto[] | null> {
  const inizi = goals
    .filter((g) => g.accountId)
    .map((g) => {
      try {
        return finestraSpeseGoal(g, today).da;
      } catch {
        return g.createdAt.slice(0, 10);
      }
    });
  if (inizi.length === 0) return [];
  try {
    return await getSpostatoCassetti(supabase, inizi.reduce((min, d) => (d < min ? d : min)));
  } catch {
    return null;
  }
}

// Un bonifico solo verso il conto `aAccountId`, diviso fra cassetti e spese fisse che stanno lì. I saldi si
// muovono del totale; ogni voce ha la sua riga (si annulla da sola dallo Storico).
export async function spostaSulConto(
  supabase: SupabaseClient,
  input: { daAccountId: string; aAccountId: string; data: string; voci: VoceSposta[] },
  oggi: Date = new Date()
): Promise<number> {
  const voci = input.voci
    .map((v) => ({ tipo: v.tipo, id: v.id, importo: arrotonda2(v.importo) }))
    .filter((v) => Number.isFinite(v.importo) && v.importo > 0 && v.importo < 1e9);
  if (voci.length === 0 || voci.length !== input.voci.length) throw new Error('Importo non valido');
  const d = typeof input.data === 'string' && DATA_ISO.test(input.data) ? new Date(`${input.data}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== input.data || input.data > oggiRomaISO(oggi)) {
    throw new Error('Data non valida');
  }
  if (input.daAccountId === input.aAccountId) throw new Error('I due conti devono essere diversi');
  const { data, error } = await supabase.rpc('sposta_sul_conto', {
    p_da: input.daAccountId,
    p_a: input.aAccountId,
    p_data: input.data,
    p_voci: voci,
  });
  if (error) throw error;
  return (data as number) ?? 0;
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
