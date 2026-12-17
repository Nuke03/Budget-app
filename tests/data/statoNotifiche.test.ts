import { describe, it, expect } from 'vitest';
import { leggiStatiPersone } from '@/lib/data/statoNotifiche';
import { createFakeDb } from '../helpers/fakeDb';

const FCM = 'https://fcm.googleapis.com/fcm/send/';
const OGGI = '2026-11-11';

function casaConDue() {
  return createFakeDb(
    {
      push_iscrizioni: [
        { id: 's1', user_id: 'U1', endpoint: `${FCM}a`, p256dh: 'p1', auth: 'a1' },
        { id: 's2', user_id: 'U1', endpoint: `${FCM}b`, p256dh: 'p2', auth: 'a2' },
        { id: 's3', user_id: 'U2', endpoint: `${FCM}c`, p256dh: 'p3', auth: 'a3' },
      ],
      promemoria_utente: [{ user_id: 'U1', notifiche_attive: true, ultima_notifica_il: '2026-11-01' }],
      transactions: [
        // 23:30 UTC del 10 è già l'11 a Roma
        { id: 't1', user_id: 'U1', created_at: '2026-11-10T23:30:00Z' },
        { id: 't2', user_id: 'U1', created_at: '2026-11-02T10:00:00Z' },
      ],
      households: [{ id: 'H1', nome: 'Casa', created_at: '2026-01-01T00:00:00Z', archiviata_il: null, created_by: 'U1' }],
      household_members: [
        { household_id: 'H1', user_id: 'U1', display_name: 'A', joined_at: '2026-01-01T00:00:00Z', slot: 1, attivo: true },
        { household_id: 'H1', user_id: 'U2', display_name: 'B', joined_at: '2026-01-02T00:00:00Z', slot: 2, attivo: true },
      ],
      household_plans: [
        {
          id: 'P1', household_id: 'H1', valido_dal: '2026-01-01', giorno_versamento: 12, regola: 'proporzionale',
          cuscinetto_obiettivo: 0, cuscinetto_quota_mensile: 0, arrotondamento: 0, totale_mensile: 700,
          created_at: '2026-01-01T00:00:00Z',
        },
      ],
      household_plan_shares: [
        { plan_id: 'P1', slot: 1, user_id: 'U1', display_name: 'A', reddito_netto_mensile: 1, reddito_irregolare: false, percentuale: null, in_casa_dal: null, esce_dal: null, quota_mensile: 400 },
        { plan_id: 'P1', slot: 2, user_id: 'U2', display_name: 'B', reddito_netto_mensile: 1, reddito_irregolare: false, percentuale: null, in_casa_dal: null, esce_dal: null, quota_mensile: 300 },
      ],
    },
    { userId: 'service', senzaRls: true },
  );
}

