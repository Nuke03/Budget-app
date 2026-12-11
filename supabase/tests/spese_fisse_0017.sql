-- supabase/tests/spese_fisse_0017.sql
-- Prova della 0017: RLS di voci e registro, registra_addebito_fisso (una volta sola, Annulla, rifiuti),
-- sposta_per_spesa_fissa, ricomincia_da_zero. Si esegue a mano nel SQL editor di Supabase DOPO la migrazione 0017.
-- Non lascia nulla nel database: crea due utenti finti e dati di prova, e termina con rollback.
-- Se un controllo fallisce, l'errore dice quale.
-- Esito atteso: "NOTICE: spese_fisse_0017: tutti i controlli OK" e nessun errore.
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-0000000000f1', 'sf-a@test.invalid'),
  ('bbbbbbbb-0000-0000-0000-0000000000f2', 'sf-b@test.invalid');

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
  a constant uuid := 'aaaaaaaa-0000-0000-0000-0000000000f1';
  b constant uuid := 'bbbbbbbb-0000-0000-0000-0000000000f2';
  oggi date := (now() at time zone 'Europe/Rome')::date;
  v_c1 uuid; v_c2 uuid; v_arch uuid; v_casa uuid; v_h uuid; v_cb uuid;
  v_va uuid; v_vb uuid; v_vfutura uuid; v_varch uuid; v_vcasa uuid; v_vsenza uuid; v_vfermata uuid;
  v_tx uuid; v_tx2 uuid; v_sp uuid; v_n int; v_ok boolean; v_d date := oggi - 10;
