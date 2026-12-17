-- supabase/tests/cassetti_su_conto_0018.sql
-- Prova della 0018: conto del cassetto (solo proprio, personale, non archiviato), sposta_sul_conto (divisione, saldi,
-- rifiuti senza effetti), annulla_spostamento, conto eliminato, ricomincia_da_zero. Si esegue DOPO la migrazione 0018.
-- Non lascia nulla nel database: crea due utenti finti e dati di prova, e termina con rollback.
-- Se un controllo fallisce, l'errore dice quale.
-- Esito atteso: "NOTICE: cassetti_su_conto_0018: tutti i controlli OK" e nessun errore.
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-0000000001f1', 'cc-a@test.invalid'),
  ('bbbbbbbb-0000-0000-0000-0000000001f2', 'cc-b@test.invalid');

create function public.zz_reset() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

create function public.zz_as(u uuid) returns void language plpgsql as $$
begin
  perform public.zz_reset();
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  set local role authenticated;
end $$;

do $test$
declare
  a constant uuid := 'aaaaaaaa-0000-0000-0000-0000000001f1';
  b constant uuid := 'bbbbbbbb-0000-0000-0000-0000000001f2';
  oggi date := (now() at time zone 'Europe/Rome')::date;
  v_cor uuid; v_ris uuid; v_arch uuid; v_cb uuid; v_h uuid;
  v_g1 uuid; v_g2 uuid; v_gcor uuid; v_gb uuid; v_gcasa uuid; v_f uuid; v_sp uuid;
  v_n int; v_saldo numeric; v_caso jsonb; v_rifiutati int := 0;
