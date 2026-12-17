import { describe, it, expect } from 'vitest';
import { dividiImporto, schedeSposta, spostaPerConto, type SpostaConto } from '@/lib/calculations/spostaSulConto';
import type { SpesaFissa } from '@/lib/calculations/speseFisse';

const OGGI = '2027-01-05';
const conti = [
  { id: 'tr', nome: 'Trade Republic' },
  { id: 'ris', nome: 'Conto riserva' },
];
const assicurazione: SpesaFissa = {
  id: 'ass', nome: 'Assicurazione auto', importo: 241.06, frequenzaMesi: 6, primoAddebito: '2027-06-12', giornoAddebito: 12,
  importiRate: null, accountId: 'tr', categoriaId: null, stato: 'attiva', creataIl: '2026-12-12', fermataIl: null, modificataIl: '2026-12-12',
};
const cassetto = (id: string, nome: string, scadenza: string | null, daSpostare: number, accountId = 'tr') => ({
  goal: { id, nome, scadenza, suConto: { accountId, spostato: 0 } },
  daSpostare,
});

describe('spostaPerConto', () => {
  it('cassetti e spese fisse sullo stesso conto: una voce sola, dalla scadenza più vicina', () => {
    const gruppi = spostaPerConto(
      [cassetto('tag', 'Tagliando', '2027-09-14', 27.78), cassetto('bol', 'Bollo auto', '2027-08-31', 13.33), cassetto('rev', 'Revisione auto', '2027-12-01', 6.67)],
      [{ voce: assicurazione, rata: 40.18, mesi: 5 }],
      conti,
      OGGI
    );
    expect(gruppi).toHaveLength(1);
    expect(gruppi[0]).toMatchObject({ accountId: 'tr', nomeConto: 'Trade Republic', totale: 87.96 });
    expect(gruppi[0].voci.map((v) => [v.tipo, v.id, v.importo])).toEqual([
      ['fissa', 'ass', 40.18],
      ['cassetto', 'bol', 13.33],
      ['cassetto', 'tag', 27.78],
      ['cassetto', 'rev', 6.67],
    ]);
  });

  it('niente da spostare o conto che non c\'è più: nessun gruppo', () => {
    expect(spostaPerConto([cassetto('tag', 'Tagliando', '2027-09-14', 0)], [], conti, OGGI)).toEqual([]);
    expect(spostaPerConto([cassetto('tag', 'Tagliando', '2027-09-14', 5, 'via')], [], conti, OGGI)).toEqual([]);
  });

  it('due conti: due gruppi, prima quello con la scadenza più vicina', () => {
    const gruppi = spostaPerConto(
      [cassetto('tag', 'Tagliando', '2027-09-14', 27.78), cassetto('vac', 'Vacanze', '2027-03-01', 50, 'ris')],
      [],
      conti,
      OGGI
    );
    expect(gruppi.map((g) => g.accountId)).toEqual(['ris', 'tr']);
  });
});

describe('schedeSposta', () => {
  it('più voci: una scheda che dice il totale e per cosa', () => {
    const [g] = spostaPerConto(
      [cassetto('tag', 'Tagliando', '2027-09-14', 27.78), cassetto('bol', 'Bollo auto', '2027-08-31', 13.33), cassetto('rev', 'Revisione auto', '2027-12-01', 6.67)],
      [{ voce: assicurazione, rata: 40.18, mesi: 5 }],
      conti,
      OGGI
    );
    expect(schedeSposta([g], OGGI)).toEqual([
      {
        chiave: 'conto-tr',
        testo: 'Sposta 87,96 € sul Trade Republic per Assicurazione auto, Bollo auto, Tagliando e Revisione auto.',
        href: '/?sposta=conto-tr',
      },
    ]);
  });

  it('un cassetto solo: la stessa scheda col suo nome', () => {
    const gruppi = spostaPerConto([cassetto('tag', 'Tagliando', '2027-09-14', 27.78)], [], conti, OGGI);
    expect(schedeSposta(gruppi, OGGI)[0]).toEqual({
      chiave: 'conto-tr',
      testo: 'Sposta 27,78 € sul Trade Republic per Tagliando.',
      href: '/?sposta=conto-tr',
    });
  });

  it('una spesa fissa sola: la frase di sempre', () => {
    const gruppi = spostaPerConto([], [{ voce: assicurazione, rata: 40.18, mesi: 5 }], conti, OGGI);
    expect(schedeSposta(gruppi, OGGI)).toEqual([
      {
        chiave: 'ass',
        testo: 'Tra 5 mesi arriva Assicurazione auto (241,06 €): sposta 40,18 € sul Trade Republic.',
        href: '/?sposta=fissa-ass',
      },
    ]);
  });
});

describe('dividiImporto', () => {
  const gruppo: SpostaConto = {
    accountId: 'tr',
    nomeConto: 'Trade Republic',
    totale: 87.96,
    voci: [
      { tipo: 'fissa', id: 'ass', nome: 'Assicurazione auto', importo: 40.18, entro: '2027-06-12' },
      { tipo: 'cassetto', id: 'bol', nome: 'Bollo auto', importo: 13.33, entro: '2027-08-31' },
      { tipo: 'cassetto', id: 'tag', nome: 'Tagliando', importo: 27.78, entro: '2027-09-14' },
      { tipo: 'cassetto', id: 'rev', nome: 'Revisione auto', importo: 6.67, entro: '2027-12-01' },
    ],
  };

  it('tutto: ogni voce la sua parte', () => {
    expect(dividiImporto(gruppo.voci, 87.96).map((v) => v.importo)).toEqual([40.18, 13.33, 27.78, 6.67]);
  });

  it('di meno: prima le voci più vicine, le altre restano da spostare', () => {
    expect(dividiImporto(gruppo.voci, 50).map((v) => [v.id, v.importo])).toEqual([
      ['ass', 40.18],
      ['bol', 9.82],
    ]);
  });

  it('niente o un importo non valido: nessuna voce', () => {
    expect(dividiImporto(gruppo.voci, 0)).toEqual([]);
    expect(dividiImporto(gruppo.voci, Number.NaN)).toEqual([]);
  });

  it('di più del totale: si ferma al totale', () => {
    expect(dividiImporto(gruppo.voci, 100).reduce((t, v) => t + v.importo, 0)).toBeCloseTo(87.96, 2);
  });
});
