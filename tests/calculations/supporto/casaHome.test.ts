import { describe, it, expect } from 'vitest';
import { casaHomeDati } from '@/lib/calculations/supporto/casaHome';
import { computeCheckin } from '@/lib/calculations/casa/checkin';
import { anteprimaDaParte, ultimaScadenza } from '@/lib/calculations/casa/fondi';
import { formatNumero } from '@/lib/format';
import type { CasaData } from '@/lib/loadCasaData';
import type { PlanBundle } from '@/lib/data/householdPlans';
import type { HouseholdMember, PlanItem, Transaction } from '@/lib/types';

const OGGI = '2026-11-12';
const membro = (userId: string, nome: string, joinedAt: string): HouseholdMember => ({
  householdId: 'c1', userId, displayName: nome, joinedAt, slot: 1, attivo: true,
});
const fabio = membro('fabio', 'Fabio', '2026-01-01T00:00:00Z');
const giulia = membro('giulia', 'Giulia', '2026-01-02T00:00:00Z');

const voce = (over: Partial<PlanItem>): PlanItem => ({
  id: 'i', planId: 'p', nome: 'Affitto', categoriaId: null, frequenzaMesi: 1, importoRicorrenza: 100,
  importoMensile: 100, origineStima: 'utente', goalId: null, stimaIgnorataConN: null, ordine: 0, ...over,
});
// Il promemoria "Rivedi la quota" scatta dopo 6 mesi dall'inizio del piano: ogni test sceglie se averlo.
// Di default il piano è recente (OGGI è novembre), cioè il promemoria è spento.
const INIZIO_RECENTE = '2026-09-01';
const INIZIO_VECCHIO = '2026-01-01';
const piano = (items: PlanItem[], validoDal = INIZIO_RECENTE): PlanBundle => ({
  plan: {
    id: 'p', householdId: 'c1', validoDal, giornoVersamento: 5, regola: 'parti_uguali',
    cuscinettoObiettivo: 0, cuscinettoQuotaMensile: 0, arrotondamento: 1, totaleMensile: 0, createdAt: '2026-01-01',
  },
  items,
  shares: [],
});
const spesa = (over: Partial<Transaction>): Transaction => ({
  id: 's', tipo: 'expense', importo: 10, data: '2026-11-10', categoriaId: null, accountId: 'conto', goalId: null,
  descrizione: 'Spesa', nota: null, createdAt: '2026-11-10T10:00:00Z', pagataDaUserId: null, stima: false, ...over,
});

function dati(over: Partial<CasaData> = {}, membri: HouseholdMember[] = [fabio, giulia]): CasaData {
  return {
    casa: {
      household: { id: 'c1', nome: 'Casa', createdAt: '', archiviataIl: null, createdBy: 'fabio' },
      members: membri, invite: null, me: membri[0],
    },
    aggiunta: {
      householdId: 'c1', meUserId: 'fabio',
      nomi: membri.map((m) => ({ userId: m.userId, nome: m.displayName })),
      conti: [], categorie: [{ id: 'cat', nome: 'Cibo', tipo: 'expense' as never, colore: 'verde', archiviata: false }],
      obiettivi: [],
    },
    transazioni: [], obiettiviConAccantonato: [],
    disponibile: { valore: 500 } as CasaData['disponibile'],
    cuscinetto: null, trasferimenti: [], crediti: {},
    piani: [piano([voce({})])],
    righe: { fabio: [{ mese: '2026-11-01', atteso: 300, versato: 300, mancano: 0 }] },
    debiti: [], controlli: { ultimoControllo: OGGI, ultimoCheckinMese: null },
    ...over,
  } as CasaData;
}

const debito = (debitoreId: string, creditoreId: string, importo: number) => ({ debitoreId, creditoreId, importo, mesi: [] });

