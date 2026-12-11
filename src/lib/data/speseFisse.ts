import type { SupabaseClient } from '@supabase/supabase-js';
import { addebitiDovuti, type SpesaFissa } from '../calculations/speseFisse';

export const COLONNE_SPESA_FISSA =
  'id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, importi_rate, account_id, categoria_id, stato, creata_il, fermata_il, modificata_il';

export interface SpesaFissaRow {
  id: string;
  nome: string;
  importo: number | string;
  frequenza_mesi: number;
  primo_addebito: string;
  giorno_addebito: number;
  importi_rate: (number | string)[] | null;
  account_id: string | null;
  categoria_id: string | null;
  stato: 'attiva' | 'fermata';
  creata_il: string;
  fermata_il: string | null;
  modificata_il: string;
}

export function mappaSpesaFissa(r: SpesaFissaRow): SpesaFissa {
  return {
    id: r.id,
    nome: r.nome,
    importo: Number(r.importo),
    frequenzaMesi: Number(r.frequenza_mesi) as SpesaFissa['frequenzaMesi'],
    primoAddebito: r.primo_addebito,
    giornoAddebito: Number(r.giorno_addebito),
    importiRate: r.importi_rate ? r.importi_rate.map(Number) : null,
    accountId: r.account_id,
    categoriaId: r.categoria_id,
    stato: r.stato,
    creataIl: r.creata_il,
    fermataIl: r.fermata_il,
    modificataIl: r.modificata_il,
  };
}

export async function getSpeseFisse(supabase: SupabaseClient): Promise<SpesaFissa[]> {
  const { data, error } = await supabase.from('spese_fisse').select(COLONNE_SPESA_FISSA).order('created_at', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as SpesaFissaRow[]).map(mappaSpesaFissa);
}

// Per voce, la data più recente nel registro. Conta anche le righe senza movimento
// (spesa cancellata con "Annulla"): quell'addebito non si registra più.
export async function getUltimiRegistrati(supabase: SupabaseClient): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('spese_fisse_addebiti').select('spesa_fissa_id, data');
  if (error) throw error;
  const ultimi: Record<string, string> = {};
  for (const r of (data ?? []) as { spesa_fissa_id: string; data: string }[]) {
    if (!(r.spesa_fissa_id in ultimi) || r.data > ultimi[r.spesa_fissa_id]) ultimi[r.spesa_fissa_id] = r.data;
  }
  return ultimi;
}

// La data dell'ultimo addebito registrato per una voce (anche senza movimento), o null se non ce n'è.
export async function getUltimoRegistrato(supabase: SupabaseClient, id: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('spese_fisse_addebiti')
    .select('data')
    .eq('spesa_fissa_id', id)
    .order('data', { ascending: false })
    .limit(1);
  if (error) throw error;
  return ((data ?? []) as { data: string }[])[0]?.data ?? null;
}

// Solo gli addebiti che hanno ancora il loro movimento.
export async function getAddebitiRecenti(
  supabase: SupabaseClient,
  da: string
): Promise<{ spesaFissaId: string; data: string; importo: number; transactionId: string }[]> {
  const { data, error } = await supabase
    .from('spese_fisse_addebiti')
    .select('spesa_fissa_id, data, importo, transaction_id')
    .gte('data', da)
    .not('transaction_id', 'is', null)
    .order('data', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as { spesa_fissa_id: string; data: string; importo: number | string; transaction_id: string }[]).map((r) => ({
    spesaFissaId: r.spesa_fissa_id,
    data: r.data,
    importo: Number(r.importo),
    transactionId: r.transaction_id,
  }));
}

// Quali movimenti sono nati da una spesa fissa: per ognuno la voce e la data dell'addebito.
// `da` vuoto = tutto il registro.
export async function getMovimentiDelleFisse(
  supabase: SupabaseClient,
  da: string
): Promise<Record<string, { spesaFissaId: string; data: string }>> {
  let q = supabase.from('spese_fisse_addebiti').select('spesa_fissa_id, data, transaction_id').not('transaction_id', 'is', null);
  if (da) q = q.gte('data', da);
  const { data, error } = await q;
  if (error) throw error;
  const per: Record<string, { spesaFissaId: string; data: string }> = {};
  for (const r of (data ?? []) as { spesa_fissa_id: string; data: string; transaction_id: string }[]) {
    per[r.transaction_id] = { spesaFissaId: r.spesa_fissa_id, data: r.data };
  }
  return per;
}

