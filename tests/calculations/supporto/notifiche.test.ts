import { describe, it, expect } from 'vitest';
import { decidiNotifica, marcatoreFisse, marcatoreScadenze, vociAvvisateNelMese, periodoDaRecuperare, type StatoPersona } from '@/lib/calculations/supporto/notifiche';
import { PAROLE_VIETATE } from '../../helpers/paroleVietate';

const OGGI = '2026-11-11';

const base: StatoPersona = {
  userId: 'u1',
  iscritta: true,
  notificheAttive: true,
  ultimaCreazione: null,
  ultimaSpeseIl: null,
  ultimaCheckinIl: null,
  ultimoVersamentoMese: null,
  ultimaNotificaIl: null,
  nessunaSpesaFinoAl: null,
  gestisce: false,
  checkinDaFare: null,
  versamento: null,
  scadenze: [],
  ultimaScadenzaAvvisata: null,
  fissaDaSpostare: null,
};
const st = (o: Partial<StatoPersona>): StatoPersona => ({ ...base, ...o });
const vers = (giorno: number, o: Partial<{ importo: number; versato: number }> = {}) => ({
  giorno, importo: 450, versato: 0, mese: '2026-11-01', ...o,
});

describe('periodoDaRecuperare', () => {
  it('ultima il 9: dal 10 al 11', () => {
    expect(periodoDaRecuperare('2026-11-09', null, OGGI)).toEqual({ dal: '2026-11-10', al: OGGI });
  });
  it('ultima il 10 o oggi: niente', () => {
    expect(periodoDaRecuperare('2026-11-10', null, OGGI)).toBeNull();
    expect(periodoDaRecuperare('2026-11-11', null, OGGI)).toBeNull();
  });
  it('nessuna transazione mai: niente', () => {
    expect(periodoDaRecuperare(null, null, OGGI)).toBeNull();
    expect(periodoDaRecuperare(null, '2026-11-01', OGGI)).toBeNull();
  });
  it('"non ho speso" fino al 10: niente', () => {
    expect(periodoDaRecuperare('2026-11-05', '2026-11-10', OGGI)).toBeNull();
  });
  it('"non ho speso" più vecchio dell\'ultima transazione non conta', () => {
    expect(periodoDaRecuperare('2026-11-09', '2026-11-01', OGGI)).toEqual({ dal: '2026-11-10', al: OGGI });
  });
});

describe('decidiNotifica: spese', () => {
  it('ultima il 9: spese', () => {
    const n = decidiNotifica(st({ ultimaCreazione: '2026-11-09' }), OGGI);
    expect(n?.tipo).toBe('spese');
    expect(n?.url).toBe('/in-pari');
    expect(n?.testo).toBe('Sono due giorni senza spese segnate. Ti va di rimetterti in pari? Ci vuole un minuto.');
  });
  it('ultima il 10: niente', () => {
    expect(decidiNotifica(st({ ultimaCreazione: '2026-11-10' }), OGGI)).toBeNull();
  });
  it('nessuna transazione mai: niente', () => {
    expect(decidiNotifica(st({}), OGGI)).toBeNull();
  });
  it('"non ho speso" fino al 10: niente', () => {
    expect(decidiNotifica(st({ ultimaCreazione: '2026-11-01', nessunaSpesaFinoAl: '2026-11-10' }), OGGI)).toBeNull();
  });
  it('mandata l\'8: il 10 niente, l\'11 sì', () => {
    const s = st({ ultimaCreazione: '2026-11-01', ultimaSpeseIl: '2026-11-08' });
    expect(decidiNotifica(s, '2026-11-10')).toBeNull();
    expect(decidiNotifica(s, '2026-11-11')?.tipo).toBe('spese');
  });
});

