'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useThrowToBoundary } from '@/lib/useThrowToBoundary';
import { createClient } from '@/lib/supabase/client';
import { getOpenGoals, createGoal, updateGoal, closeGoal } from '@/lib/data/goals';
import { getCategories } from '@/lib/data/categories';
import { getSpecoCollegato } from '@/lib/data/goalSpending';
import { confermaVersamento, getConfermePerObiettivi, type ConfermeObiettivo } from '@/lib/data/goalVersamenti';
import { computeQuotaMensile, accantonatoObiettivo } from '@/lib/calculations/accantonato';
import { fermaRientro, getRientri } from '@/lib/data/rientri';
import { maturatoPerCassetto, type Rientro } from '@/lib/calculations/rientri';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { getAccounts } from '@/lib/data/accounts';
import { getPivaSettings } from '@/lib/data/pivaSettings';
import { leggiSpostatoCassetti } from '@/lib/data/spostamenti';
import { conSuConto, daSpostareCassetto, sulConto } from '@/lib/calculations/cassettiSuConto';
import { useEliminaConAnnulla } from '../AnnullaProvider';
import { FoglioInferiore } from '../FoglioInferiore';
import type { GoalWithQuotaMensile } from './GoalsList';
import { ObiettiviVista } from './ObiettiviVista';
import { CreateGoalForm, type GoalPayload } from './CreateGoalForm';
import { leggiPrecompilato } from '@/lib/goalPrecompilato';
import type { Account, BudgetGoal, Category } from '@/lib/types';

type GoalConSpeso = BudgetGoal & {
  specoCollegato: number;
  versatoNellaFinestra: number | null;
  confermatoMese: number;
  rientroMaturato: number;
  suConto?: { accountId: string; spostato: number } | null;
};

