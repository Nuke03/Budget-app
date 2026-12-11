import { createClient } from '@/lib/supabase/server';
import { conUtente } from '@/lib/utenteOLogin';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { getSpeseFisse, registraDovuti } from '@/lib/data/speseFisse';
import { getAccounts } from '@/lib/data/accounts';
import { getCategories } from '@/lib/data/categories';
import { SpeseFisseVista } from './SpeseFisseVista';

export default async function SpeseFissePage({
  searchParams,
}: {
  searchParams: Promise<{ [chiave: string]: string | string[] | undefined }>;
}) {
  const supabase = await createClient();
  const oggi = oggiRomaISO();
  // Prima si registra quello che è uscito da solo, poi le letture lo trovano. Se non riesce la pagina si apre lo stesso.
  await registraDovuti(supabase, oggi).catch(() => {});
  const { dati } = await conUtente(supabase, async () => {
    const [voci, conti, categorie] = await Promise.all([
      getSpeseFisse(supabase),
      getAccounts(supabase),
      getCategories(supabase),
    ]);
    return { voci, conti, categorie };
  });
  const nuova = (await searchParams).nuova === '1';
  return (
    <SpeseFisseVista
      voci={dati.voci}
      conti={dati.conti.map((c) => ({ id: c.id, nome: c.nome, contaInDisponibile: c.contaInDisponibile }))}
      categorie={dati.categorie.filter((c) => c.tipo === 'expense' && !c.archiviata).map((c) => ({ id: c.id, nome: c.nome }))}
      oggi={oggi}
      apriNuova={nuova}
    />
  );
}
