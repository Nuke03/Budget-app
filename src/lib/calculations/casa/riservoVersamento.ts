import { debitoVersoMembri, type DebitoMembro } from './debitiMembri';
import { riservaDaRighe, type RigaMese } from './versamenti';

const arrotonda = (n: number): number => Math.round(n * 100) / 100;

// Quello che il disponibile personale deve mettere da parte per la casa: i versamenti dei mesi che
// mancano (dall'inizio del mese, finché non si registrano) e quanto si deve ad altri membri.
export function riservaPersonale(input: {
  righe: RigaMese[];
  userId: string;
  debiti: DebitoMembro[];
}): { riservaVersamento: number; riservaDebiti: number } {
  return {
    riservaVersamento: riservaDaRighe(input.righe),
    riservaDebiti: debitoVersoMembri(input.userId, input.debiti),
  };
}

// La quota del mese dopo che scade prima della prossima entrata: quell'entrata arriva tardi per pagarla,
// quindi si mette da parte già ora. Se scade il giorno dell'entrata o dopo, la paga quell'entrata.
export function anticipoVersamento(
  prossimo: { riga: RigaMese; scadenza: string } | null,
  prossimaEntrata: string
): number {
  if (!prossimo || prossimo.scadenza >= prossimaEntrata) return 0;
  return arrotonda(Math.max(0, prossimo.riga.mancano));
}

// La quota del mese in corso che scade il giorno della prossima entrata o dopo: la paga quell'entrata,
// quindi fino ad allora non si toglie dal disponibile. Il giorno della scadenza, o dopo, è dovuta e
// torna riservata. I mesi passati non si rinviano mai. null se non c'è niente da rinviare.
export function rinvioVersamento(input: {
  righe: RigaMese[];
  scadenzaMese: string | null;
  oggi: string;
  prossimaEntrata: string;
}): RigaMese | null {
  const { scadenzaMese, oggi, prossimaEntrata } = input;
  if (!scadenzaMese || scadenzaMese <= oggi || scadenzaMese < prossimaEntrata) return null;
  const riga = input.righe.find((r) => r.mese === `${oggi.slice(0, 7)}-01`);
  return riga && riga.mancano > 0 ? riga : null;
}