export default function GoalsPage() {
  const fail = useThrowToBoundary();
  const router = useRouter();
  const params = useSearchParams();
  const eliminaConAnnulla = useEliminaConAnnulla();
  const ricerca = params.toString();
  const versa = params.get('versa');
  // Obiettivi tolti alla vista in attesa della scrittura vera: Annulla li rimette al loro posto.
  const [nascosti, setNascosti] = useState<Set<string>>(new Set());
  const [goals, setGoals] = useState<GoalConSpeso[]>([]);
  // I rientri personali, per le righe dei cassetti (Task 8).
  const [rientri, setRientri] = useState<Rientro[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  // I conti dove può stare un cassetto: personali, non archiviati, fuori dal disponibile, non il conto tasse.
  const [contiCassetti, setContiCassetti] = useState<Account[]>([]);
  const [editingGoal, setEditingGoal] = useState<GoalWithQuotaMensile | null>(null);
  const [creando, setCreando] = useState(false);
  // Nome e cifra che arrivano dall'indirizzo (la lista d'attesa): riempiono il modulo una volta sola.
  const [caricato, setCaricato] = useState(false);
  const [precompilato, setPrecompilato] = useState<GoalPayload | null>(null);
  // Da /goals?versa=<id> (menu "Cosa vuoi fare?"): il cassetto di quell'obiettivo si apre sulla conferma.
  const [versaId, setVersaId] = useState<string | null>(null);

  async function refresh() {
    const supabase = createClient();
    const [openGoals, cats] = await Promise.all([getOpenGoals(supabase), getCategories(supabase)]);
    const today = new Date();
    const speseCollegate = await Promise.all(
      openGoals.map((g) => getSpecoCollegato(supabase, g, today))
    );
    // Se i versamenti non si leggono la pagina si apre con il riservato a tempo, come sempre.
    const conferme = await getConfermePerObiettivi(supabase, openGoals, today).catch(
      () => ({}) as Record<string, ConfermeObiettivo>
    );
    // Se i rientri non si leggono la pagina si apre con i numeri senza rientri.
    const rientriLetti = await getRientri(supabase).catch(() => [] as Rientro[]);
    // Conti e spostamenti dei cassetti: se non si leggono, i cassetti restano come sempre (riservati a tempo).
    const [conti, piva, spostati] = await Promise.all([
      getAccounts(supabase).catch(() => [] as Account[]),
      getPivaSettings(supabase).catch(() => null),
      leggiSpostatoCassetti(supabase, openGoals, today).catch(() => null),
    ]);
    const contoTasse = piva?.attivo && piva.guidataDal ? piva.contoTasseId : null;
    const fuori = conti.filter((c) => !c.archiviato && !c.contaInDisponibile && c.id !== contoTasse);
    const oggiISO = oggiRomaISO(today);
    setRientri(rientriLetti);
    setContiCassetti(fuori);
    setGoals(
      conSuConto(
        openGoals.map((g, i) => ({
          ...g,
          specoCollegato: speseCollegate[i],
          versatoNellaFinestra: conferme[g.id]?.versato ?? null,
          confermatoMese: conferme[g.id]?.mese ?? 0,
          rientroMaturato: maturatoPerCassetto(rientriLetti, g.id, oggiISO),
        })),
        spostati,
        new Set(fuori.map((c) => c.id)),
        today
      )
    );
    setCategories(cats);
    setCaricato(true);
  }

  useEffect(() => {
    refresh().catch(fail);
  }, [fail]);

  // Un link come /goals#goal-<id> (il promemoria del versamento) porta alla riga: la lista si disegna dopo
  // il caricamento, quindi il browser da solo non la trova. Una volta sola, alla prima lista.
  useEffect(() => {
    if (!caricato) return;
    const hash = window.location.hash;
    if (!hash.startsWith('#goal-')) return;
    document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' });
  }, [caricato]);

  // /goals?versa=<id>: un id fuori formato non fa niente; un id che non è fra i cassetti aperti non apre nulla.
  // L'ingresso si consuma pulendo l'indirizzo; il cassetto resta aperto. versaId si azzera a lista caricata
  // senza ingresso, così lo stesso link funziona di nuovo.
  useEffect(() => {
    if (versa !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- l'ingresso arriva dall'indirizzo, dopo il primo render
      setVersaId(/^[0-9a-fA-F-]{8,64}$/.test(versa) ? versa : null);
      router.replace('/goals');
    } else if (caricato) {
      setVersaId(null);
    }
  }, [versa, caricato, router]);

  useEffect(() => {
    if (!caricato || !versaId) return;
    document.getElementById(`goal-${versaId}`)?.scrollIntoView?.({ block: 'start' });
  }, [caricato, versaId]);

  // /goals?nuovo=1 (dai primi passi) apre subito il modulo del nuovo obiettivo; con nome e importo
  // validi (dalla lista d'attesa) il modulo parte già compilato.
  // Anche se la pagina è già aperta: l'ingresso si consuma pulendo l'indirizzo.
  useEffect(() => {
    if (!params.has('nuovo')) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'ingresso arriva dall'indirizzo, dopo il primo render
    setPrecompilato(leggiPrecompilato(ricerca));
    setCreando(true);
    router.replace('/goals');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reagisce solo al cambio di indirizzo
  }, [ricerca, router]);

  async function handleCreate(payload: GoalPayload) {
    const supabase = createClient();
    await createGoal(supabase, payload);
    setCreando(false);
    setPrecompilato(null);
    await refresh();
  }

  async function handleUpdate(payload: GoalPayload) {
    if (!editingGoal) return;
    const supabase = createClient();
    await updateGoal(supabase, editingGoal.id, payload);
    setEditingGoal(null);
    await refresh();
  }

  async function handleHoMessoDaParte(goal: GoalWithQuotaMensile, importo: number, data: string) {
    const supabase = createClient();
    await confermaVersamento(supabase, goal.id, importo, data);
    // Dopo la scrittura niente eccezioni: la conferma è fatta, la riga si aggiorna alla prossima apertura.
    await refresh().catch(() => {});
  }

  async function handleFermaRientro(id: string) {
    await fermaRientro(createClient(), id, oggiRomaISO());
    await refresh().catch(() => {});
  }

  function handleClose(goal: GoalWithQuotaMensile) {
    const cambia = (nascondi: boolean) =>
      setNascosti((prima) => {
        const dopo = new Set(prima);
        if (nascondi) dopo.add(goal.id);
        else dopo.delete(goal.id);
        return dopo;
      });
    eliminaConAnnulla({
      id: goal.id,
      testo: 'Cassetto chiuso.',
      nascondi: () => cambia(true),
      ripristina: () => cambia(false),
      esegui: async () => {
        const supabase = createClient();
        await closeGoal(supabase, goal.id);
        // Dopo la scrittura niente eccezioni: un nuovo tentativo ripeterebbe un'azione già fatta.
        await refresh().catch(() => {});
      },
    });
  }

  const goalsConQuota = goals.filter((g) => !nascosti.has(g.id)).map((g) => {
    const oggi = new Date();
    return {
      ...g,
      quotaMensile: computeQuotaMensile(g, oggi),
      accantonato: accantonatoObiettivo(g, oggi),
      ...(g.suConto
        ? {
            nomeConto: contiCassetti.find((c) => c.id === g.suConto!.accountId)?.nome,
            sulConto: sulConto(g),
            daSpostare: daSpostareCassetto(g, oggi),
          }
        : {}),
    };
  });

  return (
    <>
      <ObiettiviVista
        goals={goalsConQuota}
        rientri={rientri}
        categories={categories}
        onNuovo={() => {
          setPrecompilato(null);
          setCreando(true);
        }}
        onEdit={setEditingGoal}
        onClose={handleClose}
        onHoMessoDaParte={handleHoMessoDaParte}
        versaId={versaId}
        onFermaRientro={handleFermaRientro}
      />

      {creando && (
        <FoglioInferiore
          titolo="Nuovo cassetto"
          onClose={() => {
            setCreando(false);
            setPrecompilato(null);
          }}
        >
          <CreateGoalForm
            categories={categories}
            conti={contiCassetti.map((c) => ({ id: c.id, nome: c.nome }))}
            initial={precompilato}
            onSubmit={handleCreate}
          />
        </FoglioInferiore>
      )}

      {editingGoal && (
        <FoglioInferiore titolo="Modifica cassetto" onClose={() => setEditingGoal(null)}>
          <CreateGoalForm
            categories={categories}
            conti={contiDiModifica(contiCassetti, editingGoal.accountId ?? null)}
            initial={{
              nome: editingGoal.nome,
              importoTarget: editingGoal.importoTarget,
              modalita: editingGoal.modalita,
              scadenza: editingGoal.scadenza,
              categoriaId: editingGoal.categoriaId,
              ricorrente: editingGoal.ricorrente,
              frequenzaMesi: editingGoal.frequenzaMesi,
              accountId: editingGoal.accountId ?? null,
            }}
            submitLabel="Salva modifiche"
            onCancel={() => setEditingGoal(null)}
            onSubmit={handleUpdate}
          />
        </FoglioInferiore>
      )}
    </>
  );
}

// In modifica il conto attuale del cassetto resta fra le scelte anche se non è più fuori dal disponibile,
// così salvare senza toccarlo non lo cambia.
function contiDiModifica(conti: Account[], attuale: string | null): { id: string; nome: string }[] {
  const scelte = conti.map((c) => ({ id: c.id, nome: c.nome }));
  if (attuale && !scelte.some((c) => c.id === attuale)) scelte.push({ id: attuale, nome: 'Il conto di adesso' });
  return scelte;
}