describe('decidiNotifica: tetto giornaliero e requisiti', () => {
  it('già mandata oggi, di qualsiasi tipo: niente', () => {
    const s = { ultimaCreazione: '2026-11-01' };
    expect(decidiNotifica(st({ ...s, ultimaSpeseIl: OGGI }), OGGI)).toBeNull();
    expect(decidiNotifica(st({ ...s, ultimaCheckinIl: OGGI }), OGGI)).toBeNull();
    expect(decidiNotifica(st({ ...s, ultimaNotificaIl: OGGI }), OGGI)).toBeNull();
  });
  it('versamento mandato oggi (ultimaNotificaIl): niente spese', () => {
    expect(
      decidiNotifica(
        st({ ultimaCreazione: '2026-11-01', ultimaNotificaIl: OGGI, ultimoVersamentoMese: '2026-11-01' }),
        OGGI,
      ),
    ).toBeNull();
  });
  it('notificheAttive false o null: niente', () => {
    expect(decidiNotifica(st({ ultimaCreazione: '2026-11-01', notificheAttive: false }), OGGI)).toBeNull();
    expect(decidiNotifica(st({ ultimaCreazione: '2026-11-01', notificheAttive: null }), OGGI)).toBeNull();
  });
  it('non iscritta: niente', () => {
    expect(decidiNotifica(st({ ultimaCreazione: '2026-11-01', iscritta: false }), OGGI)).toBeNull();
  });
});

describe('decidiNotifica: versamento', () => {
  const s = (o: Partial<StatoPersona> = {}) => st({ versamento: vers(5), ...o });
  it('giorno 5: dal 2 al 5 sì, il 1 no, il 6 no', () => {
    for (const g of ['02', '03', '04', '05']) expect(decidiNotifica(s(), `2026-11-${g}`)?.tipo).toBe('versamento');
    expect(decidiNotifica(s(), '2026-11-01')).toBeNull();
    expect(decidiNotifica(s(), '2026-11-06')).toBeNull();
  });
  it('giorno 2: finestra dal 1', () => {
    expect(decidiNotifica(st({ versamento: vers(2) }), '2026-11-01')?.tipo).toBe('versamento');
  });
  it('testo e url', () => {
    const n = decidiNotifica(s(), '2026-11-04');
    expect(n?.testo).toBe('La tua quota di novembre: 450 € entro il 5.');
    expect(n?.url).toBe('/casa');
  });
  it('versato in parte: dice quanto manca', () => {
    const n = decidiNotifica(s({ versamento: vers(5, { versato: 200 }) }), '2026-11-04');
    expect(n?.testo).toBe('La tua quota di novembre: ti mancano 250 € entro il 5.');
  });
  it('già versato: niente', () => {
    expect(decidiNotifica(s({ versamento: vers(5, { versato: 450 }) }), '2026-11-04')).toBeNull();
  });
  it('già avvisata per il mese: niente', () => {
    expect(decidiNotifica(s({ ultimoVersamentoMese: '2026-11-01' }), '2026-11-04')).toBeNull();
  });
  it('versamento e spese insieme: solo versamento', () => {
    expect(decidiNotifica(s({ ultimaCreazione: '2026-10-20' }), '2026-11-04')?.tipo).toBe('versamento');
  });
});

describe('decidiNotifica: check-in', () => {
  const s = (o: Partial<StatoPersona> = {}) => st({ gestisce: true, checkinDaFare: '2026-10-01', ...o });
  it('a chi gestisce', () => {
    const n = decidiNotifica(s(), OGGI);
    expect(n?.tipo).toBe('checkin');
    expect(n?.testo).toBe('Ottobre è chiuso: controlliamolo in 2 minuti.');
    expect(n?.url).toBe('/casa/controllo');
  });
  it('non a chi non gestisce', () => {
    expect(decidiNotifica(s({ gestisce: false }), OGGI)).toBeNull();
  });
  it('senza mese da controllare: niente', () => {
    expect(decidiNotifica(s({ checkinDaFare: null }), OGGI)).toBeNull();
  });
  it('mandato 2 giorni fa: no, 3 giorni fa: sì', () => {
    expect(decidiNotifica(s({ ultimaCheckinIl: '2026-11-09' }), OGGI)).toBeNull();
    expect(decidiNotifica(s({ ultimaCheckinIl: '2026-11-08' }), OGGI)?.tipo).toBe('checkin');
  });
  it('check-in prima delle spese', () => {
    expect(decidiNotifica(s({ ultimaCreazione: '2026-11-01' }), OGGI)?.tipo).toBe('checkin');
  });
});

