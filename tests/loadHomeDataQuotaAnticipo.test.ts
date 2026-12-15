import { describe, it, expect } from 'vitest';
import { calcolaNumeriDisponibile } from '@/lib/loadHomeData';
import type { CasaStato } from '@/lib/loadCasaStato';

// Fabio a metà dicembre: 780 sul conto, la quota di casa di gennaio (1.030) va versata entro il 1°,
// lo stipendio arriva il 10.
const TODAY = new Date('2026-12-14T12:00:00Z');
const conto = { id: 'c', nome: 'Conto', saldoAttuale: 780, contaInDisponibile: true, targetSaldo: null, archiviato: false };
const prossimo = { riga: { mese: '2027-01-01', atteso: 1030, versato: 0, mancano: 1030 }, scadenza: '2027-01-01' };
const stato = { riservaVersamento: 0, debitoDaRestituire: 0, righe: [], prossimo } as unknown as CasaStato;

const numeri = (extra: { ultimaEntrata?: Date | null; stato?: CasaStato | null }) =>
  calcolaNumeriDisponibile({
    contiLetti: [conto],
    goals: [],
    speso: {},
    conferme: {},
    rientriGrezzi: { rientri: [], spostamenti: [] },
    pivaLetta: null,
    stato: extra.stato === undefined ? stato : extra.stato,
    transazioni: [],
    today: TODAY,
    ...('ultimaEntrata' in extra ? { ultimaEntrata: extra.ultimaEntrata } : {}),
  });

describe('calcolaNumeriDisponibile: la quota di casa del mese dopo', () => {
  it('scade prima del prossimo stipendio: è già riservata ora', () => {
    const n = numeri({ ultimaEntrata: new Date('2026-12-10T09:00:00Z') });
    expect(n.riservati.casa).toBe(1030);
    expect(n.anticipoCasa).toBe(1030);
    expect(n.disponibileReale).toBe(-250);
  });

  it('scade dopo il prossimo stipendio: aspetta', () => {
    const n = numeri({ ultimaEntrata: new Date('2026-11-28T09:00:00Z') });
    expect(n.riservati.casa).toBe(0);
    expect(n.anticipoCasa).toBe(0);
    expect(n.disponibileReale).toBe(780);
  });

  it('chi non passa la data dell entrata ha i numeri di prima', () => {
    expect(numeri({}).riservati.casa).toBe(0);
  });

  it('senza casa niente anticipo', () => {
    expect(numeri({ ultimaEntrata: new Date('2026-12-10T09:00:00Z'), stato: null }).anticipoCasa).toBe(0);
  });
});

describe('calcolaNumeriDisponibile: la quota del mese che scade con lo stipendio', () => {
  // Il 3 gennaio: 500 già versati per l'affitto, mancano 530 da versare entro il 10, giorno dello stipendio.
  const GEN3 = new Date('2027-01-03T12:00:00Z');
  const gennaio = { mese: '2027-01-01', atteso: 1030, versato: 500, mancano: 530 };
  const statoGen = () =>
    ({ riservaVersamento: 530, debitoDaRestituire: 0, righe: [gennaio], scadenzaMese: '2027-01-10', prossimo: null } as unknown as CasaStato);
  const conto280 = { ...conto, saldoAttuale: 280 };
  const calcola = (today: Date, ultimaEntrata: Date | null | undefined) =>
    calcolaNumeriDisponibile({
      contiLetti: [conto280], goals: [], speso: {}, conferme: {}, rientriGrezzi: { rientri: [], spostamenti: [] },
      pivaLetta: null, stato: statoGen(), transazioni: [], today,
      ...(ultimaEntrata !== undefined ? { ultimaEntrata } : {}),
    });

  it('prima dello stipendio i 530 non sono riservati: li paga lo stipendio del 10', () => {
    const n = calcola(GEN3, new Date('2026-12-10T09:00:00Z'));
    expect(n.riservati.casa).toBe(0);
    expect(n.rinvioCasa).toEqual(gennaio);
    expect(n.disponibileReale).toBe(280);
  });

  it('passato il 10 senza versamento i 530 tornano riservati', () => {
    const n = calcola(new Date('2027-01-11T12:00:00Z'), new Date('2027-01-10T09:00:00Z'));
    expect(n.riservati.casa).toBe(530);
    expect(n.rinvioCasa).toBeNull();
  });

  it('chi non passa la data dell entrata ha i numeri di prima', () => {
    expect(calcola(GEN3, undefined).riservati.casa).toBe(530);
  });
});

describe('calcolaNumeriDisponibile: la data attesa scritta dall utente', () => {
  // Il 20 gennaio: stipendio di dicembre arrivato il 15, il prossimo il 29, quota di febbraio entro il 1°.
  const GEN20 = new Date('2027-01-20T12:00:00Z');
  const febbraio = { riga: { mese: '2027-02-01', atteso: 1030, versato: 0, mancano: 1030 }, scadenza: '2027-02-01' };
  const calcola = (entrataAttesaIl?: string | null) =>
    calcolaNumeriDisponibile({
      contiLetti: [{ ...conto, saldoAttuale: 400 }], goals: [], speso: {}, conferme: {},
      rientriGrezzi: { rientri: [], spostamenti: [] }, pivaLetta: null,
      stato: { riservaVersamento: 0, debitoDaRestituire: 0, righe: [], prossimo: febbraio } as unknown as CasaStato,
      transazioni: [], today: GEN20, ultimaEntrata: new Date('2026-12-15T09:00:00Z'), entrataAttesaIl,
    });

  it('la quota di febbraio la paga lo stipendio del 29: non si toglie prima', () => {
    expect(calcola('2027-01-29').disponibileReale).toBe(400);
  });

  it('senza data attesa resta la stima dal giorno dell ultima entrata', () => {
    expect(calcola(null).disponibileReale).toBe(-630);
  });
});