// Registra gli addebiti dovuti fino a oggi; torna quanti ne ha creati. Un errore su una voce
// (es. conto archiviato) non ferma le altre. Se non legge voci o registro, lancia: chi chiama decide.
export async function registraDovuti(supabase: SupabaseClient, oggi: string): Promise<number> {
  const voci = await getSpeseFisse(supabase);
  // Senza voci attive (o con qualcosa ancora dovuto) il registro non serve: una lettura in meno a ogni apertura.
  if (!voci.some((v) => v.stato === 'attiva' || addebitiDovuti(v, null, oggi).length > 0)) return 0;
  const ultimi = await getUltimiRegistrati(supabase);
  let creati = 0;
  for (const voce of voci) {
    for (const d of addebitiDovuti(voce, ultimi[voce.id] ?? null, oggi)) {
      const { data, error } = await supabase.rpc('registra_addebito_fisso', {
        p_voce: voce.id,
        p_data: d.data,
        p_importo: d.importo,
      });
      if (error) {
        // le date dopo questa fallirebbero allo stesso modo
        console.error('registraDovuti', voce.id, error);
        break;
      }
      if (data) creati += 1;
    }
  }
  return creati;
}

export async function creaSpesaFissa(
  supabase: SupabaseClient,
  input: Omit<SpesaFissa, 'id' | 'stato' | 'fermataIl' | 'modificataIl' | 'creataIl'>,
  oggi: string
): Promise<string> {
  const { data, error } = await supabase
    .from('spese_fisse')
    .insert({
      nome: input.nome,
      importo: input.importo,
      frequenza_mesi: input.frequenzaMesi,
      primo_addebito: input.primoAddebito,
      giorno_addebito: input.giornoAddebito,
      importi_rate: input.importiRate,
      account_id: input.accountId,
      categoria_id: input.categoriaId,
      stato: 'attiva',
      creata_il: oggi,
      modificata_il: oggi,
    })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function modificaSpesaFissa(
  supabase: SupabaseClient,
  id: string,
  input: Partial<
    Pick<SpesaFissa, 'nome' | 'importo' | 'importiRate' | 'accountId' | 'categoriaId' | 'frequenzaMesi' | 'primoAddebito' | 'giornoAddebito' | 'creataIl'>
  >,
  oggi: string
): Promise<void> {
  const patch: Record<string, unknown> = { modificata_il: oggi };
  if (input.nome !== undefined) patch.nome = input.nome;
  if (input.importo !== undefined) patch.importo = input.importo;
  if (input.importiRate !== undefined) patch.importi_rate = input.importiRate;
  if (input.accountId !== undefined) patch.account_id = input.accountId;
  if (input.categoriaId !== undefined) patch.categoria_id = input.categoriaId;
  if (input.frequenzaMesi !== undefined) patch.frequenza_mesi = input.frequenzaMesi;
  if (input.primoAddebito !== undefined) patch.primo_addebito = input.primoAddebito;
  if (input.giornoAddebito !== undefined) patch.giorno_addebito = input.giornoAddebito;
  if (input.creataIl !== undefined) patch.creata_il = input.creataIl;
  const { error } = await supabase.from('spese_fisse').update(patch).eq('id', id);
  if (error) throw error;
}

// Prima si registra quello che è già uscito, poi la voce si ferma.
export async function fermaSpesaFissa(supabase: SupabaseClient, id: string, oggi: string): Promise<void> {
  await registraDovuti(supabase, oggi);
  const { error } = await supabase.from('spese_fisse').update({ stato: 'fermata', fermata_il: oggi }).eq('id', id);
  if (error) throw error;
}

export async function spostaPerSpesaFissa(
  supabase: SupabaseClient,
  input: { spesaFissaId: string; daAccountId: string; importo: number; data: string }
): Promise<string> {
  const { data, error } = await supabase.rpc('sposta_per_spesa_fissa', {
    p_voce: input.spesaFissaId,
    p_da: input.daAccountId,
    p_importo: input.importo,
    p_data: input.data,
  });
  if (error) throw error;
  return data as string;
}

export async function getSpostatoFisse(
  supabase: SupabaseClient,
  da: string
): Promise<{ spesaFissaId: string; importo: number; data: string }[]> {
  const { data, error } = await supabase
    .from('spostamenti')
    .select('spesa_fissa_id, importo, data')
    .gte('data', da)
    .not('spesa_fissa_id', 'is', null);
  if (error) throw error;
  return ((data ?? []) as { spesa_fissa_id: string; importo: number | string; data: string }[]).map((r) => ({
    spesaFissaId: r.spesa_fissa_id,
    importo: Number(r.importo),
    data: r.data,
  }));
}
