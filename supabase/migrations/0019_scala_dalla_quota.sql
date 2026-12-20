-- 0019_scala_dalla_quota.sql
-- Dopo la 0018. Chi ha pagato spese di casa di tasca sua può scalarle dalla propria quota, senza bonifico.
--   Una riga sola in transfers: la rinuncia al proprio rimborso (0004) con un mese di competenza.
--   Toglie l'importo dal credito (_casa_credito_aperto, invariata) e vale come quota versata di quel mese.
--   Senza mese resta la rinuncia di prima.
-- Non cancella e non modifica nessuna riga. Lanciare una volta. Idempotente.
-- Rollback: in fondo al file.
begin;

-- =====================================================================
-- 1. mese_competenza anche sulla rinuncia al proprio rimborso
-- =====================================================================

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.transfers'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%mese_competenza%'
  loop
    execute format('alter table public.transfers drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.transfers
  add constraint transfers_mese_competenza_check
  check (mese_competenza is null or (
    extract(day from mese_competenza) = 1
    and (causale = 'versamento'
         or (causale = 'rimborso' and solo_registrazione and beneficiario_user_id is not distinct from user_id))));

-- =====================================================================
-- 2. _casa_arretrati: il credito scalato copre la quota del suo mese (come righeVersamento)
-- =====================================================================

create or replace function public._casa_arretrati(h uuid, u uuid)
returns numeric language sql security definer stable set search_path = public as $$
  with mesi as (
    select g::date as mese
    from generate_series(
      (select date_trunc('month', min(valido_dal)::timestamp) from public.household_plans where household_id = h),
      date_trunc('month', public._casa_oggi()::timestamp),
      interval '1 month') as g
  ),
  attesi as (
    select ms.mese, s.quota_mensile as atteso
    from mesi ms
    cross join lateral (
      select p.id from public.household_plans p
      where p.household_id = h and p.valido_dal <= ms.mese
      order by p.valido_dal desc limit 1
    ) pv
    join public.household_plan_shares s on s.plan_id = pv.id and s.user_id = u
    where (s.in_casa_dal is null or date_trunc('month', s.in_casa_dal::timestamp)::date <= ms.mese)
      and (s.esce_dal is null or s.esce_dal > ms.mese)
      and not exists (
        select 1 from public.household_members mu
        where mu.household_id = h and mu.user_id = u
          and date_trunc('month', mu.joined_at at time zone 'Europe/Rome')::date > ms.mese)
      and not exists (
        select 1 from public.household_plan_shares s2
        where s2.plan_id = pv.id and s2.quota_mensile > 0
          and (s2.esce_dal is null or s2.esce_dal > ms.mese)
          and (s2.user_id is null or exists (
                select 1 from public.household_members m2
                where m2.household_id = h and m2.user_id = s2.user_id
                  and date_trunc('month', m2.joined_at at time zone 'Europe/Rome')::date > ms.mese)))
  )
  select coalesce(sum(greatest(0, a.atteso - coalesce((
      select sum(t.importo) from public.transfers t
      where t.household_id = h and t.mese_competenza = a.mese
        and ((t.causale = 'versamento'
              and ((t.user_id = u and t.per_conto_di_user_id is null and t.beneficiario_user_id is null)
                   or t.per_conto_di_user_id = u))
             or (t.causale = 'rimborso' and t.user_id = u and t.beneficiario_user_id = u))), 0))), 0)
  from attesi a;
$$;

-- =====================================================================
-- 3. record_transfer: il mese sulla rinuncia, mai oltre il credito aperto
-- =====================================================================

create or replace function public.record_transfer(
  p_household uuid,
  p_causale text,
  p_importo numeric,
  p_data date,
  p_da_account uuid default null,
  p_a_account uuid default null,
  p_beneficiario uuid default null,
  p_per_conto_di uuid default null,
  p_mese_competenza date default null,
  p_solo_registrazione boolean default false,
  p_nota text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := (select auth.uid());
  v_da uuid := p_da_account;
  v_a uuid := p_a_account;
  v_mese date := null;
  v_id uuid;
begin
  if uid is null then raise exception 'non autenticato'; end if;
  if p_importo is null or p_importo <= 0 then raise exception 'importo non valido'; end if;
  if p_data is null then raise exception 'data mancante'; end if;
  if p_causale not in ('versamento', 'rimborso', 'restituzione', 'altro') then
    raise exception 'causale non valida';
  end if;

  if p_household is null then
    if p_causale <> 'altro' or p_beneficiario is not null or p_per_conto_di is not null then
      raise exception 'trasferimento personale non valido';
    end if;
    if v_da is null or v_a is null or v_da = v_a
       or not exists (select 1 from public.accounts where id = v_da and household_id is null and user_id = uid)
       or not exists (select 1 from public.accounts where id = v_a and household_id is null and user_id = uid) then
      raise exception 'conti non validi';
    end if;
  else
    if not public._casa_membro_attivo(p_household, uid) then raise exception 'casa non valida'; end if;
    if p_beneficiario is not null and not public._casa_membro_attivo(p_household, p_beneficiario) then
      raise exception 'beneficiario non valido';
    end if;
    if p_per_conto_di is not null and not public._casa_membro_attivo(p_household, p_per_conto_di) then
      raise exception 'membro non valido';
    end if;

    if p_causale = 'versamento' then
      if p_per_conto_di is not null and p_beneficiario is not null then raise exception 'combinazione non valida'; end if;
      if p_per_conto_di = uid or p_beneficiario = uid then raise exception 'combinazione non valida'; end if;
      if not p_solo_registrazione and (v_da is null or v_a is null) then raise exception 'conti mancanti'; end if;
      if v_da is not null and not exists (
           select 1 from public.accounts where id = v_da and household_id is null and user_id = uid) then
        raise exception 'conto di origine non valido';
      end if;
      if v_a is not null and not exists (
           select 1 from public.accounts where id = v_a and household_id = p_household) then
        raise exception 'conto della casa non valido';
      end if;
      if p_beneficiario is null then
        v_mese := date_trunc('month', coalesce(p_mese_competenza, p_data)::timestamp)::date;
      end if;

    elsif p_causale = 'rimborso' then
      if p_beneficiario is null or p_per_conto_di is not null then raise exception 'combinazione non valida'; end if;
      if p_beneficiario = uid then
        -- rinuncia al proprio credito: nessun movimento di soldi
        if not p_solo_registrazione or v_da is not null or v_a is not null then
          raise exception 'rinuncia non valida';
        end if;
        -- con un mese il credito non va perso: copre la quota di quel mese. Mai più del credito aperto.
        if p_mese_competenza is not null then
          perform 1 from public.household_members where household_id = p_household and user_id = uid for update;
          if p_importo > public._casa_credito_aperto(p_household, uid) then raise exception 'credito insufficiente'; end if;
          v_mese := date_trunc('month', p_mese_competenza::timestamp)::date;
        end if;
      else
        if p_solo_registrazione then
          -- nessun conto resta collegato: una FK restrict su un conto altrui bloccherebbe quel conto
          v_da := null;
          v_a := null;
        else
          if v_da is null or not exists (
               select 1 from public.accounts where id = v_da and household_id = p_household) then
            raise exception 'conto della casa non valido';
          end if;
          v_a := public._casa_conto_beneficiario(p_household, p_beneficiario);
          if v_a is null then raise exception 'il beneficiario non ha conti'; end if;
        end if;
      end if;

    elsif p_causale = 'restituzione' then
      if p_beneficiario is null then raise exception 'combinazione non valida'; end if;
      if p_per_conto_di is not null then
        -- rinuncia a un debito: la registra il creditore
        if p_beneficiario <> uid or not p_solo_registrazione or v_da is not null or v_a is not null then
          raise exception 'rinuncia non valida';
        end if;
      else
        if p_beneficiario = uid then raise exception 'combinazione non valida'; end if;
        if p_solo_registrazione then
          -- nessun conto resta collegato: una FK restrict su un conto altrui bloccherebbe quel conto
          v_da := null;
          v_a := null;
        else
          if v_da is null or not exists (
               select 1 from public.accounts where id = v_da and household_id is null and user_id = uid) then
            raise exception 'conto di origine non valido';
          end if;
          v_a := public._casa_conto_beneficiario(p_household, p_beneficiario);
          if v_a is null then raise exception 'il beneficiario non ha conti'; end if;
        end if;
      end if;

    else
      raise exception 'causale non valida per una casa';
    end if;
  end if;

  insert into public.transfers (
    household_id, user_id, da_account_id, a_account_id, importo, data, causale,
    beneficiario_user_id, per_conto_di_user_id, mese_competenza, solo_registrazione, nota)
  values (
    p_household, uid, v_da, v_a, p_importo, p_data, p_causale,
    p_beneficiario, p_per_conto_di, v_mese, p_solo_registrazione, p_nota)
  returning id into v_id;

  if not p_solo_registrazione then
    if v_da is not null then
      update public.accounts set saldo_attuale = saldo_attuale - p_importo where id = v_da;
    end if;
    if v_a is not null then
      update public.accounts set saldo_attuale = saldo_attuale + p_importo where id = v_a;
    end if;
  end if;

  return v_id;
end $$;

commit;

-- ROLLBACK (solo se serve; prima eliminare le righe transfers con causale 'rimborso' e mese_competenza):
-- alter table public.transfers drop constraint if exists transfers_mese_competenza_check;
-- alter table public.transfers add check (mese_competenza is null or (causale = 'versamento' and extract(day from mese_competenza) = 1));
-- poi rilanciare _casa_arretrati dalla 0004 e record_transfer dalla 0007.
