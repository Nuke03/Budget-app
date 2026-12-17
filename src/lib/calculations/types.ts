export interface AccountBalance {
  saldoAttuale: number;
  contaInDisponibile: boolean;
}

export interface GoalForCalc {
  importoTarget: number;
  modalita: 'bloccato' | 'dilazionato';
  stato: 'aperto' | 'chiuso' | 'scaduto';
  scadenza: string | null;
  createdAt: string;
  ricorrente: boolean;
  frequenzaMesi: number | null;
  // Giorno (yyyy-MM-dd) da cui l'obiettivo inizia a maturare, per chi lo crea
  // a metà ciclo. Assente/null = dall'inizio del ciclo.
  accantonaDa?: string | null;
  // Cassetto personale: se parte a metà giro (accantonaDa), il primo giro si divide sui mesi che restano e
  // alla scadenza c'è tutto. Assente/false (fondi di casa): quota del ciclo intero, il resto dal cuscinetto.
  primoGiroPieno?: boolean;
  // Totale delle spese collegate a questo obiettivo nel ciclo attuale (vedi
  // computeFinestraGoal): riduce quanto resta effettivamente riservato,
  // perché quel denaro è già uscito dal conto. Assente/0 = nessuna spesa
  // ancora collegata.
  specoCollegato?: number;
  // Totale dei versamenti confermati ("Ho messo da parte") nella finestra attuale, solo per gli
  // obiettivi personali dilazionati. Assente/null = nessuna conferma: vale il calcolo a tempo di sempre.
  versatoNellaFinestra?: number | null;
  // Quanto è già maturato dei rientri (soldi da rimettere nel cassetto, vedi rientri.ts). Assente/0 = nessun rientro.
  rientroMaturato?: number;
  // Il cassetto sta su un conto fuori dal disponibile (es. un conto risparmio): `spostato` è quanto ci è già
  // stato spostato per lui nella finestra attuale. Assente/null = i soldi restano sul conto di tutti i giorni.
  suConto?: { accountId: string; spostato: number } | null;
}
