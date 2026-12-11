import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/x' }));
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}));
const fail = vi.hoisted(() => (e: unknown) => {
  throw e;
});
vi.mock('@/lib/useThrowToBoundary', () => ({ useThrowToBoundary: () => fail }));
vi.mock('@/lib/calculations/filterTransactionsByPeriodo', async (orig) => {
  const m = await orig<typeof import('@/lib/calculations/filterTransactionsByPeriodo')>();
  return { ...m, filterTransactionsByPeriodo: (t: unknown[]) => t };
});
vi.mock('@/app/history/HistoryChartCard', () => ({ HistoryChartCard: () => null }));
vi.mock('@/app/add/AddTransactionForm', () => ({ AddTransactionForm: () => <div>form-modifica</div> }));
vi.mock('@/lib/data/categories', () => ({ getCategories: async () => [] }));
vi.mock('@/lib/data/accounts', () => ({
  getAccounts: async () => [{ id: 'a', nome: 'A', saldoAttuale: 100, contaInDisponibile: true, targetSaldo: null }],
  getContiArchiviati: async () => [],
  updateAccountBalance: vi.fn(),
}));
vi.mock('@/lib/data/goals', () => ({ getOpenGoals: async () => [], createGoal: vi.fn() }));
vi.mock('@/lib/data/transactions', () => ({
  modificaMovimento: vi.fn().mockResolvedValue(undefined),
  eliminaMovimento: vi.fn().mockResolvedValue(undefined),
  getTransactions: vi.fn(),
}));
vi.mock('@/lib/data/households', () => ({ getMyHousehold: async () => null }));
vi.mock('@/lib/data/transfers', () => ({ getTransfers: async () => [] }));
vi.mock('@/lib/data/pivaSettings', () => ({ getPivaSettings: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/data/piva', () => ({ getAccantonamenti: vi.fn(), annullaAccantonamento: vi.fn() }));

import HistoryPage from '@/app/history/page';
import { AnnullaProvider } from '@/app/AnnullaProvider';
import { getTransactions } from '@/lib/data/transactions';

const riga = (id: string) => ({
  id, tipo: 'expense' as const, importo: 10.99, data: '2026-11-04', categoriaId: null, accountId: 'a',
  goalId: null, descrizione: 'Tidal', nota: null, createdAt: '', stima: false,
});

beforeEach(() => {
  vi.mocked(getTransactions).mockResolvedValue([riga('tx1')]);
});

function apri(query: string) {
  window.history.pushState({}, '', `/history${query}`);
  render(
    <AnnullaProvider>
      <HistoryPage />
    </AnnullaProvider>
  );
}

describe('Storico: ?modifica=<id>', () => {
  it('apre la modifica del movimento indicato', async () => {
    apri('?modifica=tx1');
    await waitFor(() => expect(screen.getByText('form-modifica')).toBeInTheDocument());
    expect(screen.getByText('Modifica transazione')).toBeInTheDocument();
  });

  it('con un id che non c è non apre niente', async () => {
    apri('?modifica=zzz');
    await waitFor(() => expect(screen.getByText('Tidal')).toBeInTheDocument());
    expect(screen.queryByText('form-modifica')).not.toBeInTheDocument();
  });

  it('senza parametro non apre niente', async () => {
    apri('');
    await waitFor(() => expect(screen.getByText('Tidal')).toBeInTheDocument());
    expect(screen.queryByText('form-modifica')).not.toBeInTheDocument();
  });
});
