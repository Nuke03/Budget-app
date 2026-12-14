import type { SupabaseClient } from '@supabase/supabase-js';
import type { CasaCorrente } from '@/lib/data/households';
import { casa as scopeCasa } from '@/lib/data/scope';
import { getSpeseAnticipateCasa } from '@/lib/data/transactions';
import { getPlanVersions, type PlanBundle } from '@/lib/data/householdPlans';
import { getTransfers } from '@/lib/data/transfers';
import { getControlliRecenti } from '@/lib/data/balanceChecks';
import { calcolaRegistriCasa } from '@/lib/calculations/casa/registri';
import { oggiRomaISO, meseRomaISO } from '@/lib/calculations/casa/oggi';
import { riservaPersonale } from '@/lib/calculations/casa/riservoVersamento';
import type { DebitoMembro } from '@/lib/calculations/casa/debitiMembri';
import { pianoDelMese, prossimoVersamento, scadenzaDelMese, type RigaMese } from '@/lib/calculations/casa/versamenti';
import type { HouseholdMember } from '@/lib/types';

export interface CasaStato {
  householdId: string;
  nomeCasa: string;
  me: HouseholdMember;
  membri: HouseholdMember[];
  // La versione in vigore nel mese, altrimenti la prima futura.
  piano: PlanBundle | null;
  // Le righe del chiamante.
  righe: RigaMese[];
  // Le righe di tutta la casa: il check-in è della casa, non di chi guarda.
  righeCasa?: RigaMese[];
  riservaVersamento: number;
  // La quota del mese dopo di chi guarda, con la scadenza: la Home la mette da parte già ora se scade
  // prima della prossima entrata. Assente nei dati di prova.
  prossimo?: { riga: RigaMese; scadenza: string } | null;
  // La parte di `prossimo` che la Home ha già messo da parte (ed è dentro riservaVersamento). Solo per mostrarla.
  anticipo?: RigaMese | null;
  // Il giorno entro cui va versata la quota del mese in corso; null senza piano in vigore. Assente nei dati di prova.
  scadenzaMese?: string | null;
  // La quota del mese che la Home non toglie ancora (scade con la prossima entrata o dopo): già fuori da
  // riservaVersamento. Solo per mostrarla.
  rinviata?: RigaMese | null;
  debiti: DebitoMembro[];
  debitoDaRestituire: number;
  crediti: Record<string, number>;
  avvisoArretrati: boolean;
  controlli: { ultimoControllo: string | null; ultimoCheckinMese: string | null };
}

const MESI_ARRETRATI_MASSIMI = 2;

// Quanto la casa pesa sul disponibile personale di chi guarda. I registri sono quelli di
// calcolaRegistriCasa, gli stessi della pagina Casa.
export async function loadCasaStato(
  supabase: SupabaseClient,
  casa: CasaCorrente,
  now: Date = new Date()
): Promise<CasaStato> {
  const scope = scopeCasa(casa.household.id);
  const [piani, trasferimenti, spese, controlli] = await Promise.all([
    getPlanVersions(supabase, casa.household.id),
    getTransfers(supabase, scope),
    // Il credito verso la casa conta solo le spese pagate di tasca propria: non serve tutto lo storico.
    getSpeseAnticipateCasa(supabase, casa.household.id),
    getControlliRecenti(supabase, casa.household.id),
  ]);
  const { righe: righePerMembro, crediti, debiti } = calcolaRegistriCasa({
    piani,
    trasferimenti,
    spese,
    membri: casa.members,
    oggi: oggiRomaISO(now),
  });
  const righe = righePerMembro[casa.me.userId] ?? [];
  const { riservaVersamento, riservaDebiti } = riservaPersonale({ righe, userId: casa.me.userId, debiti });
  const prossimo = prossimoVersamento({
    userId: casa.me.userId,
    oggi: oggiRomaISO(now),
    piani,
    membri: casa.members.filter((m) => m.attivo !== false),
    transfers: trasferimenti,
  });
  return {
    householdId: casa.household.id,
    nomeCasa: casa.household.nome,
    me: casa.me,
    membri: casa.members,
    piano: pianoDelMese(piani, meseRomaISO(now)),
    righe,
    righeCasa: Object.values(righePerMembro).flat(),
    riservaVersamento,
    prossimo,
    scadenzaMese: scadenzaDelMese(piani, meseRomaISO(now)),
    debiti,
    debitoDaRestituire: riservaDebiti,
    crediti,
    avvisoArretrati: righe.filter((r) => r.mancano > 0).length > MESI_ARRETRATI_MASSIMI,
    controlli,
  };
}
