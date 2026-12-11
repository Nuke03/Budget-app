import { describe, expect, it } from 'vitest';
import {
  addebitiDovuti,
  dataAddebito,
  importoAddebito,
  primoAddebitoMensile,
  prossimoAddebito,
  rataDaSpostare,
  riepilogoFisse,
  riservaInDisponibile,
  riservaSpeseFisse,
  testoSpostaFissa,
  ultimoAddebitoPrima,
  type SpesaFissa,
} from '@/lib/calculations/speseFisse';

const tidal: SpesaFissa = { id: 't', nome: 'Tidal', importo: 10.99, frequenzaMesi: 1, primoAddebito: '2026-12-05', giornoAddebito: 5, importiRate: null,
  accountId: 'p', categoriaId: null, stato: 'attiva', creataIl: '2026-11-20', fermataIl: null, modificataIl: '2026-11-20' };
const assic: SpesaFissa = { ...tidal, id: 'a', nome: 'Assicurazione', importo: 230, frequenzaMesi: 6, primoAddebito: '2027-03-15', giornoAddebito: 15,
  importiRate: [230, 210], creataIl: '2026-12-11', modificataIl: '2026-12-11' };

describe('speseFisse', () => {
  it('il 31 resta 31 quando il mese lo ha', () => {
    const v = { primoAddebito: '2027-01-31', frequenzaMesi: 1 as const, giornoAddebito: 31 };
    expect([0, 1, 2].map((k) => dataAddebito(v, k))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('rate diverse: marzo 230, settembre 210, marzo dopo 230', () => {
    expect(importoAddebito(assic, '2027-03-15')).toBe(230);
    expect(importoAddebito(assic, '2027-09-15')).toBe(210);
    expect(importoAddebito(assic, '2028-03-15')).toBe(230);
  });
  it('dovuti: recupera i giorni persi, niente prima del primo addebito', () => {
    expect(addebitiDovuti(tidal, null, '2027-02-10').map((a) => a.data)).toEqual(['2026-12-05', '2027-01-05', '2027-02-05']);
    expect(addebitiDovuti(tidal, '2027-01-05', '2027-02-10').map((a) => a.data)).toEqual(['2027-02-05']);
  });
  it('dovuti: fermata il 10 registra il 5 e basta', () => {
    expect(addebitiDovuti({ ...tidal, stato: 'fermata', fermataIl: '2027-01-10' }, null, '2027-03-01').map((a) => a.data))
      .toEqual(['2026-12-05', '2027-01-05']);
  });
  it('dovuti: dopo una modifica niente prima del giorno della modifica', () => {
    expect(addebitiDovuti({ ...tidal, modificataIl: '2027-01-20' }, null, '2027-02-10').map((a) => a.data)).toEqual(['2027-02-05']);
  });
  it('primo addebito mensile: oggi escluso', () => {
    expect(primoAddebitoMensile(11, '2026-12-11')).toBe('2027-01-11');
    expect(primoAddebitoMensile(20, '2026-12-11')).toBe('2026-12-20');
    expect(primoAddebitoMensile(31, '2027-02-01')).toBe('2027-02-28');
  });
  it('riserva mensile: importo intero', () => expect(riservaInDisponibile(tidal, '2026-12-20')).toBeCloseTo(10.99));
  it('riserva semestrale creata a metà: cresce fino al giorno della rata', () => {
    expect(riservaInDisponibile(assic, '2026-12-11')).toBe(0);
    expect(riservaInDisponibile(assic, '2027-02-11')).toBeCloseTo(230 * 2 / 3);
    expect(riservaInDisponibile(assic, '2027-03-14')).toBeCloseTo(230);
  });
  it('data spostata: con creata_il all ultimo addebito la riserva continua a crescere da lì', () => {
    const v = { ...assic, importiRate: null, primoAddebito: '2027-06-15', giornoAddebito: 15, creataIl: '2026-12-15', modificataIl: '2026-12-15' };
    expect(riservaInDisponibile(v, '2027-05-20')).toBeCloseTo(191.67, 1);
    // spostata al 20 giugno, con la stessa creata_il, la riserva non riparte da zero
    const spostata = { ...v, primoAddebito: '2027-06-20', giornoAddebito: 20 };
    expect(riservaInDisponibile(spostata, '2027-05-20')).toBeCloseTo(191.67, 1);
    // con creata_il = oggi (modifica del 20 maggio) invece azzera
    expect(riservaInDisponibile({ ...spostata, creataIl: '2027-05-20' }, '2027-05-20')).toBe(0);
  });
  it('riserva fermata: zero', () => expect(riservaInDisponibile({ ...tidal, stato: 'fermata', fermataIl: '2026-12-01' }, '2026-12-20')).toBe(0));
  it('rata da spostare: 230 in 6 mesi, poi meno quanto già spostato', () => {
    const v = { ...assic, primoAddebito: '2027-06-15', giornoAddebito: 15, importiRate: null };
    expect(rataDaSpostare(v, '2026-12-11', 0, 0)).toBeCloseTo(230 / 6);
    expect(rataDaSpostare(v, '2026-12-20', 0, 38.33)).toBeCloseTo(0, 1);
    expect(rataDaSpostare(v, '2027-06-02', 191.65, 0)).toBeCloseTo(38.35);
  });
  it('riepilogo: 10,99 al mese e 440 l\'anno di assicurazione', () => {
    const r = riepilogoFisse([tidal, assic]);
    expect(r.annuale).toBeCloseTo(10.99 * 12 + 440);
    expect(r.mensile).toBeCloseTo(r.annuale / 12);
  });
  it('ultimo addebito prima: null prima del primo addebito, inclusa oggi', () => {
    expect(ultimoAddebitoPrima(tidal, '2026-12-04')).toBeNull();
    expect(ultimoAddebitoPrima(tidal, '2026-12-05')).toBe('2026-12-05');
    expect(ultimoAddebitoPrima(tidal, '2027-02-10')).toBe('2027-02-05');
  });
  it('prossimo addebito: oggi escluso, null se fermata', () => {
    expect(prossimoAddebito(tidal, '2026-12-05')).toBe('2027-01-05');
    expect(prossimoAddebito(tidal, '2026-12-01')).toBe('2026-12-05');
    expect(prossimoAddebito({ ...tidal, stato: 'fermata', fermataIl: '2026-12-10' }, '2026-12-11')).toBeNull();
  });
  it('ancora salvata accorciata: il 31 torna 31', () => {
    const v = { primoAddebito: '2027-02-28', frequenzaMesi: 1 as const, giornoAddebito: 31 };
    expect([0, 1, 2].map((k) => dataAddebito(v, k))).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('anno bisestile: il 29 febbraio solo quando esiste', () => {
    const v = { primoAddebito: '2027-01-29', frequenzaMesi: 1 as const, giornoAddebito: 29 };
    expect(dataAddebito(v, 1)).toBe('2027-02-28');
    expect(dataAddebito(v, 13)).toBe('2028-02-29');
  });
  it('riserva semestrale dopo un addebito: parte dalla data dell ultimo addebito', () => {
    // ultimo 2027-03-15, prossimo 2027-09-15: a metà giugno 3 mesi su 6
    expect(riservaInDisponibile(assic, '2027-06-15')).toBeCloseTo(210 / 2);
    expect(riservaInDisponibile(assic, '2027-03-15')).toBeCloseTo(0);
  });
  it('importo annuale senza rate diverse', () => {
    const v = { ...tidal, frequenzaMesi: 12 as const, importo: 120 };
    expect(importoAddebito(v, '2027-12-05')).toBe(120);
  });
});

describe('riservaSpeseFisse', () => {
  const oggi = '2026-12-11';
  const sem: SpesaFissa = { ...assic, primoAddebito: '2027-06-15', giornoAddebito: 15, importiRate: null, accountId: 'riserva', creataIl: '2026-11-01', modificataIl: '2026-11-01' };
  const nelDisp = new Set(['p']);
  const validi = new Set(['p', 'riserva']);

  it('voce sul conto nel disponibile: riserva piena, niente da spostare', () => {
    const r = riservaSpeseFisse([{ ...tidal, creataIl: '2026-12-01' }], nelDisp, validi, [], oggi);
    expect(r.riserva).toBeCloseTo(10.99);
    expect(r.daSpostare).toEqual([]);
  });
  it('voce su conto riserva: la rata mensile pesa e va spostata, con i mesi', () => {
    const r = riservaSpeseFisse([sem], nelDisp, validi, [], oggi);
    expect(r.riserva).toBeCloseTo(38.33, 2);
    expect(r.daSpostare).toHaveLength(1);
    expect(r.daSpostare[0]).toMatchObject({ rata: 38.33, mesi: 6 });
    expect(r.daSpostare[0].voce.id).toBe('a');
  });
  it('dopo lo spostamento del mese torna su', () => {
    const r = riservaSpeseFisse([sem], nelDisp, validi, [{ spesaFissaId: 'a', importo: 38.33, data: '2026-12-05' }], oggi);
    expect(r.riserva).toBe(0);
    expect(r.daSpostare).toEqual([]);
  });
  it('spostato prima del mese: la rata di questo mese si calcola sul residuo', () => {
    const r = riservaSpeseFisse([sem], nelDisp, validi, [{ spesaFissaId: 'a', importo: 38.33, data: '2026-11-20' }], oggi);
    expect(r.daSpostare[0].rata).toBeCloseTo((230 - 38.33) / 6, 2);
  });
  it('gli spostamenti di un altra voce o già prima dell ultimo addebito non contano', () => {
    const v = { ...sem, primoAddebito: '2026-12-05', giornoAddebito: 5, creataIl: '2026-06-01', modificataIl: '2026-06-01' };
    const r = riservaSpeseFisse(
      [v],
      nelDisp,
      validi,
      [
        { spesaFissaId: 'altra', importo: 100, data: '2026-12-08' },
        { spesaFissaId: 'a', importo: 100, data: '2026-12-01' },
      ],
      oggi
    );
    // il 2026-12-01 è prima dell'ultimo addebito (5 dicembre): non conta; il prossimo è il 15 giugno
    expect(r.daSpostare[0].rata).toBeCloseTo(38.33, 2);
  });
  it('spostamento del giorno dell\'addebito vale per il prossimo', () => {
    const v: SpesaFissa = { ...tidal, accountId: 'riserva', creataIl: '2026-11-01', modificataIl: '2026-11-01' };
    const sp = [{ spesaFissaId: 't', importo: 10.99, data: '2026-12-05' }];
    // il giorno stesso la rata nuova non è ancora partita; il giorno dopo lo spostamento del 5 la copre
    expect(riservaSpeseFisse([v], nelDisp, validi, sp, '2026-12-05')).toEqual({ riserva: 0, daSpostare: [] });
    expect(riservaSpeseFisse([v], nelDisp, validi, sp, '2026-12-06')).toEqual({ riserva: 0, daSpostare: [] });
    // senza lo spostamento il giorno dopo la rata c'è
    expect(riservaSpeseFisse([v], nelDisp, validi, [], '2026-12-06').riserva).toBeCloseTo(10.99);
  });
  it('il giorno dell\'addebito: voce mensile sul conto del disponibile non riserva il prossimo', () => {
    expect(riservaInDisponibile(tidal, '2026-12-05')).toBe(0);
    expect(riservaInDisponibile(tidal, '2026-12-06')).toBeCloseTo(10.99);
  });
  it('il giorno dell\'addebito: voce non mensile non riserva e non chiede rate', () => {
    const v = { ...assic, primoAddebito: '2026-12-15', giornoAddebito: 15, importiRate: null, creataIl: '2026-06-01' };
    expect(riservaInDisponibile(v, '2026-12-15')).toBe(0);
    const fuori = { ...v, accountId: 'riserva' };
    expect(riservaSpeseFisse([fuori], nelDisp, validi, [], '2026-12-15')).toEqual({ riserva: 0, daSpostare: [] });
  });
  it('addebito più avanti nello stesso mese: mesi 0 e frase "Questo mese"', () => {
    const v = { ...tidal, accountId: 'riserva', primoAddebito: '2026-12-20', giornoAddebito: 20, creataIl: '2026-12-01', modificataIl: '2026-12-01' };
    const r = riservaSpeseFisse([v], nelDisp, validi, [], oggi);
    expect(r.daSpostare[0]).toMatchObject({ mesi: 0 });
    expect(testoSpostaFissa(r.daSpostare[0], 'Conto riserva', '2026-12-20')).toBe(
      'Questo mese arriva Tidal (10,99 €): sposta 10,99 € sul Conto riserva.'
    );
  });
  it('conto archiviato o fuori dai validi: zero e niente errore', () => {
    const fuori = { ...sem, accountId: 'archiviato' };
    expect(riservaSpeseFisse([fuori], nelDisp, validi, [], oggi)).toEqual({ riserva: 0, daSpostare: [] });
  });
  it('conto eliminato (null): conta come nel disponibile', () => {
    const r = riservaSpeseFisse([{ ...tidal, accountId: null, creataIl: '2026-12-01' }], nelDisp, validi, [], oggi);
    expect(r.riserva).toBeCloseTo(10.99);
    expect(r.daSpostare).toEqual([]);
  });
  it('voce fermata: zero', () => {
    const r = riservaSpeseFisse([{ ...sem, stato: 'fermata', fermataIl: '2026-12-01' }], nelDisp, validi, [], oggi);
    expect(r).toEqual({ riserva: 0, daSpostare: [] });
  });
});
