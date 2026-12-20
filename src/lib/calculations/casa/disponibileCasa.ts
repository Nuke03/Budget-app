import { accantonatoObiettivo } from '../accantonato';
import type { AccountBalance, GoalForCalc } from '../types';
import { formatNumero } from '@/lib/format';
import { mesiAlPieno } from './cuscinetto';
import type { Spiegazione } from './spiegazioni';
import { categorieDelMese, type InputSpeseMese, type SpeseDelMese } from './speseDelMese';

export interface DisponibileCasa {
  valore: number;
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  cuscinetto: number;
  spiegazione: Spiegazione;
}

const arrotonda2 = (n: number) => Math.round(n * 100) / 100;

// Le spese del mese ancora da pagare: per ogni voce mensile, quanto manca al previsto
// dopo quello già speso nel mese in quella categoria (mai sotto zero).
export function computeDaPagareMese(input: InputSpeseMese): number {
  return arrotonda2(categorieDelMese(input).reduce((s, c) => s + c.resta, 0));
}

// Quanto la casa può spendere davvero: i soldi sul conto comune meno quelli già
// messi da parte per gli obiettivi, meno i rimborsi e le spese del mese ancora
// da pagare. Il cuscinetto (fino all'obiettivo dato) si trattiene dal resto.
export function computeDisponibileCasa(input: {
  conti: AccountBalance[];
  obiettivi: GoalForCalc[];
  today: Date;
  crediti?: number;
  daPagareMese?: number;
  // Le stesse spese divise in spesa e bollette: servono solo a spiegare la cifra.
  speseDelMese?: SpeseDelMese;
  cuscinettoObiettivo?: number;
  cuscinettoQuotaMensile?: number;
}): DisponibileCasa {
  const { conti, obiettivi, today } = input;
  const c = input.crediti ?? 0;
  const d = input.daPagareMese ?? 0;

  const a = arrotonda2(conti.filter((x) => x.contaInDisponibile).reduce((s, x) => s + x.saldoAttuale, 0));
  const b = arrotonda2(
    obiettivi
      .filter((g) => g.stato === 'aperto')
      .reduce((s, g) => s + accantonatoObiettivo(g, today), 0)
  );
  const e = arrotonda2(a - b - c - d);
  const cuscinetto = Math.min(Math.max(e, 0), input.cuscinettoObiettivo ?? 0);
  const valore = arrotonda2(e - cuscinetto);

  const { spesa = null, fisse = null } = input.speseDelMese ?? {};
  const ingredienti = [
    { etichetta: 'Soldi sul conto comune', valore: a },
    { etichetta: 'Messi da parte', valore: -b },
    { etichetta: 'Rimborsi da fare', valore: -c },
    ...(spesa && fisse
      ? [
          { etichetta: 'Spesa del mese ancora da fare', valore: -spesa.resta },
          { etichetta: `${fisse.nome} ancora da pagare`, valore: -fisse.resta },
        ]
      : [{ etichetta: 'Spese del mese ancora da pagare', valore: -d }]),
  ];
  if (cuscinetto > 0) ingredienti.push({ etichetta: 'Cuscinetto', valore: -cuscinetto });

  const obiettivoCusc = input.cuscinettoObiettivo ?? 0;
  let fraseCuscinetto = '';
  if (obiettivoCusc > 0) {
    const mesi = mesiAlPieno(Math.max(0, obiettivoCusc - cuscinetto), input.cuscinettoQuotaMensile ?? 0);
    const tempo = cuscinetto >= obiettivoCusc ? ', già pieno' : mesi === null ? '' : `, pieno tra circa ${mesi} mesi`;
    fraseCuscinetto = ` Cuscinetto ${formatNumero(cuscinetto)} di ${formatNumero(obiettivoCusc)} €${tempo}.`;
  }

  return {
    valore,
    a,
    b,
    c,
    d,
    e,
    cuscinetto,
    spiegazione: {
      valore,
      formula:
        'Soldi sul conto comune, meno quelli già messi da parte, meno i rimborsi e le spese del mese ancora da pagare.' + fraseCuscinetto,
      ingredienti,
    },
  };
}