describe('casaHomeDati: la quota del mese dopo', () => {
  const conQuota = (validoDal = INIZIO_RECENTE): PlanBundle => ({
    ...piano([voce({})], validoDal),
    shares: [{
      planId: 'p', slot: 1, userId: 'fabio', displayName: 'Fabio', redditoNettoMensile: 1000, redditoIrregolare: false,
      percentuale: null, inCasaDal: null, esceDal: null, quotaMensile: 300,
    }],
  });
  const soloFabio = (over: Partial<CasaData> = {}) => dati({ piani: [conQuota()], ...over }, [fabio]);
  const anticipo = (importo: number) => ({
    id: 't', householdId: 'c1', userId: 'fabio', daAccountId: 'a', aAccountId: 'conto', importo, data: OGGI,
    causale: 'versamento' as const, beneficiarioUserId: null, perContoDiUserId: null, meseCompetenza: '2026-12-01',
    soloRegistrazione: false, nota: null, createdAt: '',
  });

  it('con il mese in corso coperto c è quanto manca per il mese dopo', () => {
    const r = casaHomeDati(soloFabio({ trasferimenti: [anticipo(100)] }), 'fabio', OGGI);
    expect(r.prossimaQuota).toEqual({ mese: '2026-12-01', mancano: 200, scadenza: '2026-12-05' });
    expect(r.versatoDopo).toEqual({ importo: 100, mese: '2026-12-01' });
  });

  it('non c è se il mese dopo è già coperto, o se manca ancora qualcosa per quello in corso', () => {
    expect(casaHomeDati(soloFabio({ trasferimenti: [anticipo(300)] }), 'fabio', OGGI).prossimaQuota).toBeNull();
    const righe = { fabio: [{ mese: '2026-11-01', atteso: 300, versato: 100, mancano: 200 }] };
    expect(casaHomeDati(soloFabio({ righe }), 'fabio', OGGI).prossimaQuota).toBeNull();
  });
});

