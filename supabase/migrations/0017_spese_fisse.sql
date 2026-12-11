-- 0017_spese_fisse.sql
-- Dopo la 0016. Spese fisse (abbonamenti, canone, assicurazione): voci personali e registro degli addebiti.
--   spese_fisse: una riga per voce (nome, importo, ogni quanti mesi, primo addebito, giorno scelto, conto, categoria, stato).
--   spese_fisse_addebiti: una riga per voce e data di addebito, con il movimento creato. Unico per (voce, data):
--     se il movimento viene cancellato la riga resta con transaction_id null e l'addebito non si registra di nuovo.
--   spostamenti.spesa_fissa_id: lo spostamento fatto per una riserva di spesa fissa.
--   promemoria_utente.ultima_spesa_fissa_avvisata: per l'avviso "Oggi è uscito ...".
--   registra_addebito_fisso: registra un addebito una volta sola (movimento e saldo atomici).
--   sposta_per_spesa_fissa: come sposta_soldi, ma scrive anche spesa_fissa_id.
--   ricomincia_da_zero (create or replace dalla 0015, stessi grant): cancella anche registro e voci di chi chiama.
-- Le date (e i giorni 29-31) le calcola l'app; il database garantisce atomicità e "una volta sola".
-- Lanciare a mano, una volta. Idempotente: create table if not exists, drop policy if exists, create or replace.
-- Rollback: in fondo al file.
begin;

-- =====================================================================
-- 1. Tabelle
-- =====================================================================

create table if not exists public.spese_fisse (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 60),
  importo numeric(12,2) not null check (importo > 0 and importo < 1000000000),
  frequenza_mesi int not null check (frequenza_mesi in (1, 2, 3, 6, 12)),
  primo_addebito date not null,
  -- il giorno scelto da chi la crea: nei mesi corti la data cade a fine mese, il giorno resta questo
  giorno_addebito smallint not null check (giorno_addebito between 1 and 31),
  -- una rata per ogni addebito del ciclo annuale (12 / frequenza_mesi), tutte maggiori di zero
  importi_rate numeric(12,2)[] null check (
    importi_rate is null
    or (array_length(importi_rate, 1) = 12 / frequenza_mesi
        and 0 < all (importi_rate)
        and 1000000000 > all (importi_rate))
  ),
  account_id uuid null references public.accounts(id) on delete set null,
  categoria_id uuid null references public.categories(id) on delete set null,
  stato text not null default 'attiva' check (stato in ('attiva', 'fermata')),
  creata_il date not null,
  fermata_il date null,
  modificata_il date not null,
  created_at timestamptz not null default now(),
  -- fermata_il c'è se e solo se la voce è fermata
  check ((stato = 'attiva') = (fermata_il is null))
);

create table if not exists public.spese_fisse_addebiti (
  spesa_fissa_id uuid not null references public.spese_fisse(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data date not null,
  importo numeric(12,2) not null check (importo > 0 and importo < 1000000000),
  transaction_id uuid null references public.transactions(id) on delete set null,
  registrato_il date not null,
  primary key (spesa_fissa_id, data)
);

create index if not exists spese_fisse_user_idx on public.spese_fisse (user_id);
create index if not exists spese_fisse_addebiti_user_idx on public.spese_fisse_addebiti (user_id);
create index if not exists spese_fisse_addebiti_tx_idx on public.spese_fisse_addebiti (transaction_id);

alter table public.spostamenti
  add column if not exists spesa_fissa_id uuid null references public.spese_fisse(id) on delete set null;

alter table public.promemoria_utente
  add column if not exists ultima_spesa_fissa_avvisata text null;

-- =====================================================================
-- 2. RLS: solo il proprietario
-- =====================================================================

alter table public.spese_fisse enable row level security;
drop policy if exists spese_fisse_proprie on public.spese_fisse;
create policy spese_fisse_proprie on public.spese_fisse for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.spese_fisse_addebiti enable row level security;
drop policy if exists spese_fisse_addebiti_proprie on public.spese_fisse_addebiti;
-- la voce deve essere di chi scrive: la chiave esterna non passa dalla RLS, senza questo B scriverebbe su una voce di A
create policy spese_fisse_addebiti_proprie on public.spese_fisse_addebiti for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.spese_fisse s
                where s.id = spese_fisse_addebiti.spesa_fissa_id and s.user_id = (select auth.uid()))
  )
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.spese_fisse s
                where s.id = spese_fisse_addebiti.spesa_fissa_id and s.user_id = (select auth.uid()))
  );

