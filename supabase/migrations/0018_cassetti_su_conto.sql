-- 0018_cassetti_su_conto.sql
-- Dopo la 0017. I cassetti personali possono stare su un conto (es. un conto risparmio fuori dal disponibile).
--   budget_goals.account_id: dove stanno i soldi del cassetto. Null = sul conto di tutti i giorni, come prima.
--     Un trigger accetta solo un conto personale, non archiviato, di chi possiede il cassetto; mai un cassetto della casa.
--   spostamenti.goal_id: lo spostamento fatto per un cassetto.
--   sposta_sul_conto: un bonifico solo, diviso fra cassetti e spese fisse che stanno sullo stesso conto.
--     Una riga in spostamenti per ogni voce, così ognuna si può annullare con annulla_spostamento (0013).
-- Non cancella e non modifica nessuna riga. ricomincia_da_zero (0017) non cambia: cancella già spostamenti e cassetti.
-- Lanciare una volta. Idempotente: add column if not exists, create or replace, drop trigger if exists.
-- Rollback: in fondo al file.
begin;

-- =====================================================================
-- 1. Colonne
-- =====================================================================

alter table public.budget_goals
  add column if not exists account_id uuid null references public.accounts(id) on delete set null;

alter table public.spostamenti
  add column if not exists goal_id uuid null references public.budget_goals(id) on delete set null;

create index if not exists budget_goals_account_idx on public.budget_goals (account_id) where account_id is not null;
create index if not exists spostamenti_goal_idx on public.spostamenti (goal_id, data) where goal_id is not null;

-- =====================================================================
-- 2. Il conto di un cassetto: personale, non archiviato, dello stesso utente
-- La chiave esterna non passa dalla RLS: senza questo controllo B potrebbe puntare a un conto di A.
-- Si controlla solo quando il conto cambia: un conto archiviato dopo non blocca le altre modifiche al cassetto.
-- =====================================================================

create or replace function public.controlla_conto_cassetto()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if new.account_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.account_id is not distinct from old.account_id then return new; end if;
  if new.household_id is not null or not exists (
    select 1 from public.accounts a
    where a.id = new.account_id and a.user_id = new.user_id and a.household_id is null and not a.archiviato
  ) then
    raise exception 'conto non valido';
  end if;
  return new;
end $$;

drop trigger if exists budget_goals_controlla_conto on public.budget_goals;
create trigger budget_goals_controlla_conto before insert or update on public.budget_goals
  for each row execute function public.controlla_conto_cassetto();

-- =====================================================================
-- 3. sposta_sul_conto: un bonifico da p_da a p_a, diviso fra le voci
-- p_voci: [{"tipo": "cassetto" | "fissa", "id": uuid, "importo": numero}]. Ogni voce deve essere di chi chiama e
-- stare sul conto p_a. I saldi si muovono una volta, del totale. Tutto o niente. Torna quante righe ha scritto.
-- Conti bloccati in ordine di id, come sposta_soldi (0013).
-- =====================================================================

create or replace function public.sposta_sul_conto(p_da uuid, p_a uuid, p_data date, p_voci jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  v jsonb;
  v_tipo text;
  v_id uuid;
  v_importo numeric;
  v_totale numeric := 0;
  v_viste text[] := '{}';
  n int;
begin
  if p_data is null or p_data > public._casa_oggi() then raise exception 'data non valida'; end if;
  if p_da is null or p_a is null or p_da = p_a then raise exception 'conto non valido'; end if;
  if p_voci is null or jsonb_typeof(p_voci) <> 'array' or jsonb_array_length(p_voci) not between 1 and 100 then
    raise exception 'voci non valide';
  end if;
  select count(*) into n from (
    select id from public.accounts
    where id in (p_da, p_a) and user_id = (select auth.uid()) and household_id is null and not archiviato
    order by id for update
  ) s;
  if n <> 2 then raise exception 'conto non valido'; end if;

  for v in select value from jsonb_array_elements(p_voci) loop
    v_tipo := v ->> 'tipo';
    v_id := (v ->> 'id')::uuid;
    v_importo := (v ->> 'importo')::numeric;
    if v_importo is null or v_importo <= 0 or v_importo >= 1000000000 or v_importo <> round(v_importo, 2) then
      raise exception 'importo non valido';
    end if;
    if v_id is null or (v_tipo || v_id::text) = any (v_viste) then raise exception 'voci non valide'; end if;
    v_viste := v_viste || (v_tipo || v_id::text);

    if v_tipo = 'cassetto' then
      perform 1 from public.budget_goals g
      where g.id = v_id and g.user_id = (select auth.uid()) and g.household_id is null
        and g.stato = 'aperto' and g.account_id = p_a;
      if not found then raise exception 'cassetto non valido'; end if;
      insert into public.spostamenti (da_account_id, a_account_id, importo, data, goal_id)
      values (p_da, p_a, v_importo, p_data, v_id);
    elsif v_tipo = 'fissa' then
      perform 1 from public.spese_fisse s
      where s.id = v_id and s.user_id = (select auth.uid()) and s.stato = 'attiva' and s.account_id = p_a;
      if not found then raise exception 'spesa fissa non valida'; end if;
      insert into public.spostamenti (da_account_id, a_account_id, importo, data, spesa_fissa_id)
      values (p_da, p_a, v_importo, p_data, v_id);
    else
      raise exception 'voci non valide';
    end if;
    v_totale := v_totale + v_importo;
  end loop;

  update public.accounts set saldo_attuale = saldo_attuale - v_totale where id = p_da;
  update public.accounts set saldo_attuale = saldo_attuale + v_totale where id = p_a;
  return jsonb_array_length(p_voci);
end $$;

-- =====================================================================
-- 4. GRANT: solo gli utenti autenticati
-- =====================================================================

revoke execute on function public.controlla_conto_cassetto() from public, anon, authenticated;
revoke execute on function public.sposta_sul_conto(uuid, uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.sposta_sul_conto(uuid, uuid, date, jsonb) to authenticated;

commit;

-- ROLLBACK (solo se serve; perde il conto scelto per i cassetti e il legame degli spostamenti con loro):
-- drop function if exists public.sposta_sul_conto(uuid, uuid, date, jsonb);
-- drop trigger if exists budget_goals_controlla_conto on public.budget_goals;
-- drop function if exists public.controlla_conto_cassetto();
-- alter table public.spostamenti drop column if exists goal_id;
-- alter table public.budget_goals drop column if exists account_id;
