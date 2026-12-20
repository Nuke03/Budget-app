import { describe, it, expect } from 'vitest';
import { dividiSpeseDelMese } from '@/lib/calculations/casa/speseDelMese';
import { computeDaPagareMese } from '@/lib/calculations/casa/disponibileCasa';

const v = (nome: string, categoriaId: string, importoMensile: number, frequenzaMesi = 1) => ({ nome, categoriaId, importoMensile, frequenzaMesi });
const voci = [
  v('Luce', 'luce', 35), v('Gas', 'gas', 35), v('Acqua', 'acqua', 13.33, 3), v('Internet', 'net', 12),
  v('Spesa alimentare', 'cibo', 129), v('Attivazione luce e gas', 'luce', 120), v('Attivazione telefono', 'net', 40),
];
const s = (categoriaId: string, importo: number) => ({ tipo: 'expense' as const, importo, data: '2026-12-20', categoriaId });
const base = { mese: '2026-12-01', obiettiviApertiIds: [] as string[] };

describe('dividiSpeseDelMese', () => {
  it('tiene separate la spesa e le bollette', () => {
    expect(dividiSpeseDelMese({ ...base, voci, spese: [s('cibo', 37)] })).toEqual({
      spesa: { previsto: 129, speso: 37, resta: 92 },
      fisse: { nome: 'Bollette', previsto: 242, resta: 242 },
    });
  });

  it('i due gruppi insieme fanno la cifra tolta dal disponibile', () => {
    const spese = [s('cibo', 140), s('luce', 50)];
    const r = dividiSpeseDelMese({ ...base, voci, spese });
    expect(r.spesa).toEqual({ previsto: 129, speso: 140, resta: 0 });
    expect(r.spesa!.resta + r.fisse!.resta).toBe(computeDaPagareMese({ ...base, voci, spese }));
  });

  it('con l affitto nel piano il gruppo si chiama Affitto e bollette', () => {
    expect(dividiSpeseDelMese({ ...base, voci: [...voci, v('Affitto', 'aff', 500)], spese: [] }).fisse).toEqual({
      nome: 'Affitto e bollette', previsto: 742, resta: 742,
    });
  });

  it('le spese condominiali non sono la spesa; senza voci non c è il gruppo', () => {
    const r = dividiSpeseDelMese({ ...base, voci: [v('Spese condominiali', 'cond', 50)], spese: [] });
    expect(r.spesa).toBeNull();
    expect(r.fisse?.resta).toBe(50);
    expect(dividiSpeseDelMese({ ...base, voci: [], spese: [] })).toEqual({ spesa: null, fisse: null });
  });
});