describe('casaHomeDati', () => {
  it('gestisce: il creatore attivo', () => {
    expect(casaHomeDati(dati(), 'fabio', OGGI).gestisce).toBe(true);
    expect(casaHomeDati(dati(), 'giulia', OGGI).gestisce).toBe(false);
  });

  it('un promemoria vince sull accantonamento', () => {
    const d = dati({
      crediti: { giulia: 50 },
      piani: [piano([voce({ nome: 'Bolletta', frequenzaMesi: 2, importoMensile: 40 })])],
    });
    expect(casaHomeDati(d, 'fabio', OGGI).daFare[0].tipo).toBe('promemoria');
  });

  it('senza promemoria vale l accantonamento con le voci', () => {
    const d = dati({
      piani: [piano([voce({ nome: 'Luce', frequenzaMesi: 2, importoMensile: 40 }), voce({ id: 'j', nome: 'Gas', frequenzaMesi: 3, importoMensile: 20 })])],
    });
    const r = casaHomeDati(d, 'fabio', OGGI).daFare;
    // Stessa cifra di Da parte: quota mensile dalla prima scadenza proposta.
    const quota = (item: PlanItem) =>
      anteprimaDaParte({ importoRicorrenza: item.importoRicorrenza, frequenzaMesi: item.frequenzaMesi, scadenza: ultimaScadenza(item, OGGI), oggi: OGGI }).quotaMensile;
    const luce = quota(voce({ frequenzaMesi: 2, importoRicorrenza: 100 }));
    const gas = quota(voce({ frequenzaMesi: 3, importoRicorrenza: 100 }));
    const totale = Math.round((luce + gas) * 100) / 100;
    expect(r).toEqual([
      {
        tipo: 'da_parte',
        testo: `Metti da parte ${formatNumero(totale)} € per Luce e Gas`,
        importo: totale,
        voci: [{ nome: 'Luce', importo: luce }, { nome: 'Gas', importo: gas }],
      },
    ]);
  });

  it('la cifra di Da fare è la quota di Da parte, non l importo mensile del piano', () => {
    const item = voce({ nome: 'Luce', frequenzaMesi: 6, importoRicorrenza: 600, importoMensile: 80 });
    const r = casaHomeDati(dati({ piani: [piano([item])] }), 'fabio', OGGI).daFare;
    const attesa = anteprimaDaParte({ importoRicorrenza: 600, frequenzaMesi: 6, scadenza: ultimaScadenza(item, OGGI), oggi: OGGI }).quotaMensile;
    expect(attesa).not.toBe(80);
    expect(r[0]).toMatchObject({ tipo: 'da_parte', importo: attesa, voci: [{ nome: 'Luce', importo: attesa }] });
  });

  it('i candidati sono in ordine: promemoria, poi da parte', () => {
    const d = dati({
      crediti: { giulia: 50 },
      piani: [piano([voce({ nome: 'Bolletta', frequenzaMesi: 2, importoMensile: 40 })])],
    });
    expect(casaHomeDati(d, 'fabio', OGGI).daFare.map((x) => x.tipo)).toEqual(['promemoria', 'da_parte']);
    expect(casaHomeDati(d, 'fabio', OGGI).daFare[0]).toHaveProperty('id');
  });

  it('senza piano vale quota', () => {
    const r = casaHomeDati(dati({ piani: [], righe: {} }), 'fabio', OGGI);
    expect(r.daFare).toEqual([{ tipo: 'quota', testo: 'Calcolate la quota: servono 3 minuti.', href: '/casa/quota' }]);
    expect(r.previstoMese).toBeNull();
    expect(r.vistaSemplice.quota).toBeNull();
    expect(r.vistaSemplice.entroGiorno).toBeNull();
    expect(r.vistaSemplice.versato).toBe(0);
  });

  it('niente da fare: lista vuota', () => {
    expect(casaHomeDati(dati(), 'fabio', OGGI).daFare).toEqual([]);
  });

  it('ultime: tu, altro, casa, anticipo in contanti, colore, 3 più recenti', () => {
    const d = dati({
      transazioni: [
        spesa({ id: 'a', data: '2026-11-11', pagataDaUserId: 'fabio', categoriaId: 'cat' }),
        spesa({ id: 'b', data: '2026-11-10', pagataDaUserId: 'giulia' }),
        spesa({ id: 'c', data: '2026-11-09' }),
        spesa({ id: 'd', data: '2026-11-08' }),
        spesa({ id: 'e', data: '2026-11-12', pagataDaUserId: 'fabio', accountId: null }),
      ],
    });
    const u = casaHomeDati(d, 'fabio', OGGI).ultime;
    expect(u.map((x) => x.id)).toEqual(['e', 'a', 'b']);
    expect(u.map((x) => x.chi)).toEqual(['tu', 'tu', 'Giulia']);
    expect(u[1].colore).toBe('verde');
    expect(u[0].colore).toBeNull();
    expect(casaHomeDati(dati({ transazioni: [spesa({})] }), 'fabio', OGGI).ultime[0].chi).toBe('casa');
  });

  it('spesoMese e previstoMese', () => {
    const d = dati({
      transazioni: [spesa({ importo: 30 }), spesa({ id: 'x', importo: 20, data: '2026-10-30' }), spesa({ id: 'y', tipo: 'income', importo: 99 })],
      piani: [piano([voce({ importoMensile: 100 }), voce({ id: 'k', importoMensile: 25.5 })])],
    });
    const r = casaHomeDati(d, 'fabio', OGGI);
    expect(r.spesoMese).toBe(30);
    expect(r.previstoMese).toBe(125.5);
    expect(r.disponibile).toBe(500);
  });

  it('l intestazione conta come il check-in: solo voci mensili, senza fondi, una tantum e riconciliazioni', () => {
    const items = [
      voce({ importoMensile: 100, goalId: 'g-affitto' }),
      voce({ id: 'k', nome: 'Luce', frequenzaMesi: 2, importoMensile: 40, goalId: 'g-luce' }),
    ];
    const transazioni = [
      spesa({ id: 'a', importo: 30 }),
      spesa({ id: 'b', importo: 20, goalId: 'g-affitto' }),
      spesa({ id: 'c', importo: 55, goalId: 'g-luce' }),
      spesa({ id: 'd', importo: 70, goalId: 'g-arredo' }),
      spesa({ id: 'e', importo: 9, origine: 'riconciliazione' }),
    ];
    const d = dati({ transazioni, piani: [piano(items)] });
    const r = casaHomeDati(d, 'fabio', OGGI);
    const c = computeCheckin({ mese: '2026-11-01', righePerMembro: {}, piano: piano(items), spese: transazioni, precedente: null });
    expect(r.spesoMese).toBe(c.spesoMensili);
    expect(r.previstoMese).toBe(c.previstoMensili);
    expect(r.spesoMese).toBe(50);
    expect(r.previstoMese).toBe(100);
  });

  it('vista semplice: quota non ancora partita, dal mese del piano', () => {
    const futuro = piano([voce({})]);
    futuro.plan.validoDal = '2026-12-01';
    const r = casaHomeDati(dati({ piani: [futuro], righe: {} }), 'fabio', OGGI).vistaSemplice;
    expect(r.quota).toBeNull();
    expect(r.quotaDal).toBe('2026-12-01');
    expect(casaHomeDati(dati({ piani: [], righe: {} }), 'fabio', OGGI).vistaSemplice.quotaDal).toBeNull();
  });

  it('vista semplice: chi entra il 17 ha la quota dal mese dopo, senza piano futuro', () => {
    const nuova = membro('nuova', 'Nuova', '2026-11-17T09:00:00Z');
    const r = casaHomeDati(dati({ righe: {} }, [nuova, fabio]), 'nuova', '2026-11-20').vistaSemplice;
    expect(r.quota).toBeNull();
    expect(r.quotaDal).toBe('2026-12-01');
  });

  it('vista semplice: ingresso alle 23:30 di Roma l ultimo del mese vale per il mese di Roma', () => {
    // 30 novembre 23:30 a Roma = 22:30 UTC: stesso mese; 31 ottobre 23:30 Roma = 22:30 UTC, mese di ottobre
    const tardi = membro('tardi', 'Tardi', '2026-11-30T22:30:00Z');
    expect(casaHomeDati(dati({ righe: {} }, [tardi, fabio]), 'tardi', '2026-11-30').vistaSemplice.quotaDal).toBe('2026-12-01');
    // 30 nov 23:30 UTC = 1 dic 00:30 Roma: entra a dicembre, quota da gennaio
    const oltre = membro('oltre', 'Oltre', '2026-11-30T23:30:00Z');
    expect(casaHomeDati(dati({ righe: {} }, [oltre, fabio]), 'oltre', '2026-12-01').vistaSemplice.quotaDal).toBe('2027-01-01');
  });

  it('vista semplice: la prima quota del membro vince sul primo piano futuro', () => {
    const dic = piano([voce({})]);
    dic.plan.validoDal = '2026-12-01';
    const gen = piano([voce({})]);
    gen.plan.id = 'p2';
    gen.plan.validoDal = '2027-01-01';
    gen.shares = [{ planId: 'p2', slot: 1, userId: 'fabio', displayName: 'Fabio', redditoNettoMensile: 0, redditoIrregolare: false, percentuale: null, inCasaDal: null, esceDal: null, quotaMensile: 300 }];
    const r = casaHomeDati(dati({ piani: [dic, gen], righe: {} }), 'fabio', OGGI).vistaSemplice;
    expect(r.quotaDal).toBe('2027-01-01');
  });

  it('vista semplice: chi è dentro da prima e non ha righe resta senza data', () => {
    expect(casaHomeDati(dati({ righe: {} }), 'fabio', OGGI).vistaSemplice.quotaDal).toBeNull();
  });

  it('vista semplice: il primo promemoria di versamento diventa un azione', () => {
    const versamento = casaHomeDati(
      dati({ righe: { fabio: [{ mese: '2026-11-01', atteso: 300, versato: 0, mancano: 300 }] } }),
      'fabio',
      OGGI
    );
    expect(versamento.vistaSemplice.azione).toMatchObject({ tipo: 'promemoria', azione: { tipo: 'versamento' } });
    expect(casaHomeDati(dati(), 'fabio', OGGI).vistaSemplice.azione ?? null).toBeNull();
  });

  it('stato: pari, devi, ti_deve', () => {
    expect(casaHomeDati(dati(), 'fabio', OGGI).vistaSemplice.stato).toEqual({ tipo: 'pari' });
    expect(casaHomeDati(dati({ debiti: [debito('fabio', 'giulia', 40)] }), 'fabio', OGGI).vistaSemplice.stato)
      .toEqual({ tipo: 'devi', importo: 40, a: 'Giulia', aUserId: 'giulia' });
    expect(casaHomeDati(dati({ debiti: [debito('giulia', 'fabio', 25)] }), 'fabio', OGGI).vistaSemplice.stato)
      .toEqual({ tipo: 'ti_deve', importo: 25, da: 'Giulia', daUserId: 'giulia' });
    expect(casaHomeDati(dati({ debiti: [debito('giulia', 'fabio', 10), debito('fabio', 'giulia', 10.004)] }), 'fabio', OGGI).vistaSemplice.stato)
      .toEqual({ tipo: 'pari' });
  });

  it('stato: un credito verso la casa da solo non cambia lo stato, va in creditoVersoCasa', () => {
    const r = casaHomeDati(dati({ crediti: { fabio: 30.004, giulia: 12 } }), 'fabio', OGGI).vistaSemplice;
    expect(r.stato).toEqual({ tipo: 'pari' });
    expect(r.creditoVersoCasa).toBe(30);
    expect(casaHomeDati(dati(), 'fabio', OGGI).vistaSemplice.creditoVersoCasa).toBe(0);
  });

  it('stato: il debito fra membri conta a prescindere dai crediti verso la casa', () => {
    const r = casaHomeDati(dati({ crediti: { fabio: 30, giulia: 99 }, debiti: [debito('fabio', 'giulia', 40)] }), 'fabio', OGGI).vistaSemplice;
    expect(r.stato).toEqual({ tipo: 'devi', importo: 40, a: 'Giulia', aUserId: 'giulia' });
    expect(r.creditoVersoCasa).toBe(30);
  });

  it('vista semplice: quota, giorno, versato', () => {
    const d = dati({ righe: { fabio: [{ mese: '2026-11-01', atteso: 300, versato: 120, mancano: 180 }] } });
    expect(casaHomeDati(d, 'fabio', OGGI).vistaSemplice).toMatchObject({ quota: 300, entroGiorno: 5, versato: 120 });
  });

  it('un solo membro: nessun errore, stato pari', () => {
    const d = dati({}, [fabio]);
    const r = casaHomeDati(d, 'fabio', OGGI);
    expect(r.vistaSemplice.stato).toEqual({ tipo: 'pari' });
    expect(r.gestisce).toBe(true);
  });

  it('più di due membri: l altro con il netto più grande', () => {
    const marco = membro('marco', 'Marco', '2026-01-03T00:00:00Z');
    const d = dati({ debiti: [debito('fabio', 'giulia', 10), debito('fabio', 'marco', 70)] }, [fabio, giulia, marco]);
    expect(casaHomeDati(d, 'fabio', OGGI).vistaSemplice.stato).toEqual({ tipo: 'devi', importo: 70, a: 'Marco', aUserId: 'marco' });
  });
});

describe('casaHomeDati: rivedi la quota', () => {
  const vecchio = () => {
    return dati({ piani: [piano([voce({})], INIZIO_VECCHIO)] });
  };
  it('a chi gestisce arriva dopo 6 mesi, a un altro membro no, con piano recente nemmeno al gestore', () => {
    const tipi = (u: string) => casaHomeDati(vecchio(), u, OGGI).daFare.filter((x) => x.tipo === 'promemoria' && x.id === `quota:tempo:${INIZIO_VECCHIO}`);
    expect(tipi('fabio')).toHaveLength(1);
    expect(tipi('fabio')[0]).toMatchObject({ href: '/casa/quota' });
    expect(tipi('giulia')).toHaveLength(0);
    expect(casaHomeDati(dati(), 'fabio', OGGI).daFare.some((x) => x.tipo === 'promemoria' && x.id.startsWith('quota'))).toBe(false);
  });
});
