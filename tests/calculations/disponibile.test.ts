import { describe, it, expect } from 'vitest';
import { computeDisponibileLibero } from '@/lib/calculations/disponibile';
import type { AccountBalance, GoalForCalc } from '@/lib/calculations/types';

describe('computeDisponibileLibero', () => {
  it('somma solo i conti che contano nel disponibile', () => {
    const accounts: AccountBalance[] = [
      { saldoAttuale: 1000, contaInDisponibile: true },
      { saldoAttuale: 5000, contaInDisponibile: false }, // fondo emergenza, escluso
    ];

    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1))).toBe(1000);
  });

  it('sottrae gli obiettivi bloccati aperti per intero', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    const goals: GoalForCalc[] = [
      {
        importoTarget: 130,
        modalita: 'bloccato',
        stato: 'aperto',
        scadenza: null,
        createdAt: '2026-01-01',
        ricorrente: false,
        frequenzaMesi: null,
      },
    ];

    expect(computeDisponibileLibero(accounts, goals, new Date(2026, 5, 1))).toBe(870);
  });

  it('ignora gli obiettivi non aperti', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    const goals: GoalForCalc[] = [
      {
        importoTarget: 130,
        modalita: 'bloccato',
        stato: 'chiuso',
        scadenza: null,
        createdAt: '2026-01-01',
        ricorrente: false,
        frequenzaMesi: null,
      },
    ];

    expect(computeDisponibileLibero(accounts, goals, new Date(2026, 5, 1))).toBe(1000);
  });

  it('combina più conti e più obiettivi di modalità diverse', () => {
    const accounts: AccountBalance[] = [
      { saldoAttuale: 600, contaInDisponibile: true },
      { saldoAttuale: 400, contaInDisponibile: true },
    ];
    const goals: GoalForCalc[] = [
      {
        importoTarget: 130,
        modalita: 'bloccato',
        stato: 'aperto',
        scadenza: null,
        createdAt: '2026-01-01',
        ricorrente: false,
        frequenzaMesi: null,
      },
      {
        importoTarget: 300,
        modalita: 'dilazionato',
        stato: 'aperto',
        scadenza: '2026-11-27',
        createdAt: '2026-01-27',
        ricorrente: false,
        frequenzaMesi: null,
      },
    ];

    // saldo: 1000, bloccato: -130, dilazionato al 2026-06-27: -150 (metà di 300)
    expect(computeDisponibileLibero(accounts, goals, new Date(2026, 5, 27))).toBeCloseTo(
      720,
      5
    );
  });

  it('libera dal riservato la spesa già collegata a un obiettivo bloccato', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    const goals: GoalForCalc[] = [
      {
        importoTarget: 400,
        modalita: 'bloccato',
        stato: 'aperto',
        scadenza: null,
        createdAt: '2026-01-01',
        ricorrente: false,
        frequenzaMesi: null,
        specoCollegato: 50,
      },
    ];

    // saldo 1000, riservato 400-50=350 => 650
    expect(computeDisponibileLibero(accounts, goals, new Date(2026, 5, 1))).toBe(650);
  });

  it('sottrae riserva del versamento e dei debiti: saldo 1000, versamento 777, debiti 0 dà 223', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 777, 0)).toBe(223);
  });

  it('con debiti 603 e versamento 777 su 1000 dà -380', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 777, 603)).toBe(-380);
  });

  it('sottrae riservaPiva: saldo 1000, quote in sospeso 82 dà 918', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 0, 0, 82)).toBe(918);
  });

  it('sottrae riservaRientri: saldo 1000, da spostare 100 dà 900', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 0, 0, 0, 100)).toBe(900);
  });

  it('con riservaRientri 0 il risultato non cambia', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 777, 0, 82, 0)).toBe(
      computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 777, 0, 82)
    );
  });

  it('i parametri omessi valgono 0', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1))).toBe(1000);
  });

  it('toglie la riserva delle spese fisse', () => {
    const accounts: AccountBalance[] = [{ saldoAttuale: 1000, contaInDisponibile: true }];
    expect(computeDisponibileLibero(accounts, [], new Date(2026, 5, 1), 0, 0, 0, 0, 10.99)).toBeCloseTo(989.01);
  });
});