describe('testi', () => {
  it('nessuna parola vietata', () => {
    const tutte = [
      decidiNotifica(st({ ultimaCreazione: '2026-11-01' }), OGGI),
      decidiNotifica(st({ gestisce: true, checkinDaFare: '2026-10-01' }), OGGI),
      decidiNotifica(st({ versamento: vers(12) }), OGGI),
    ];
    for (const n of tutte) {
      expect(n).not.toBeNull();
      const t = `${n!.titolo} ${n!.testo}`.toLowerCase();
      for (const p of PAROLE_VIETATE) expect(t).not.toContain(p);
    }
  });
});

describe('decidiNotifica: scadenza P.IVA', () => {
  const scad = (data: string, id = 'sc1') => ({ id, descrizione: 'F24 di novembre', data });
  it('notifica scadenza a 7 giorni', () => {
    const n = decidiNotifica(st({ scadenze: [scad('2026-11-18')] }), OGGI);
    expect(n).toEqual({
      tipo: 'scadenza',
      titolo: 'Budget',
      testo: 'F24 di novembre: scade il 18 novembre. Controlla il vaso tasse.',
      url: '/piva',
      marcatoreScadenza: 'sc1',
    });
  });
  it('oltre 7 giorni o già passata: niente', () => {
    expect(decidiNotifica(st({ scadenze: [scad('2026-11-19')] }), OGGI)).toBeNull();
    expect(decidiNotifica(st({ scadenze: [scad('2026-11-10')] }), OGGI)).toBeNull();
  });
  it('notifica scadenza non ripetuta per la stessa scadenza', () => {
    expect(decidiNotifica(st({ scadenze: [scad('2026-11-15')], ultimaScadenzaAvvisata: 'sc1' }), OGGI)).toBeNull();
    expect(decidiNotifica(st({ scadenze: [scad('2026-11-15')], ultimaScadenzaAvvisata: 'altra' }), OGGI)?.tipo).toBe('scadenza');
  });
  it('scadenza batte versamento lo stesso giorno', () => {
    const n = decidiNotifica(st({ scadenze: [scad('2026-11-15')], versamento: vers(12) }), OGGI);
    expect(n?.tipo).toBe('scadenza');
  });
  it('una notifica al giorno: già mandata oggi, niente scadenza', () => {
    expect(decidiNotifica(st({ scadenze: [scad('2026-11-15')], ultimaNotificaIl: OGGI }), OGGI)).toBeNull();
  });
  it('P6: due scadenze nella settimana, una notifica sola che le conta entrambe', () => {
    const due = [scad('2026-11-13', 'sc1'), scad('2026-11-16', 'sc2')];
    const n = decidiNotifica(st({ scadenze: due }), OGGI);
    expect(n?.tipo).toBe('scadenza');
    expect(n?.testo).toContain('2 scadenze questa settimana');
    expect(n?.testo).toContain('13 novembre');
  });
  it('P6: il segno di già avvisato è quello dell ultima del gruppo: coprono tutte', () => {
    const due = [scad('2026-11-13', 'sc1'), scad('2026-11-16', 'sc2')];
    expect(marcatoreScadenze(due)).toBe('sc2');
    expect(marcatoreScadenze([])).toBeNull();
    expect(decidiNotifica(st({ scadenze: due, ultimaScadenzaAvvisata: 'sc2' }), OGGI)).toBeNull();
  });
  it('P6: la notifica porta il marcatore delle sole scadenze raggruppate, non di quelle oltre i 7 giorni', () => {
    const l = [scad('2026-11-13', 'sc1'), scad('2026-11-16', 'sc2'), scad('2026-11-30', 'lontana')];
    const n = decidiNotifica(st({ scadenze: l }), OGGI);
    expect(n?.marcatoreScadenza).toBe('sc2');
  });
  it('P6: una scadenza avvisata da sola e una nuova entrata nella settimana: si riavvisa il gruppo', () => {
    const due = [scad('2026-11-13', 'sc1'), scad('2026-11-16', 'sc2')];
    expect(decidiNotifica(st({ scadenze: due, ultimaScadenzaAvvisata: 'sc1' }), OGGI)?.testo).toContain('2 scadenze');
  });
});