describe('leggiStatiPersone', () => {
  it('nessuna iscrizione: lista vuota', async () => {
    const db = createFakeDb({}, { userId: 'service', senzaRls: true });
    await expect(leggiStatiPersone(db.client, OGGI)).resolves.toEqual([]);
  });

  it('stato per persona: iscrizioni, ultima creazione a Roma, promemoria, gestore, versamento, check-in', async () => {
    const out = await leggiStatiPersone(casaConDue().client, OGGI);
    const u1 = out.find((p) => p.stato.userId === 'U1')!;
    const u2 = out.find((p) => p.stato.userId === 'U2')!;

    expect(u1.iscrizioni.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(u1.iscrizioni[0]).toEqual({ id: 's1', endpoint: `${FCM}a`, p256dh: 'p1', auth: 'a1' });
    expect(u1.stato).toMatchObject({
      iscritta: true,
      notificheAttive: true,
      ultimaCreazione: OGGI,
      ultimaNotificaIl: '2026-11-01',
      gestisce: true,
      checkinDaFare: '2026-10-01',
      versamento: { giorno: 12, importo: 400, versato: 0, mese: '2026-11-01' },
    });

    expect(u2.stato).toMatchObject({
      notificheAttive: null,
      ultimaCreazione: null,
      ultimaNotificaIl: null,
      gestisce: false,
      checkinDaFare: null,
      versamento: { giorno: 12, importo: 300, versato: 0, mese: '2026-11-01' },
    });
  });

  it('casa archiviata: nessun dato di casa, restano i promemoria personali', async () => {
    const db = casaConDue();
    db.tables.households[0].archiviata_il = '2026-10-01T00:00:00Z';
    const [u1] = (await leggiStatiPersone(db.client, OGGI)).filter((p) => p.stato.userId === 'U1');
    expect(u1.stato).toMatchObject({ gestisce: false, checkinDaFare: null, versamento: null });
  });
});

describe('leggiStatiPersone: scadenze P.IVA', () => {
  it('leggiStatiPersone filtra le scadenze per utente', async () => {
    const db = casaConDue();
    const sc = (id: string, user: string, data: string, o: Record<string, unknown> = {}) => ({
      id, user_id: user, descrizione: `D-${id}`, data, pagata_il: null, nascosta: false, ...o,
    });
    db.tables.piva_settings = [
      { id: 'p1', user_id: 'U1', attivo: true },
      { id: 'p2', user_id: 'U2', attivo: false },
    ];
    db.tables.piva_scadenze = [
      sc('x', 'U1', '2026-11-30'),
      sc('b', 'U1', '2026-11-16'),
      sc('a', 'U1', '2026-11-14'),
      sc('pag', 'U1', '2026-11-12', { pagata_il: '2026-11-11' }),
      sc('nas', 'U1', '2026-11-12', { nascosta: true }),
      sc('u2', 'U2', '2026-11-13'),
    ];
    db.tables.promemoria_utente[0].ultima_scadenza_avvisata = 'a';
    const out = await leggiStatiPersone(db.client, OGGI);
    const u1 = out.find((p) => p.stato.userId === 'U1')!;
    const u2 = out.find((p) => p.stato.userId === 'U2')!;
    // tutte quelle della settimana, dalla prima: la notifica le conta insieme
    expect(u1.stato.scadenze).toEqual([
      { id: 'a', descrizione: 'D-a', data: '2026-11-14' },
      { id: 'b', descrizione: 'D-b', data: '2026-11-16' },
    ]);
    expect(u1.stato.ultimaScadenzaAvvisata).toBe('a');
    expect(u2.stato.scadenze).toEqual([]);
    expect(u2.stato.ultimaScadenzaAvvisata).toBeNull();
  });
});

describe('leggiStatiPersone: spese fisse da spostare', () => {
  const voce = (id: string, o: Record<string, unknown> = {}) => ({
    id, user_id: 'U1', nome: 'Assicurazione', importo: 230, frequenza_mesi: 12, primo_addebito: '2026-05-15',
    giorno_addebito: 15, importi_rate: null, account_id: 'RIS', categoria_id: null, stato: 'attiva',
    creata_il: '2026-06-01', fermata_il: null, modificata_il: '2026-06-01', ...o,
  });
  const conti = [
    { id: 'COR', user_id: 'U1', nome: 'Conto corrente', conta_in_disponibile: true, archiviato: false, household_id: null },
    { id: 'RIS', user_id: 'U1', nome: 'Conto riserva', conta_in_disponibile: false, archiviato: false, household_id: null },
    // Un secondo conto risparmio: due voci su conti diversi sono due notifiche (sullo stesso conto, una sola).
    { id: 'RIS2', user_id: 'U1', nome: 'Conto auto', conta_in_disponibile: false, archiviato: false, household_id: null },
  ];
  const seed = (extra: Record<string, unknown[]> = {}) => {
    const db = casaConDue();
    db.tables.spese_fisse = [voce('a')];
    db.tables.accounts = conti;
    db.tables.spostamenti = [];
    Object.assign(db.tables, extra);
    return db;
  };

  it('una rata da spostare: marcatore e testo della Home', async () => {
    const out = await leggiStatiPersone(seed().client, OGGI);
    const u1 = out.find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare).toEqual({
      voceId: 'a',
      marcatore: '2026-11:a',
      testo: 'Tra 6 mesi arriva Assicurazione (230 €): sposta 38,33 € sul Conto riserva.',
    });
    expect(out.find((p) => p.stato.userId === 'U2')!.stato.fissaDaSpostare).toBeNull();
  });

  it('salta le voci già avvisate e prende la prossima', async () => {
    const db = seed();
    db.tables.spese_fisse = [voce('a'), voce('b', { nome: 'Bollo', primo_addebito: '2026-09-10', giorno_addebito: 10, importo: 120, frequenza_mesi: 12, account_id: 'RIS2' })];
    db.tables.promemoria_utente[0].ultima_spesa_fissa_avvisata = '2026-11:a';
    const u1 = (await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare).toMatchObject({ voceId: 'b', marcatore: '2026-11:a,b' });
  });

  it('voce sul conto del disponibile o su un conto archiviato: niente', async () => {
    const dis = seed({ spese_fisse: [voce('a', { account_id: 'COR' })] });
    expect((await leggiStatiPersone(dis.client, OGGI)).find((p) => p.stato.userId === 'U1')!.stato.fissaDaSpostare).toBeNull();
    const arch = seed({ accounts: [conti[0], { ...conti[1], archiviato: true }, conti[2]] });
    expect((await leggiStatiPersone(arch.client, OGGI)).find((p) => p.stato.userId === 'U1')!.stato.fissaDaSpostare).toBeNull();
  });

  it('il conto tasse della P.IVA guidata non conta nel disponibile', async () => {
    const db = seed({
      spese_fisse: [voce('a', { account_id: 'COR' })],
      piva_settings: [{ id: 'p1', user_id: 'U1', attivo: true, guidata_dal: '2026-01-01', conto_tasse_id: 'COR', categoria_fatturato_id: 'c1' }],
    });
    const u1 = (await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare?.voceId).toBe('a');
  });

  it('gli spostamenti si leggono solo dal giorno che serve, in ordine', async () => {
    const db = seed();
    const letture: { m: string; a: unknown[] }[] = [];
    const from = db.client.from.bind(db.client);
    db.client.from = ((t: string) => {
      const b = from(t);
      if (t !== 'spostamenti') return b;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const avvolgi = (o: any): any =>
        new Proxy(o, {
          get: (x, k) =>
            typeof x[k] === 'function'
              ? (...a: unknown[]) => {
                  letture.push({ m: String(k), a });
                  const r = x[k](...a);
                  return r === x ? avvolgi(r) : r;
                }
              : x[k],
        });
      return avvolgi(b);
    }) as typeof db.client.from;
    await leggiStatiPersone(db.client, OGGI);
    // voce 'a': primo addebito 2026-09-15 semestrale, a OGGI l'ultimo è il 15 settembre
    const gte = letture.find((l) => l.m === 'gte');
    expect(gte?.a[0]).toBe('data');
    expect(typeof gte?.a[1]).toBe('string');
    expect(letture.some((l) => l.m === 'order' && l.a[0] === 'data')).toBe(true);
  });

  const tagliando = {
    id: 'g1', user_id: 'U1', household_id: null, nome: 'Tagliando', importo_target: 120, modalita: 'dilazionato',
    scadenza: '2027-05-11', categoria_id: null, ricorrente: false, frequenza_mesi: null, stato: 'aperto',
    created_at: '2026-05-11T10:00:00Z', accantona_da: null, ruolo: null, account_id: 'RIS',
  };

  it('cassetto e spesa fissa sullo stesso conto: una notifica sola col totale', async () => {
    const u1 = (await leggiStatiPersone(seed({ budget_goals: [tagliando] }).client, OGGI)).find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare).toEqual({
      voceId: 'conto-RIS',
      marcatore: '2026-11:conto-RIS',
      testo: 'Sposta 98,33 € sul Conto riserva per Tagliando e Assicurazione.',
    });
  });

  it('un cassetto solo su un conto, già spostato: niente', async () => {
    const db = seed({
      spese_fisse: [],
      budget_goals: [tagliando],
      spostamenti: [{ id: 's', user_id: 'U1', goal_id: 'g1', spesa_fissa_id: null, importo: 60, data: '2026-11-01', da_account_id: 'COR', a_account_id: 'RIS' }],
    });
    expect((await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!.stato.fissaDaSpostare).toBeNull();
  });

  it('un cassetto solo su un conto, da spostare: la notifica c è anche senza spese fisse', async () => {
    const db = seed({ spese_fisse: [], budget_goals: [tagliando] });
    const u1 = (await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare).toMatchObject({ voceId: 'conto-RIS', testo: 'Sposta 60 € sul Conto riserva per Tagliando.' });
  });

  it('già spostato quanto serve: niente', async () => {
    const db = seed({
      spostamenti: [{ id: 's', user_id: 'U1', spesa_fissa_id: 'a', importo: 230, data: '2026-10-01', da_account_id: 'COR', a_account_id: 'RIS' }],
    });
    expect((await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!.stato.fissaDaSpostare).toBeNull();
  });

  describe('più voci in sospeso', () => {
    const due = () => {
      const db = seed();
      db.tables.spese_fisse = [voce('a'), voce('b', { nome: 'Bollo', primo_addebito: '2026-09-10', giorno_addebito: 10, importo: 120, account_id: 'RIS2' })];
      return db;
    };
    const scelta = async (db: ReturnType<typeof seed>, giorno: string) =>
      (await leggiStatiPersone(db.client, giorno)).find((p) => p.stato.userId === 'U1')!.stato.fissaDaSpostare;

    it('tre giorni di fila: A, poi B, poi niente (nessuna altalena)', async () => {
      const db = due();
      const riga = db.tables.promemoria_utente[0];
      const g1 = await scelta(db, '2026-11-11');
      expect(g1?.voceId).toBe('a');
      riga.ultima_spesa_fissa_avvisata = g1!.marcatore;
      const g2 = await scelta(db, '2026-11-12');
      expect(g2?.voceId).toBe('b');
      riga.ultima_spesa_fissa_avvisata = g2!.marcatore;
      expect(riga.ultima_spesa_fissa_avvisata).toBe('2026-11:a,b');
      expect(await scelta(db, '2026-11-13')).toBeNull();
    });
    it('mese nuovo: si ricomincia da A', async () => {
      const db = due();
      db.tables.promemoria_utente[0].ultima_spesa_fissa_avvisata = '2026-11:a,b';
      expect((await scelta(db, '2026-12-02'))?.voceId).toBe('a');
    });
    it('un valore di un mese vecchio o illeggibile conta come vuoto', async () => {
      const db = due();
      db.tables.promemoria_utente[0].ultima_spesa_fissa_avvisata = '2026-10:a,b';
      expect((await scelta(db, OGGI))?.voceId).toBe('a');
      db.tables.promemoria_utente[0].ultima_spesa_fissa_avvisata = 'spazzatura';
      expect((await scelta(db, OGGI))?.voceId).toBe('a');
    });
  });

  it('tabelle mancanti (migrazione non lanciata): niente notifica, il resto funziona', async () => {
    const db = casaConDue();
    const orig = db.client.from.bind(db.client);
    db.client.from = ((t: string) => {
      if (t === 'spese_fisse') throw new Error('relation "spese_fisse" does not exist');
      return orig(t);
    }) as typeof db.client.from;
    const u1 = (await leggiStatiPersone(db.client, OGGI)).find((p) => p.stato.userId === 'U1')!;
    expect(u1.stato.fissaDaSpostare).toBeNull();
    expect(u1.stato.gestisce).toBe(true);
  });
});
