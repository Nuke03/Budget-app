import type { SupabaseClient } from '@supabase/supabase-js';
import { getAccounts } from '@/lib/data/accounts';
import { getCategories } from '@/lib/data/categories';
import { getOpenGoals } from '@/lib/data/goals';
import { getSpecoCollegatoPerObiettivi } from '@/lib/data/goalSpending';
import type { CasaCorrente } from '@/lib/data/households';
import { casa as scopeCasa } from '@/lib/data/scope';
import { getTransactions } from '@/lib/data/transactions';
import { getPlanVersions, type PlanBundle } from '@/lib/data/householdPlans';
import { getTransfers } from '@/lib/data/transfers';
import { getControlliRecenti } from '@/lib/data/balanceChecks';
import { accantonatoObiettivo } from '@/lib/calculations/accantonato';
import { maturatoPerCassetto, type Rientro } from '@/lib/calculations/rientri';
import { getRientri } from '@/lib/data/rientri';
import { computeDaPagareMese, computeDisponibileCasa, type DisponibileCasa } from '@/lib/calculations/casa/disponibileCasa';
import { dividiSpeseDelMese } from '@/lib/calculations/casa/speseDelMese';
import { calcolaRegistriCasa } from '@/lib/calculations/casa/registri';
import { meseRomaISO, oggiRomaData, oggiRomaISO } from '@/lib/calculations/casa/oggi';
import type { DebitoMembro } from '@/lib/calculations/casa/debitiMembri';
import { pianoInVigore, versatoInAnticipo, type RigaMese } from '@/lib/calculations/casa/versamenti';
import type { Account, BudgetGoal, Category, Transaction, Transfer } from '@/lib/types';

export interface CasaAggiunta {
  householdId: string;
  meUserId: string;
  nomi: { userId: string; nome: string }[];
  conti: Account[];
  categorie: Category[];
  obiettivi: BudgetGoal[];
  // Solo per la Home: per ogni fondo, quanto è stato speso e non è ancora rientrato (da qui parte "Rimetti a rate").
  spesoDaRientrare?: Record<string, number>;
}

export interface CasaData {
  casa: CasaCorrente;
  aggiunta: CasaAggiunta;
  transazioni: Transaction[];
  obiettiviConAccantonato: (BudgetGoal & { accantonato: number })[];
  disponibile: DisponibileCasa;
  // Il cuscinetto di oggi; null se nessun piano è ancora in vigore.
  cuscinetto: { attuale: number; obiettivo: number; quotaMensile: number } | null;
  trasferimenti: Transfer[];
  crediti: Record<string, number>;
  piani: PlanBundle[];
  righe: Record<string, RigaMese[]>;
  debiti: DebitoMembro[];
  // L'ultimo controllo del saldo e l'ultimo check-in mensile della casa.
  controlli: { ultimoControllo: string | null; ultimoCheckinMese: string | null };
}

export async function loadCasaAggiunta(
  supabase: SupabaseClient,
  casa: CasaCorrente
): Promise<CasaAggiunta> {
  const scope = scopeCasa(casa.household.id);
  const [conti, categorie, obiettivi] = await Promise.all([
    getAccounts(supabase, scope),
    getCategories(supabase, scope),
    getOpenGoals(supabase, scope),
  ]);
  return {
    householdId: casa.household.id,
    meUserId: casa.me.userId,
    nomi: casa.members.map((m) => ({ userId: m.userId, nome: m.displayName })),
    conti,
    categorie,
    obiettivi,
  };
}

export async function loadCasaData(
  supabase: SupabaseClient,
  casa: CasaCorrente,
  adesso: Date = new Date()
): Promise<CasaData> {
  const today = oggiRomaData(adesso);
  // Lo speso collegato ai fondi segue subito la lettura degli obiettivi, in parallelo con il resto.
  const aggiuntaInCorso = loadCasaAggiunta(supabase, casa);
  const [aggiunta, speso, transazioni, trasferimenti, piani, controlli, rientri] = await Promise.all([
    aggiuntaInCorso,
    aggiuntaInCorso.then((a) =>
      getSpecoCollegatoPerObiettivi(supabase, a.obiettivi, today, scopeCasa(casa.household.id))
    ),
    getTransactions(supabase, scopeCasa(casa.household.id)),
    getTransfers(supabase, scopeCasa(casa.household.id)),
    getPlanVersions(supabase, casa.household.id),
    getControlliRecenti(supabase, casa.household.id),
    // I rientri dei cassetti di casa: se non si leggono, i numeri sono quelli senza rientri.
    getRientri(supabase, scopeCasa(casa.household.id)).catch(() => [] as Rientro[]),
  ]);
  const { righe, crediti, debiti } = calcolaRegistriCasa({
    piani,
    trasferimenti,
    spese: transazioni,
    membri: casa.members,
    oggi: oggiRomaISO(adesso),
  });
  const totaleCrediti = Object.values(crediti).reduce((s, v) => s + v, 0);

  const oggiISO = oggiRomaISO(adesso);
  const obiettiviConSpeso = aggiunta.obiettivi.map((g) => ({
    ...g,
    specoCollegato: speso[g.id] ?? 0,
    rientroMaturato: maturatoPerCassetto(rientri, g.id, oggiISO),
  }));

  const obiettiviConAccantonato = obiettiviConSpeso.map(({ specoCollegato, rientroMaturato, ...g }) => ({
    ...g,
    accantonato: accantonatoObiettivo({ ...g, specoCollegato, rientroMaturato }, today),
  }));

  const mese = meseRomaISO(adesso);
  const pianoOra = pianoInVigore(piani, mese);
  const speseMese = pianoOra
    ? {
        voci: pianoOra.items,
        spese: transazioni,
        mese,
        obiettiviApertiIds: obiettiviConSpeso.filter((g) => g.stato === 'aperto').map((g) => g.id),
      }
    : null;

  const disponibile = computeDisponibileCasa({
    conti: aggiunta.conti,
    obiettivi: obiettiviConSpeso,
    today,
    crediti: totaleCrediti,
    daPagareMese: speseMese ? computeDaPagareMese(speseMese) : 0,
    speseDelMese: speseMese ? dividiSpeseDelMese(speseMese) : undefined,
    versatoDopo: versatoInAnticipo(trasferimenti, mese),
    cuscinettoObiettivo: pianoOra?.plan.cuscinettoObiettivo ?? 0,
    cuscinettoQuotaMensile: pianoOra?.plan.cuscinettoQuotaMensile ?? 0,
  });
  const cuscinetto = pianoOra
    ? {
        attuale: disponibile.cuscinetto,
        obiettivo: pianoOra.plan.cuscinettoObiettivo,
        quotaMensile: pianoOra.plan.cuscinettoQuotaMensile,
      }
    : null;

  return {
    casa,
    aggiunta,
    transazioni,
    obiettiviConAccantonato,
    disponibile,
    cuscinetto,
    trasferimenti,
    crediti,
    piani,
    righe,
    debiti,
    controlli,
  };
}