begin
  -- Preparazione come proprietario: conti di A (uno archiviato, uno di Casa), conto di B, voci
  insert into public.accounts (user_id, nome, saldo_attuale, conta_in_disponibile) values (a, 'Conto 1', 500, true) returning id into v_c1;
  insert into public.accounts (user_id, nome, saldo_attuale, conta_in_disponibile) values (a, 'Conto 2', 200, true) returning id into v_c2;
  insert into public.accounts (user_id, nome, saldo_attuale, archiviato) values (a, 'Archiviato', 0, true) returning id into v_arch;
  insert into public.accounts (user_id, nome, saldo_attuale) values (b, 'Conto B', 300) returning id into v_cb;
  insert into public.households (nome, created_by) values ('Casa sf', a) returning id into v_h;
  insert into public.household_members (household_id, user_id, display_name, slot) values (v_h, a, 'A', 1), (v_h, b, 'B', 2);
  insert into public.accounts (user_id, nome, saldo_attuale, household_id) values (a, 'Conto comune', 1000, v_h) returning id into v_casa;

  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (a, 'Tidal', 10.99, 1, v_d, extract(day from v_d)::int, v_c1, oggi - 40, oggi - 40) returning id into v_va;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (b, 'Palestra', 30, 1, v_d, extract(day from v_d)::int, v_cb, oggi - 40, oggi - 40) returning id into v_vb;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (a, 'Futura', 5, 1, oggi + 5, 10, v_c1, oggi - 40, oggi - 40) returning id into v_vfutura;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (a, 'Su archiviato', 5, 1, v_d, 10, v_arch, oggi - 40, oggi - 40) returning id into v_varch;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (a, 'Su casa', 5, 1, v_d, 10, v_casa, oggi - 40, oggi - 40) returning id into v_vcasa;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, modificata_il)
  values (a, 'Senza conto', 4, 1, v_d, 10, null, oggi - 40, oggi - 40) returning id into v_vsenza;
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, account_id, creata_il, stato, fermata_il, modificata_il)
  values (a, 'Fermata', 7, 1, v_d, 10, v_c1, oggi - 40, 'fermata', oggi - 20, oggi - 20) returning id into v_vfermata;
  insert into public.spese_fisse_addebiti (spesa_fissa_id, user_id, data, importo, registrato_il) values (v_vb, b, v_d, 30, oggi);

  -- 0. vincoli della tabella
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, importi_rate, creata_il, modificata_il)
    values (a, 'Rate sbagliate', 10, 3, oggi, 5, array[10, 10, 10], oggi, oggi);
    v_ok := true;
  exception when check_violation then null;
  end;
  assert not v_ok, 'importi_rate di 3 elementi accettato con frequenza 3 (ne servono 4)';
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, importi_rate, creata_il, modificata_il)
    values (a, 'Rata zero', 10, 3, oggi, 5, array[10, 10, 0, 10], oggi, oggi);
    v_ok := true;
  exception when check_violation then null;
  end;
  assert not v_ok, 'rata a zero accettata';
  insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, importi_rate, creata_il, modificata_il)
  values (a, 'Rate giuste', 10, 3, oggi, 5, array[10, 12, 10, 12], oggi, oggi);
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, creata_il, modificata_il)
    values (a, 'Frequenza 5', 10, 5, oggi, 5, oggi, oggi);
    v_ok := true;
  exception when check_violation then null;
  end;
  assert not v_ok, 'frequenza 5 accettata';
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, creata_il, modificata_il)
    values (a, 'Giorno 32', 10, 1, oggi, 32, oggi, oggi);
    v_ok := true;
  exception when check_violation then null;
  end;
  assert not v_ok, 'giorno 32 accettato';
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, stato, creata_il, modificata_il)
    values (a, 'Fermata senza data', 10, 1, oggi, 5, 'fermata', oggi, oggi);
    v_ok := true;
  exception when check_violation then null;
  end;
  assert not v_ok, 'voce fermata senza fermata_il accettata';

  -- (a) RLS: B non vede né scrive voci e registro di A
  perform public.zz_as(b);
  select count(*) into v_n from public.spese_fisse;
  assert v_n = 1, 'B vede le voci di A';
  select count(*) into v_n from public.spese_fisse_addebiti where spesa_fissa_id <> v_vb;
  assert v_n = 0, 'B vede il registro di A';
  update public.spese_fisse set nome = 'hack' where id = v_va;
  get diagnostics v_n = row_count;
  assert v_n = 0, 'B modifica una voce di A';
  delete from public.spese_fisse where id = v_va;
  get diagnostics v_n = row_count;
  assert v_n = 0, 'B cancella una voce di A';
  v_ok := false;
  begin
    insert into public.spese_fisse (user_id, nome, importo, frequenza_mesi, primo_addebito, giorno_addebito, creata_il, modificata_il)
    values (a, 'A nome di A', 1, 1, oggi, 5, oggi, oggi);
    v_ok := true;
  exception when others then null;
  end;
  assert not v_ok, 'B scrive una voce a nome di A';
  v_ok := false;
  begin
    insert into public.spese_fisse_addebiti (spesa_fissa_id, user_id, data, importo, registrato_il)
    values (v_va, a, oggi - 1, 1, oggi);
    v_ok := true;
  exception when others then null;
  end;
  assert not v_ok, 'B scrive nel registro di A';
  v_ok := false;
  begin
    insert into public.spese_fisse_addebiti (spesa_fissa_id, user_id, data, importo, registrato_il)
    values (v_va, b, oggi - 1, 1, oggi);
    v_ok := true;
  exception when others then null;
  end;
  assert not v_ok, 'B scrive nel registro sulla voce di A con il proprio user_id';
  perform public.zz_reset();

  -- (b) due volte la stessa data: la seconda torna null, un solo movimento, saldo sceso una volta
  perform public.zz_as(a);
  v_tx := public.registra_addebito_fisso(v_va, v_d, 10.99);
  v_tx2 := public.registra_addebito_fisso(v_va, v_d, 10.99);
  perform public.zz_reset();
  assert v_tx is not null, 'prima registrazione: null';
  assert v_tx2 is null, 'seconda registrazione: non è null';
  select count(*) into v_n from public.transactions where user_id = a and descrizione = 'Tidal';
  assert v_n = 1, 'movimenti di Tidal: ' || v_n;
  assert (select saldo_attuale from public.accounts where id = v_c1) = 489.01, 'saldo dopo una registrazione non è 489,01';
  assert (select importo from public.transactions where id = v_tx) = 10.99
     and (select tipo from public.transactions where id = v_tx) = 'expense'
     and (select data from public.transactions where id = v_tx) = v_d
     and (select account_id from public.transactions where id = v_tx) = v_c1
     and (select stima from public.transactions where id = v_tx) = false, 'movimento creato sbagliato';
  assert (select transaction_id from public.spese_fisse_addebiti where spesa_fissa_id = v_va and data = v_d) = v_tx,
     'il registro non punta al movimento';

  -- (c) Annulla: elimina_movimento, il registro resta senza movimento, una nuova chiamata torna null
  perform public.zz_as(a);
  perform public.elimina_movimento(v_tx);
  v_tx2 := public.registra_addebito_fisso(v_va, v_d, 10.99);
  perform public.zz_reset();
  assert (select saldo_attuale from public.accounts where id = v_c1) = 500, 'saldo dopo Annulla non è tornato 500';
  select count(*) into v_n from public.spese_fisse_addebiti where spesa_fissa_id = v_va and data = v_d and transaction_id is null;
  assert v_n = 1, 'dopo Annulla la riga del registro non è rimasta senza movimento';
  assert v_tx2 is null, 'dopo Annulla l''addebito è stato registrato di nuovo';
  select count(*) into v_n from public.transactions where user_id = a and descrizione = 'Tidal';
  assert v_n = 0, 'dopo Annulla c''è ancora un movimento';

  -- (d) rifiuti
  -- data futura
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_vfutura, oggi + 1, 5);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'data non valida', 'data futura: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'data futura accettata';
  -- data prima di creata_il
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_va, oggi - 41, 10.99);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'data non valida', 'prima di creata_il: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'data prima di creata_il accettata';
  -- voce di B chiamata da A
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_vb, oggi - 1, 30);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'spesa fissa non valida', 'voce di B: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'A ha registrato la voce di B';
  assert (select saldo_attuale from public.accounts where id = v_cb) = 300, 'il saldo di B è cambiato';
  -- conto archiviato
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_varch, oggi - 1, 5);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'conto non valido', 'conto archiviato: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'registrata una spesa su un conto archiviato';
  -- conto della Casa
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_vcasa, oggi - 1, 5);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'conto non valido', 'conto della Casa: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'registrata una spesa sul conto della Casa';
  assert (select saldo_attuale from public.accounts where id = v_casa) = 1000, 'il saldo del conto della Casa è cambiato';
  select count(*) into v_n from public.spese_fisse_addebiti where spesa_fissa_id in (v_varch, v_vcasa, v_vfutura);
  assert v_n = 0, 'un rifiuto ha lasciato una riga nel registro';
  -- voce fermata: dopo fermata_il no, fino a fermata_il sì
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_vfermata, oggi - 19, 7);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'spesa fissa fermata', 'voce fermata: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'registrato un addebito dopo la fermata';
  perform public.zz_as(a);
  v_tx := public.registra_addebito_fisso(v_vfermata, oggi - 20, 7);
  perform public.zz_reset();
  assert v_tx is not null, 'addebito del giorno della fermata rifiutato';
  -- importo non valido
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.registra_addebito_fisso(v_va, oggi - 2, 0);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'importo non valido', 'importo zero: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'importo zero accettato';
  -- senza conto (conto eliminato): si registra lo stesso, senza saldo da toccare
  perform public.zz_as(a);
  v_tx := public.registra_addebito_fisso(v_vsenza, oggi - 1, 4);
  perform public.zz_reset();
  assert v_tx is not null, 'voce senza conto non registrata';
  assert (select account_id from public.transactions where id = v_tx) is null, 'la spesa senza conto ha un conto';

  -- (e) sposta_per_spesa_fissa: saldi e spesa_fissa_id (v_c1 = 500 - 7 della fermata = 493)
  perform public.zz_as(a);
  v_sp := public.sposta_per_spesa_fissa(v_va, v_c2, 20, oggi);
  perform public.zz_reset();
  assert (select saldo_attuale from public.accounts where id = v_c2) = 180, 'sposta: conto 2 non è 180';
  assert (select saldo_attuale from public.accounts where id = v_c1) = 513, 'sposta: conto 1 non è 513';
  assert (select spesa_fissa_id from public.spostamenti where id = v_sp) = v_va
     and (select a_account_id from public.spostamenti where id = v_sp) = v_c1
     and (select da_account_id from public.spostamenti where id = v_sp) = v_c2
     and (select importo from public.spostamenti where id = v_sp) = 20, 'sposta: riga sbagliata';
  -- B non sposta per la voce di A; la voce senza conto non si può servire
  v_ok := false;
  begin
    perform public.zz_as(b);
    perform public.sposta_per_spesa_fissa(v_va, v_cb, 5, oggi);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'spesa fissa non valida', 'sposta B: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'B ha spostato per la voce di A';
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.sposta_per_spesa_fissa(v_vsenza, v_c2, 5, oggi);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'conto non valido', 'sposta senza conto: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'spostamento per una voce senza conto accettato';
  v_ok := false;
  begin
    perform public.zz_as(a);
    perform public.sposta_per_spesa_fissa(v_va, v_casa, 5, oggi);
    perform public.zz_reset();
    v_ok := true;
  exception when others then
    perform public.zz_reset();
    assert sqlerrm = 'conto non valido', 'sposta dal conto della Casa: errore diverso: ' || sqlerrm;
  end;
  assert not v_ok, 'spostamento dal conto della Casa accettato';
  assert (select saldo_attuale from public.accounts where id = v_c1) = 513, 'uno spostamento rifiutato ha cambiato il saldo';

  -- (f) ricomincia_da_zero: A senza voci né registro, B intatto
  perform public.zz_as(a);
  perform public.ricomincia_da_zero();
  perform public.zz_reset();
  select count(*) into v_n from public.spese_fisse where user_id = a;
  assert v_n = 0, 'voci di A non cancellate';
  select count(*) into v_n from public.spese_fisse_addebiti where user_id = a;
  assert v_n = 0, 'registro di A non cancellato';
  select count(*) into v_n from public.spese_fisse where user_id = b;
  assert v_n = 1, 'ricomincia_da_zero ha toccato le voci di B';
  select count(*) into v_n from public.spese_fisse_addebiti where user_id = b;
  assert v_n = 1, 'ricomincia_da_zero ha toccato il registro di B';

  raise notice 'spese_fisse_0017: tutti i controlli OK';
end $test$;

rollback;