-- =====================================================================
-- 3. registra_addebito_fisso: un addebito si registra una volta sola
-- Si scrive prima il registro (on conflict do nothing): se la riga c'era già, anche cancellata dopo, torna null.
-- Due chiamate insieme: la seconda aspetta la prima e poi non inserisce niente. Poi movimento e saldo.
-- Con il conto eliminato (account_id null) la spesa si registra senza conto. Conto archiviato o della Casa: rifiutato.
-- =====================================================================

create or replace function public.registra_addebito_fisso(p_voce uuid, p_data date, p_importo numeric)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v public.spese_fisse%rowtype;
  a public.accounts%rowtype;
  v_oggi date := public._casa_oggi();
  v_tx uuid;
begin
  if p_importo is null or p_importo <= 0 or p_importo >= 1000000000 or p_importo <> round(p_importo, 2) then
    raise exception 'importo non valido';
  end if;
  if p_data is null or p_data > v_oggi then raise exception 'data non valida'; end if;
  select * into v from public.spese_fisse where id = p_voce and user_id = (select auth.uid());
  if not found then raise exception 'spesa fissa non valida'; end if;
  if p_data < v.creata_il then raise exception 'data non valida'; end if;
  if v.stato = 'fermata' and p_data > v.fermata_il then raise exception 'spesa fissa fermata'; end if;
  if v.account_id is not null then
    select * into a from public.accounts
    where id = v.account_id and user_id = (select auth.uid()) for update;
    if not found or a.archiviato or a.household_id is not null then raise exception 'conto non valido'; end if;
  end if;

  insert into public.spese_fisse_addebiti (spesa_fissa_id, data, importo, registrato_il)
  values (v.id, p_data, p_importo, v_oggi)
  on conflict (spesa_fissa_id, data) do nothing;
  if not found then return null; end if;

  insert into public.transactions (tipo, importo, data, categoria_id, account_id, descrizione, stima)
  values ('expense', p_importo, p_data, v.categoria_id, v.account_id, v.nome, false)
  returning id into v_tx;
  if v.account_id is not null then
    update public.accounts set saldo_attuale = saldo_attuale - p_importo where id = v.account_id;
    if not found then raise exception 'conto non valido'; end if;
  end if;
  update public.spese_fisse_addebiti set transaction_id = v_tx
  where spesa_fissa_id = v.id and data = p_data;
  return v_tx;
end $$;

-- =====================================================================
-- 4. sposta_per_spesa_fissa: come sposta_soldi (0013), con spesa_fissa_id sulla riga
-- La riga si scrive già completa: spostamenti non ha policy né privilegio di update.
-- Destinazione: il conto della voce. Entrambi i conti personali di chi chiama e non archiviati, bloccati in ordine di id.
-- =====================================================================

create or replace function public.sposta_per_spesa_fissa(p_voce uuid, p_da uuid, p_importo numeric, p_data date)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v public.spese_fisse%rowtype;
  n int;
  v_id uuid;
begin
  if p_importo is null or p_importo <= 0 or p_importo >= 1000000000 or p_importo <> round(p_importo, 2) then
    raise exception 'importo non valido';
  end if;
  if p_data is null or p_data > public._casa_oggi() then raise exception 'data non valida'; end if;
  select * into v from public.spese_fisse where id = p_voce and user_id = (select auth.uid());
  if not found then raise exception 'spesa fissa non valida'; end if;
  if v.account_id is null then raise exception 'conto non valido'; end if;
  if p_da is null or p_da = v.account_id then raise exception 'conto non valido'; end if;
  select count(*) into n from (
    select id from public.accounts
    where id in (p_da, v.account_id) and user_id = (select auth.uid()) and household_id is null and not archiviato
    order by id for update
  ) s;
  if n <> 2 then raise exception 'conto non valido'; end if;
  update public.accounts set saldo_attuale = saldo_attuale - p_importo where id = p_da;
  update public.accounts set saldo_attuale = saldo_attuale + p_importo where id = v.account_id;
  insert into public.spostamenti (da_account_id, a_account_id, importo, data, spesa_fissa_id)
  values (p_da, v.account_id, p_importo, p_data, v.id)
  returning id into v_id;
  return v_id;
end $$;

-- =====================================================================
-- 5. ricomincia_da_zero: cancella anche registro e voci delle spese fisse
-- Come nella 0015 (security definer, la Casa non si tocca, ogni istruzione è filtrata da v_me, crea_categorie_iniziali per ultima).
-- =====================================================================

