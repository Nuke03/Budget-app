import type { RigaMese } from './versamenti';

// Una parte del credito che copre la quota di un mese, e quanto di quella quota resta da versare dopo.
export interface ParteQuota {
  mese: string;
  importo: number;
  resta: number;
}

const arrotonda = (n: number): number => Math.round(n * 100) / 100;

// Chi ha pagato spese di casa di tasca sua può scalarle dalla quota invece di aspettare un rimborso:
// prima i mesi più vecchi che mancano, poi quello in corso, poi il mese dopo. Quello che avanza resta credito.
export function ripartisciCredito(
  credito: number,
  righe: RigaMese[],
  prossimo: { riga: RigaMese } | null
): ParteQuota[] {
  const ordinate = [...righe, ...(prossimo ? [prossimo.riga] : [])].sort((a, b) => a.mese.localeCompare(b.mese));
  const parti: ParteQuota[] = [];
  let resto = arrotonda(credito);
  for (const r of ordinate) {
    const importo = arrotonda(Math.min(resto, r.mancano));
    if (importo <= 0) continue;
    parti.push({ mese: r.mese, importo, resta: arrotonda(r.mancano - importo) });
    resto = arrotonda(resto - importo);
  }
  return parti;
}
