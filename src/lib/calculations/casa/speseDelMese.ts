import type { PlanItem, Transaction } from '@/lib/types';
import { obiettiviDelleVociMensili, spesaContaNelMensile } from './speseMensili';

type Voce = Pick<PlanItem, 'categoriaId' | 'importoMensile' | 'frequenzaMesi'> & { goalId?: string | null };
type Spesa = Pick<Transaction, 'tipo' | 'importo' | 'data' | 'categoriaId'> & { goalId?: string | null };

export interface InputSpeseMese<V extends Voce = Voce> {
  voci: V[];
  spese: Spesa[];
  mese: string;
  // Obiettivi aperti: sono già contati tra i soldi messi da parte.
  obiettiviApertiIds: string[];
}

export interface CategoriaDelMese<V> {
  voci: V[];
  previsto: number;
  speso: number;
  // Quanto manca al previsto, mai sotto zero.
  resta: number;
}

const arrotonda = (n: number): number => Math.round(n * 100) / 100;

// Le voci mensili del piano raggruppate per categoria, con quanto si è già speso nel mese.
export function categorieDelMese<V extends Voce>(input: InputSpeseMese<V>): CategoriaDelMese<V>[] {
  const meseChiave = input.mese.slice(0, 7);
  // Le voci legate a un obiettivo aperto sono già contate tra i soldi messi da parte;
  // quelle legate a un obiettivo chiuso o scaduto restano da pagare.
  const aperti = new Set(input.obiettiviApertiIds);
  // Stessa regola del check-in, con una differenza voluta: qui le voci legate a un obiettivo aperto
  // non sono nel previsto, quindi nemmeno le spese collegate a quell'obiettivo
  // si tolgono dal previsto delle altre voci della categoria. Nel check-in il previsto le include tutte.
  const obiettiviMensili = obiettiviDelleVociMensili(input.voci);
  for (const id of aperti) obiettiviMensili.delete(id);
  // Più voci nella stessa categoria condividono la stessa spesa: si sottrae una volta sola.
  const perCategoria = new Map<string, V[]>();
  for (const v of input.voci) {
    if (v.frequenzaMesi !== 1 || !v.categoriaId || (v.goalId && aperti.has(v.goalId))) continue;
    perCategoria.set(v.categoriaId, [...(perCategoria.get(v.categoriaId) ?? []), v]);
  }
  return [...perCategoria].map(([categoriaId, voci]) => {
    const previsto = voci.reduce((x, v) => x + v.importoMensile, 0);
    const speso = input.spese
      // Stessa regola del check-in: conta la spesa collegata all'obiettivo di una voce mensile.
      .filter((t) => t.tipo === 'expense' && spesaContaNelMensile(t, obiettiviMensili) && t.categoriaId === categoriaId && t.data.slice(0, 7) === meseChiave)
      .reduce((x, t) => x + t.importo, 0);
    return { voci, previsto, speso, resta: Math.max(0, previsto - speso) };
  });
}

export interface SpeseDelMese {
  // La spesa di tutti i giorni: si può decidere quanto spenderne.
  spesa: { previsto: number; speso: number; resta: number } | null;
  // Tutto il resto del mese (bollette, affitto): è già deciso, va solo pagato.
  fisse: { nome: 'Bollette' | 'Affitto e bollette'; previsto: number; resta: number } | null;
}

const E_SPESA = /\bspesa\b|aliment/i;
const E_AFFITTO = /affitto|mutuo/i;

// Le spese previste nel mese divise in due: la spesa e le bollette. Insieme fanno computeDaPagareMese.
export function dividiSpeseDelMese(input: InputSpeseMese<Voce & { nome: string }>): SpeseDelMese {
  const categorie = categorieDelMese(input);
  const spesa = categorie.filter((c) => c.voci.some((v) => E_SPESA.test(v.nome)));
  const fisse = categorie.filter((c) => !spesa.includes(c));
  const somma = (g: typeof categorie, campo: 'previsto' | 'speso' | 'resta') => arrotonda(g.reduce((x, c) => x + c[campo], 0));
  return {
    spesa: spesa.length > 0 ? { previsto: somma(spesa, 'previsto'), speso: somma(spesa, 'speso'), resta: somma(spesa, 'resta') } : null,
    fisse:
      fisse.length > 0
        ? {
            nome: fisse.some((c) => c.voci.some((v) => E_AFFITTO.test(v.nome))) ? 'Affitto e bollette' : 'Bollette',
            previsto: somma(fisse, 'previsto'),
            resta: somma(fisse, 'resta'),
          }
        : null,
  };
}
