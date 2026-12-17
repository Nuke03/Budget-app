import type { SupabaseClient } from '@supabase/supabase-js';
import { leggiTutte } from './leggiTutte';
import { getPlanVersions } from './householdPlans';
import { getTransfers } from './transfers';
import { getControlliRecenti } from './balanceChecks';
import { casa as scopeCasa } from './scope';
import { calcolaRegistriCasa } from '@/lib/calculations/casa/registri';
import { meseRomaISO, oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { meseDaControllare } from '@/lib/calculations/casa/checkin';
import { pianoDelMese } from '@/lib/calculations/casa/versamenti';
import { chiGestisce } from '@/lib/calculations/supporto/gestore';
import { mappaSpesaFissa, COLONNE_SPESA_FISSA, type SpesaFissaRow } from './speseFisse';
import { riservaSpeseFisse, ultimoAddebitoPrima } from '@/lib/calculations/speseFisse';
import { conSuConto, daSpostareCassetto, type SpostatoCassetto } from '@/lib/calculations/cassettiSuConto';
import { schedeSposta, spostaPerConto } from '@/lib/calculations/spostaSulConto';
import { finestraSpeseGoal } from '@/lib/calculations/accantonato';
import { getSpecoCollegatoPerObiettivi } from './goalSpending';
import { PERSONALE } from './scope';
import type { BudgetGoal, GoalModalita } from '@/lib/types';
import { marcatoreFisse, vociAvvisateNelMese, type StatoPersona } from '@/lib/calculations/supporto/notifiche';
import type { Household, HouseholdMember } from '@/lib/types';

// Lato server, con il client `service_role` passato da fuori: questo modulo non crea client e non
// legge nessuna chiave. Le colonne lette sono solo quelle che servono a decidere la notifica.
export interface IscrizionePush {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PersonaDaAvvisare {
  stato: StatoPersona;
  iscrizioni: IscrizionePush[];
}

interface RigaIscrizione extends IscrizionePush {
  user_id: string;
}
interface RigaPromemoria {
  user_id: string;
  notifiche_attive: boolean | null;
  ultima_spese_il: string | null;
  ultima_checkin_il: string | null;
  ultimo_versamento_mese: string | null;
  nessuna_spesa_fino_al: string | null;
  ultima_notifica_il: string | null;
  ultima_scadenza_avvisata: string | null;
}
interface RigaScadenza {
  id: string;
  user_id: string;
  descrizione: string;
  data: string;
}
interface RigaMembro {
  household_id: string;
  user_id: string;
  display_name: string;
  joined_at: string;
  slot: number;
  attivo: boolean;
}
interface RigaCasa {
  id: string;
  nome: string;
  created_at: string;
  archiviata_il: string | null;
  created_by: string;
}

type DatiCasa = Pick<StatoPersona, 'gestisce' | 'checkinDaFare' | 'versamento'>;
const SENZA_CASA: DatiCasa = { gestisce: false, checkinDaFare: null, versamento: null };

const COLONNE_MEMBRO = 'household_id, user_id, display_name, joined_at, slot, attivo';

// `.in()` finisce nell'indirizzo della richiesta: a blocchi, perché non diventi troppo lungo.
const PER_BLOCCO = 100;
function blocchi(ids: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += PER_BLOCCO) out.push(ids.slice(i, i + PER_BLOCCO));
  return out;
}
async function aBlocchi<T>(ids: string[], leggi: (blocco: string[]) => PromiseLike<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (const b of blocchi(ids)) out.push(...(await leggi(b)));
  return out;
}

async function datiDellaCasa(
  admin: SupabaseClient,
  household: Household,
  membri: HouseholdMember[],
  oggi: string,
): Promise<Map<string, DatiCasa>> {
  const [piani, trasferimenti, controlli] = await Promise.all([
    getPlanVersions(admin, household.id),
    getTransfers(admin, scopeCasa(household.id)),
    getControlliRecenti(admin, household.id),
  ]);
  // Le spese servono solo ai crediti, che qui non si usano: nessun importo di spesa viene letto.
  const { righe } = calcolaRegistriCasa({ piani, trasferimenti, spese: [], membri, oggi });
  const mese = meseRomaISO(new Date(`${oggi}T12:00:00Z`));
  const piano = pianoDelMese(piani, mese);
  const gestore = chiGestisce(household, membri);
  const daControllare = meseDaControllare({
    oggi,
    righe: Object.values(righe).flat(),
    ultimoCheckinMese: controlli.ultimoCheckinMese,
  });

  const out = new Map<string, DatiCasa>();
  for (const m of membri) {
    const riga = (righe[m.userId] ?? []).find((r) => r.mese === mese);
    const gestisce = gestore === m.userId;
    out.set(m.userId, {
      gestisce,
      checkinDaFare: gestisce ? daControllare : null,
      versamento:
        piano && riga && riga.atteso > 0
          ? { giorno: piano.plan.giornoVersamento, importo: riga.atteso, versato: riga.versato, mese }
          : null,
    });
  }
  return out;
}

// Quando è stata creata l'ultima transazione della persona, di qualunque spazio. Il cron legge per
// persona e non per casa: solo created_at, mai importi o descrizioni.
async function ultimaCreazioneDi(admin: SupabaseClient, userId: string): Promise<string | null> {
  // household: per id
  const { data, error } = await admin
    .from('transactions')
    .select('created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return ((data ?? [])[0] as { created_at: string } | undefined)?.created_at ?? null;
}

interface RigaCassetto {
  id: string;
  user_id: string;
  nome: string;
  importo_target: number | string;
  modalita: GoalModalita;
  scadenza: string | null;
  ricorrente: boolean;
  frequenza_mesi: number | null;
  created_at: string;
  accantona_da: string | null;
  account_id: string;
}

// I cassetti aperti su un conto, per persona. Se non si leggono (o la colonna non c'è ancora, migrazione 0018):
// nessuno, e restano le sole spese fisse.
async function cassettiSuUnConto(
  admin: SupabaseClient,
  utenti: string[],
  oggiData: Date,
): Promise<{ goals: (BudgetGoal & { userId: string; specoCollegato: number })[]; spostati: (SpostatoCassetto & { userId: string })[] }> {
  try {
    const righe = await aBlocchi(utenti, async (blocco) => {
      const { data, error } = await admin
        .from('budget_goals')
        .select('id, user_id, nome, importo_target, modalita, scadenza, ricorrente, frequenza_mesi, created_at, accantona_da, account_id')
        .in('user_id', blocco)
        .is('household_id', null)
        .eq('stato', 'aperto')
        .not('account_id', 'is', null);
      if (error) throw error;
      return (data ?? []) as RigaCassetto[];
    });
    if (righe.length === 0) return { goals: [], spostati: [] };
    const goals: (BudgetGoal & { userId: string })[] = righe.map((r) => ({
      id: r.id,
      userId: r.user_id,
      nome: r.nome,
      importoTarget: Number(r.importo_target),
      modalita: r.modalita,
      scadenza: r.scadenza,
      categoriaId: null,
      ricorrente: r.ricorrente,
      frequenzaMesi: r.frequenza_mesi,
      stato: 'aperto',
      createdAt: r.created_at,
      accantonaDa: r.accantona_da,
      primoGiroPieno: true,
      accountId: r.account_id,
    }));
    const validi = goals.filter((g) => {
      try {
        finestraSpeseGoal(g, oggiData);
        return true;
      } catch {
        return false;
      }
    });
    if (validi.length === 0) return { goals: [], spostati: [] };
    const dal = validi.map((g) => finestraSpeseGoal(g, oggiData).da).reduce((min, d) => (d < min ? d : min));
    const [speso, spostati] = await Promise.all([
      getSpecoCollegatoPerObiettivi(admin, validi, oggiData, PERSONALE),
      aBlocchi(utenti, async (blocco) => {
        const { data, error } = await admin
          .from('spostamenti')
          .select('user_id, goal_id, a_account_id, importo, data')
          .in('user_id', blocco)
          .not('goal_id', 'is', null)
          .gte('data', dal);
        if (error) throw error;
        return ((data ?? []) as { user_id: string; goal_id: string; a_account_id: string | null; importo: number | string; data: string }[]).map(
          (s) => ({ userId: s.user_id, goalId: s.goal_id, aAccountId: s.a_account_id, importo: Number(s.importo), data: s.data }),
        );
      }),
    ]);
    return { goals: validi.map((g) => ({ ...g, specoCollegato: speso[g.id] ?? 0 })), spostati };
  } catch (e) {
    console.error('promemoria: cassetti non letti', e instanceof Error ? e.message : e);
    return { goals: [], spostati: [] };
  }
}

// La scheda "Sposta" più vicina, per ogni persona che ne ha una: le stesse della Home (una spesa fissa da sola,
// o un bonifico unico per conto con cassetti e spese fisse). Conti personali non archiviati; quelli del
// disponibile non chiedono niente (il conto tasse della P.IVA guidata è fuori dal disponibile).
// Una persona che non si legge, o tabelle non ancora create (migrazioni 0017 e 0018), non ha nessun avviso.
async function fisseDaSpostarePerUtente(
  admin: SupabaseClient,
  utenti: string[],
  oggi: string,
): Promise<{ fisse: Map<string, { voceId: string; testo: string; marcatore: string }>; ultimaAvvisata: Map<string, string | null> }> {
  const out = new Map<string, { voceId: string; testo: string; marcatore: string }>();
  const ultimaAvvisata = new Map<string, string | null>();
  const oggiData = new Date(`${oggi}T12:00:00Z`);
  try {
    // Colonna della migrazione 0017: letta a parte, così senza migrazione il resto del cron non si ferma.
    const avvisi = await aBlocchi(utenti, async (blocco) => {
      const { data, error } = await admin
        .from('promemoria_utente')
        .select('user_id, ultima_spesa_fissa_avvisata')
        .in('user_id', blocco);
      if (error) throw error;
      return (data ?? []) as { user_id: string; ultima_spesa_fissa_avvisata: string | null }[];
    });
    for (const a of avvisi) ultimaAvvisata.set(a.user_id, a.ultima_spesa_fissa_avvisata);

    const righe = await aBlocchi(utenti, async (blocco) => {
      const { data, error } = await admin
        .from('spese_fisse')
        .select(`${COLONNE_SPESA_FISSA}, user_id`)
        .in('user_id', blocco)
        .eq('stato', 'attiva');
      if (error) throw error;
      return (data ?? []) as (SpesaFissaRow & { user_id: string })[];
    });
    const cassetti = await cassettiSuUnConto(admin, utenti, oggiData);
    const conVoci = [...new Set([...righe.map((r) => r.user_id), ...cassetti.goals.map((g) => g.userId)])];
    if (conVoci.length === 0) return { fisse: out, ultimaAvvisata };

    const conti = await aBlocchi(conVoci, async (blocco) => {
      const { data, error } = await admin
        .from('accounts')
        .select('id, user_id, nome, conta_in_disponibile')
        .in('user_id', blocco)
        .is('household_id', null)
        .eq('archiviato', false);
      if (error) throw error;
      return (data ?? []) as { id: string; user_id: string; nome: string; conta_in_disponibile: boolean }[];
    });
    const tasse = await aBlocchi(conVoci, async (blocco) => {
      const { data, error } = await admin
        .from('piva_settings')
        .select('user_id, attivo, guidata_dal, conto_tasse_id, categoria_fatturato_id')
        .in('user_id', blocco);
      if (error) throw error;
      return (data ?? []) as {
        user_id: string;
        attivo: boolean;
        guidata_dal: string | null;
        conto_tasse_id: string | null;
        categoria_fatturato_id: string | null;
      }[];
    });
    // Con la P.IVA guidata il conto tasse non conta mai nel disponibile (come nella Home).
    const contoTasse = new Map(
      tasse
        .filter((t) => t.attivo && t.guidata_dal && t.conto_tasse_id && t.categoria_fatturato_id)
        .map((t) => [t.user_id, t.conto_tasse_id] as const),
    );
    // Come la Home: contano solo gli spostamenti dall'ultimo addebito (o dalla creazione) della voce più indietro.
    const conFisse = [...new Set(righe.map((r) => r.user_id))];
    const spostamenti =
      righe.length === 0
        ? []
        : await aBlocchi(conFisse, async (blocco) => {
            const dal = righe
              .map((r) => {
                const v = mappaSpesaFissa(r);
                return ultimoAddebitoPrima(v, oggi) ?? v.creataIl;
              })
              .reduce((min, d) => (d < min ? d : min));
            const { data, error } = await admin
              .from('spostamenti')
              .select('user_id, spesa_fissa_id, importo, data')
              .in('user_id', blocco)
              .not('spesa_fissa_id', 'is', null)
              .gte('data', dal)
              .order('data', { ascending: true });
            if (error) throw error;
            return (data ?? []) as { user_id: string; spesa_fissa_id: string; importo: number | string; data: string }[];
          });

    for (const userId of conVoci) {
      try {
        const voci = righe.filter((r) => r.user_id === userId).map(mappaSpesaFissa);
        const suoiConti = conti.filter((c) => c.user_id === userId);
        const nelDisponibile = new Set(suoiConti.filter((c) => c.conta_in_disponibile && c.id !== contoTasse.get(userId)).map((c) => c.id));
        const { daSpostare } = riservaSpeseFisse(
          voci,
          nelDisponibile,
          new Set(suoiConti.map((c) => c.id)),
          spostamenti
            .filter((s) => s.user_id === userId)
            .map((s) => ({ spesaFissaId: s.spesa_fissa_id, importo: Number(s.importo), data: s.data })),
          oggi,
        );
        // Il conto tasse resta fuori anche per i cassetti, come nella Home.
        const contiFuori = new Set(suoiConti.filter((c) => !c.conta_in_disponibile && c.id !== contoTasse.get(userId)).map((c) => c.id));
        const suoiCassetti = conSuConto(
          cassetti.goals.filter((g) => g.userId === userId),
          cassetti.spostati.filter((s) => s.userId === userId),
          contiFuori,
          oggiData,
        );
        const gruppi = spostaPerConto(
          suoiCassetti.map((g) => ({ goal: g, daSpostare: daSpostareCassetto(g, oggiData) })),
          daSpostare,
          suoiConti,
          oggi,
        );
        // La colonna ricorda le schede già avvisate questo mese: si prende la prima che non c'è ancora.
        const gia = vociAvvisateNelMese(ultimaAvvisata.get(userId) ?? null, oggi);
        const scelta = schedeSposta(gruppi, oggi).find((s) => !gia.includes(s.chiave));
        if (scelta) {
          out.set(userId, {
            voceId: scelta.chiave,
            testo: scelta.testo,
            marcatore: marcatoreFisse(oggi, [...gia, scelta.chiave]),
          });
        }
      } catch (e) {
        console.error('promemoria: spese fisse non lette', userId, e instanceof Error ? e.message : e);
      }
    }
  } catch (e) {
    console.error('promemoria: spese fisse non lette', e instanceof Error ? e.message : e);
  }
  return { fisse: out, ultimaAvvisata };
}

// Per ogni persona con almeno un dispositivo iscritto: lo stato che serve a decidiNotifica e le sue
// iscrizioni. Delle transazioni si legge solo quando sono state create, mai importi o descrizioni.
export async function leggiStatiPersone(admin: SupabaseClient, oggi: string): Promise<PersonaDaAvvisare[]> {
  const righeIscrizioni = await leggiTutte<RigaIscrizione>((da, a) =>
    admin
      .from('push_iscrizioni')
      .select('id, user_id, endpoint, p256dh, auth')
      .order('id', { ascending: true })
      .range(da, a),
  );
  const perUtente = new Map<string, IscrizionePush[]>();
  for (const r of righeIscrizioni) {
    const lista = perUtente.get(r.user_id) ?? [];
    lista.push({ id: r.id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth });
    perUtente.set(r.user_id, lista);
  }
  const utenti = [...perUtente.keys()];
  if (utenti.length === 0) return [];

  const righePromemoria = await aBlocchi(utenti, async (blocco) => {
    const { data, error } = await admin
      .from('promemoria_utente')
      .select(
        'user_id, notifiche_attive, ultima_spese_il, ultima_checkin_il, ultimo_versamento_mese, nessuna_spesa_fino_al, ultima_notifica_il, ultima_scadenza_avvisata',
      )
      .in('user_id', blocco);
    if (error) throw error;
    return (data ?? []) as RigaPromemoria[];
  });
  const promemoria = new Map(righePromemoria.map((r) => [r.user_id, r]));

  const { fisse } = await fisseDaSpostarePerUtente(admin, utenti, oggi);

  const ultime = await Promise.all(utenti.map((id) => ultimaCreazioneDi(admin, id)));
  const ultimaCreazione = new Map(utenti.map((id, i) => [id, ultime[i]] as const));

  // Le scadenze P.IVA (entro 7 giorni, non pagate né nascoste) di chi ha la P.IVA attiva.
  const conPiva = await aBlocchi(utenti, async (blocco) => {
    const { data, error } = await admin.from('piva_settings').select('user_id, attivo').in('user_id', blocco);
    if (error) throw error;
    return (data ?? []) as { user_id: string; attivo: boolean }[];
  });
  const attivi = conPiva.filter((r) => r.attivo).map((r) => r.user_id);
  const fra7 = new Date(Date.parse(`${oggi}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const righeScadenze = await aBlocchi(attivi, async (blocco) => {
    const { data, error } = await admin
      .from('piva_scadenze')
      .select('id, user_id, descrizione, data')
      .in('user_id', blocco)
      .is('pagata_il', null)
      .eq('nascosta', false)
      .gte('data', oggi)
      .lte('data', fra7)
      .order('data', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []) as RigaScadenza[];
  });
  // Tutte le scadenze della settimana, in ordine di data: una notifica sola le conta insieme.
  const scadenzePerUtente = new Map<string, RigaScadenza[]>();
  for (const r of righeScadenze) scadenzePerUtente.set(r.user_id, [...(scadenzePerUtente.get(r.user_id) ?? []), r]);

  // Le case attive degli iscritti, con tutti i loro membri attivi (serve a sapere chi gestisce).
  const datiPerUtente = new Map<string, DatiCasa>();
  const mieiMembri = await aBlocchi(utenti, async (blocco) => {
    const { data, error } = await admin
      .from('household_members')
      .select(COLONNE_MEMBRO)
      .in('user_id', blocco)
      .eq('attivo', true);
    if (error) throw error;
    return (data ?? []) as RigaMembro[];
  });
  const idCase = [...new Set(mieiMembri.map((m) => m.household_id))];
  if (idCase.length > 0) {
    const righeCase = await aBlocchi(idCase, async (blocco) => {
      const { data, error } = await admin
        .from('households')
        .select('id, nome, created_at, archiviata_il, created_by')
        .in('id', blocco)
        .is('archiviata_il', null);
      if (error) throw error;
      return (data ?? []) as RigaCasa[];
    });
    const righeMembri = await aBlocchi(
      righeCase.map((c) => c.id),
      async (blocco) => {
        const { data, error } = await admin
          .from('household_members')
          .select(COLONNE_MEMBRO)
          .in('household_id', blocco)
          .eq('attivo', true);
        if (error) throw error;
        return (data ?? []) as RigaMembro[];
      },
    );
    for (const c of righeCase) {
      const household: Household = {
        id: c.id,
        nome: c.nome,
        createdAt: c.created_at,
        archiviataIl: c.archiviata_il,
        createdBy: c.created_by,
      };
      const membri: HouseholdMember[] = righeMembri
        .filter((m) => m.household_id === c.id)
        .map((m) => ({
          householdId: m.household_id,
          userId: m.user_id,
          displayName: m.display_name,
          joinedAt: m.joined_at,
          slot: m.slot,
          attivo: m.attivo,
        }));
      try {
        for (const [userId, dati] of await datiDellaCasa(admin, household, membri, oggi)) {
          if (perUtente.has(userId) && !datiPerUtente.has(userId)) datiPerUtente.set(userId, dati);
        }
      } catch (e) {
        // Una casa che non si legge non toglie i promemoria delle spese a chi ci abita.
        console.error('promemoria: casa non letta', household.id, e instanceof Error ? e.message : e);
      }
    }
  }

  return utenti.map((userId) => {
    const p = promemoria.get(userId);
    const creata = ultimaCreazione.get(userId) ?? null;
    return {
      stato: {
        userId,
        iscritta: true,
        notificheAttive: p?.notifiche_attive ?? null,
        ultimaCreazione: creata ? oggiRomaISO(new Date(creata)) : null,
        ultimaSpeseIl: p?.ultima_spese_il ?? null,
        ultimaCheckinIl: p?.ultima_checkin_il ?? null,
        ultimoVersamentoMese: p?.ultimo_versamento_mese ?? null,
        ultimaNotificaIl: p?.ultima_notifica_il ?? null,
        nessunaSpesaFinoAl: p?.nessuna_spesa_fino_al ?? null,
        scadenze: (scadenzePerUtente.get(userId) ?? []).map((r) => ({ id: r.id, descrizione: r.descrizione, data: r.data })),
        ultimaScadenzaAvvisata: p?.ultima_scadenza_avvisata ?? null,
        fissaDaSpostare: fisse.get(userId) ?? null,
        ...(datiPerUtente.get(userId) ?? SENZA_CASA),
      },
      iscrizioni: perUtente.get(userId) ?? [],
    };
  });
}