describe('decidiNotifica: spesa fissa da spostare', () => {
  const fissa = {
    voceId: 'a',
    marcatore: '2026-11:a',
    testo: 'Tra 6 mesi arriva Assicurazione (230 €): sposta 38,33 € sul Conto riserva.',
  };
  it('notifica "fissa" con testo, link e marcatore da scrivere', () => {
    const n = decidiNotifica(st({ fissaDaSpostare: fissa }), OGGI);
    expect(n).toMatchObject({ tipo: 'fissa', testo: fissa.testo, url: '/?sposta=fissa-a', marcatoreFissa: '2026-11:a' });
  });
  it('un bonifico unico verso un conto apre il suo foglio', () => {
    const conto = { voceId: 'conto-RIS', marcatore: '2026-11:conto-RIS', testo: 'Sposta 98,33 € sul Conto riserva per Tagliando.' };
    expect(decidiNotifica(st({ fissaDaSpostare: conto }), OGGI)).toMatchObject({ tipo: 'fissa', url: '/?sposta=conto-RIS' });
  });
  it('niente da spostare: nessuna', () => {
    expect(decidiNotifica(st({ fissaDaSpostare: null }), OGGI)).toBeNull();
  });
  it('già una notifica oggi: nessuna', () => {
    expect(decidiNotifica(st({ fissaDaSpostare: fissa, ultimaNotificaIl: OGGI }), OGGI)).toBeNull();
  });
  it('dopo scadenza P.IVA e versamento, prima del promemoria spese', () => {
    const b = { fissaDaSpostare: fissa, ultimaCreazione: '2026-11-05' };
    expect(decidiNotifica(st(b), OGGI)?.tipo).toBe('fissa');
    expect(decidiNotifica(st({ ...b, versamento: vers(12) }), OGGI)?.tipo).toBe('versamento');
    const scadenze = [{ id: 'sc1', descrizione: 'F24', data: '2026-11-15' }];
    expect(decidiNotifica(st({ ...b, versamento: vers(12), scadenze }), OGGI)?.tipo).toBe('scadenza');
  });
  it('senza notifiche attive: nessuna', () => {
    expect(decidiNotifica(st({ fissaDaSpostare: fissa, notificheAttive: false }), OGGI)).toBeNull();
  });
});

describe('vociAvvisateNelMese / marcatoreFisse', () => {
  it('legge le voci del mese di oggi', () => {
    expect(vociAvvisateNelMese('2026-11:a,b', OGGI)).toEqual(['a', 'b']);
  });
  it('un mese vecchio, null o un valore illeggibile: vuoto', () => {
    expect(vociAvvisateNelMese('2026-10:a,b', OGGI)).toEqual([]);
    expect(vociAvvisateNelMese(null, OGGI)).toEqual([]);
    expect(vociAvvisateNelMese('boh', OGGI)).toEqual([]);
    expect(vociAvvisateNelMese('', OGGI)).toEqual([]);
    expect(vociAvvisateNelMese('2026-11:', OGGI)).toEqual([]);
  });
  it('scrive mese e voci', () => {
    expect(marcatoreFisse(OGGI, ['a', 'b'])).toBe('2026-11:a,b');
  });
});