create or replace function public.ricomincia_da_zero()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'non autenticato'; end if;

  -- 1. il percorso
  delete from public.percorso_avvisi where user_id = v_me;
  delete from public.percorso_lezioni where user_id = v_me;
  delete from public.percorso_utente where user_id = v_me;
  delete from public.lista_attesa where user_id = v_me;

  -- 2. la P.IVA (solo personale)
  delete from public.piva_quote_scartate where user_id = v_me;
  delete from public.piva_scadenze where user_id = v_me;
  delete from public.piva_accantonamenti where user_id = v_me;
  delete from public.piva_fatture where user_id = v_me;
  delete from public.piva_settings where user_id = v_me;

  -- 2b. le agevolazioni (solo personali)
  delete from public.agevolazioni_stati where user_id = v_me;
  delete from public.agevolazioni_situazione where user_id = v_me;

  -- 2c. le spese fisse (solo personali): registro e voci, prima dei movimenti
  delete from public.spese_fisse_addebiti where user_id = v_me;
  delete from public.spese_fisse where user_id = v_me;

  -- 3. rientri, spostamenti, versamenti degli obiettivi, trasferimenti e movimenti personali
  delete from public.rientri where user_id = v_me and household_id is null;
  delete from public.spostamenti where user_id = v_me;
  delete from public.goal_versamenti where user_id = v_me;
  delete from public.transfers where user_id = v_me and household_id is null;
  delete from public.transactions where user_id = v_me and household_id is null;

  -- 4. conti personali: si cancellano quelli a cui la Casa non punta (transfers e balance_checks sono restrict)
  delete from public.accounts a
  where a.user_id = v_me and a.household_id is null
    and not exists (select 1 from public.transactions t where t.household_id is not null and t.account_id = a.id)
    and not exists (select 1 from public.transfers x
                    where x.household_id is not null and (x.da_account_id = a.id or x.a_account_id = a.id))
    and not exists (select 1 from public.balance_checks b where b.household_id is not null and b.account_id = a.id);
  -- quelli che restano sono usati dalla Casa: si archiviano
  update public.accounts
  set archiviato = true, conta_in_disponibile = false, saldo_attuale = 0
  where user_id = v_me and household_id is null;

  -- 5. obiettivi personali: stessa regola
  delete from public.budget_goals g
  where g.user_id = v_me and g.household_id is null
    and not exists (select 1 from public.transactions t where t.household_id is not null and t.goal_id = g.id)
    and not exists (select 1 from public.household_plan_items i where i.goal_id = g.id)
    and not exists (select 1 from public.household_checkins c where c.household_id is not null and c.goal_id = g.id);
  update public.budget_goals
  set stato = 'chiuso'
  where user_id = v_me and household_id is null;

  -- 6. categorie personali: stessa regola (anche un obiettivo rimasto può puntarci)
  delete from public.categories c
  where c.user_id = v_me and c.household_id is null
    and not exists (select 1 from public.transactions t where t.household_id is not null and t.categoria_id = c.id)
    and not exists (select 1 from public.household_plan_items i where i.categoria_id = c.id)
    and not exists (select 1 from public.budget_goals g where g.categoria_id = c.id);
  update public.categories
  set archiviata = true
  where user_id = v_me and household_id is null;

  -- 7. le categorie di partenza
  perform public.crea_categorie_iniziali();
end $$;

revoke all on function public.ricomincia_da_zero() from public, anon;
grant execute on function public.ricomincia_da_zero() to authenticated;

-- =====================================================================
-- 6. GRANT: solo gli utenti autenticati eseguono le funzioni nuove
-- =====================================================================

revoke execute on function public.registra_addebito_fisso(uuid, date, numeric) from public, anon, authenticated;
grant execute on function public.registra_addebito_fisso(uuid, date, numeric) to authenticated;
revoke execute on function public.sposta_per_spesa_fissa(uuid, uuid, numeric, date) from public, anon, authenticated;
grant execute on function public.sposta_per_spesa_fissa(uuid, uuid, numeric, date) to authenticated;

commit;

-- ROLLBACK (solo se serve; perde le spese fisse e il loro registro):
-- drop function if exists public.sposta_per_spesa_fissa(uuid, uuid, numeric, date);
-- drop function if exists public.registra_addebito_fisso(uuid, date, numeric);
-- alter table public.promemoria_utente drop column if exists ultima_spesa_fissa_avvisata;
-- alter table public.spostamenti drop column if exists spesa_fissa_id;
-- drop table if exists public.spese_fisse_addebiti;
-- drop table if exists public.spese_fisse;
-- ricomincia_da_zero si riporta alla versione precedente rieseguendo la sua definizione dalla 0015.
