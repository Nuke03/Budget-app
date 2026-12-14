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