begin
  insert into public.accounts (user_id, nome, saldo_attuale, conta_in_disponibile) values (a, 'Corrente', 500, true) returning id into v_cor;
  insert into public.accounts (user_id, nome, saldo_attuale, conta_in_disponibile) values (a, 'Risparmio', 100, false) returning id into v_ris;
  insert into public.accounts (user_id, nome, saldo_attuale, archiviato) values (a, 'Archiviato', 0, true) returning id into v_arch;
  insert into public.accounts (user_id, nome, saldo_attuale) values (b, 'Conto B', 300) returning id into v_cb;
  insert into public.households (nome, created_by) values ('Casa cc', a) returning id into v_h;
  insert into public.household_members (household_id, user_id, display_name, slot) values (v_h, a, 'A', 1);
  insert into public.budget_goals (user_id, nome, importo_target, modalita, scadenza, stato) values (b, 'Di B', 50, 'dilazionato', oggi + 200, 'aperto') returning id into v_gb;
  insert into public.budget_goals (user_id, nome, importo_target, modalita, scadenza, stato, household_id) values (a, 'Di casa', 50, 'dilazionato', oggi + 200, 'aperto', v_h) returning id into v_gcasa;

  -- (a) A crea cassetti e sceglie il conto
  perform public.zz_as(a);
  insert into public.budget_goals (nome, importo_target, modalita, scadenza, stato, account_id) values ('Tagliando', 250, 'dilazionato', oggi + 200, 'aperto', v_ris) returning id into v_g1;
  insert into public.budget_goals (nome, importo_target, modalita, scadenza, stato) values ('Bollo', 160, 'dilazionato', oggi + 200, 'aperto') returning id into v_g2;
  update public.budget_goals set account_id = v_ris where id = v_g2;
  insert into public.budget_goals (nome, importo_target, modalita, scadenza, stato) values ('Sul corrente', 90, 'dilazionato', oggi + 200, 'aperto') returning id into v_gcor;
  insert into public.spese_fisse (nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values ('Assicurazione', 241.06, 6, oggi + 170, 10, v_ris, oggi, oggi) returning id into v_f;

  -- (b) conti rifiutati: archiviato, di un altro, per un cassetto di casa
  begin update public.budget_goals set account_id = v_arch where id = v_g1; raise exception 'FALLITO: conto archiviato accettato';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; assert sqlerrm = 'conto non valido', sqlerrm; end;
  begin update public.budget_goals set account_id = v_cb where id = v_g1; raise exception 'FALLITO: conto di B accettato';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; assert sqlerrm = 'conto non valido', sqlerrm; end;
  begin update public.budget_goals set account_id = v_ris where id = v_gcasa; raise exception 'FALLITO: cassetto di casa su un conto';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; assert sqlerrm = 'conto non valido', sqlerrm; end;

  -- (c) un bonifico diviso in tre
  v_n := public.sposta_sul_conto(v_cor, v_ris, oggi, jsonb_build_array(
    jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 27.78),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g2, 'importo', 13.33),
    jsonb_build_object('tipo', 'fissa', 'id', v_f, 'importo', 40.18)));
  assert v_n = 3, 'righe scritte';
  select saldo_attuale into v_saldo from public.accounts where id = v_cor; assert v_saldo = 418.71, 'saldo di partenza ' || v_saldo;
  select saldo_attuale into v_saldo from public.accounts where id = v_ris; assert v_saldo = 181.29, 'saldo di arrivo ' || v_saldo;
  select count(*) into v_n from public.spostamenti where goal_id = v_g1 and importo = 27.78 and spesa_fissa_id is null and da_account_id = v_cor and a_account_id = v_ris; assert v_n = 1, 'riga del cassetto';
  select count(*) into v_n from public.spostamenti where spesa_fissa_id = v_f and importo = 40.18 and goal_id is null; assert v_n = 1, 'riga della spesa fissa';

  -- (d) rifiuti: nessun saldo e nessuna riga cambia. Ogni caso ha una prima voce buona, per provare il tutto o niente.
  for v_caso in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('tipo', 'cassetto', 'id', v_gb, 'importo', 5),
    jsonb_build_object('tipo', 'cassetto', 'id', v_gcasa, 'importo', 5),
    jsonb_build_object('tipo', 'cassetto', 'id', v_gcor, 'importo', 5),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 5),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g2, 'importo', 0),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g2, 'importo', -5),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g2, 'importo', 1.234),
    jsonb_build_object('tipo', 'cassetto', 'id', v_g2),
    jsonb_build_object('tipo', 'altro', 'id', v_g2, 'importo', 5),
    jsonb_build_object('id', v_g2, 'importo', 5),
    jsonb_build_object('tipo', 'fissa', 'id', v_g2, 'importo', 5))) loop
    begin
      perform public.sposta_sul_conto(v_cor, v_ris, oggi, jsonb_build_array(jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 1), v_caso));
      raise exception 'FALLITO: accettato %', v_caso;
    exception when others then if sqlerrm like 'FALLITO%' then raise; end if; v_rifiutati := v_rifiutati + 1; end;
  end loop;
  assert v_rifiutati = 11, 'casi rifiutati ' || v_rifiutati;
  begin perform public.sposta_sul_conto(v_cor, v_ris, oggi + 1, jsonb_build_array(jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 1))); raise exception 'FALLITO: data futura';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; end;
  begin perform public.sposta_sul_conto(v_cb, v_ris, oggi, jsonb_build_array(jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 1))); raise exception 'FALLITO: conto di B';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; end;
  begin perform public.sposta_sul_conto(v_cor, v_ris, oggi, '[]'::jsonb); raise exception 'FALLITO: nessuna voce';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; end;
  select saldo_attuale into v_saldo from public.accounts where id = v_cor; assert v_saldo = 418.71, 'un rifiuto ha toccato il saldo';
  select count(*) into v_n from public.spostamenti; assert v_n = 3, 'un rifiuto ha lasciato righe';

  -- (e) B non vede e non usa niente di A
  perform public.zz_as(b);
  select count(*) into v_n from public.spostamenti; assert v_n = 0, 'B vede gli spostamenti di A';
  begin perform public.sposta_sul_conto(v_cor, v_ris, oggi, jsonb_build_array(jsonb_build_object('tipo', 'cassetto', 'id', v_g1, 'importo', 1))); raise exception 'FALLITO: B sposta i soldi di A';
  exception when others then if sqlerrm like 'FALLITO%' then raise; end if; end;

  -- (f) si annulla una riga sola
  perform public.zz_as(a);
  select id into v_sp from public.spostamenti where goal_id = v_g1;
  assert public.annulla_spostamento(v_sp) = 1, 'annulla';
  select saldo_attuale into v_saldo from public.accounts where id = v_cor; assert v_saldo = 446.49, 'saldo dopo annulla ' || v_saldo;

  -- (g) un conto archiviato dopo non blocca le altre modifiche
  update public.accounts set archiviato = true where id = v_ris;
  update public.budget_goals set importo_target = 260, account_id = v_ris where id = v_g1;
  select count(*) into v_n from public.budget_goals where id = v_g1 and importo_target = 260; assert v_n = 1, 'modifica con conto archiviato';

  -- (h) conto eliminato: il cassetto resta, senza conto
  delete from public.accounts where id = v_ris;
  select count(*) into v_n from public.budget_goals where id in (v_g1, v_g2) and account_id is null; assert v_n = 2, 'conto eliminato';

  -- (i) ricomincia_da_zero funziona ancora, B intatto
  perform public.ricomincia_da_zero();
  perform public.zz_reset();
  select count(*) into v_n from public.spostamenti where user_id = a; assert v_n = 0, 'spostamenti di A non cancellati';
  select count(*) into v_n from public.budget_goals where user_id = a and household_id is null; assert v_n = 0, 'cassetti di A non cancellati';
  select count(*) into v_n from public.budget_goals where user_id = b; assert v_n = 1, 'toccati i cassetti di B';

  raise notice 'cassetti_su_conto_0018: tutti i controlli OK';
end $test$;

select 'cassetti_su_conto_0018: tutti i controlli OK' as esito;

rollback;
