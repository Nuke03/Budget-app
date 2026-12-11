import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/x' }));
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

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
// Il modulo vero è provato altrove: qui il modulo manda il suo importo con un tocco.
const importoModulo = vi.hoisted(() => ({ valore: 0 }));
vi.mock('@/app/add/AddTransactionForm', () => ({
  AddTransactionForm: (p: { onSubmit: (x: unknown) => Promise<void> }) => (
    <button
      type="button"
      onClick={() =>
        void p.onSubmit({ tipo: 'expense', importo: importoModulo.valore, categoriaId: null, accountId: 'a', goalId: null, descrizione: 'Tidal' })
      }
    >
      salva-mock
    </button>
  ),
}));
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
vi.mock('@/lib/data/speseFisse', () => ({ getSpeseFisse: vi.fn(), getMovimentiDelleFisse: vi.fn() }));
vi.mock('@/app/spese-fisse/actions', () => ({ modificaSpesaFissaAzione: vi.fn().mockResolvedValue(undefined) }));

import HistoryPage from '@/app/history/page';
import { AnnullaProvider } from '@/app/AnnullaProvider';
import { getTransactions, modificaMovimento } from '@/lib/data/transactions';
import { getSpeseFisse, getMovimentiDelleFisse } from '@/lib/data/speseFisse';
import { modificaSpesaFissaAzione } from '@/app/spese-fisse/actions';

const riga = (id: string, extra: Record<string, unknown> = {}) => ({
  id, tipo: 'expense' as const, importo: 10.99, data: '2026-11-04', categoriaId: null, accountId: 'a',
  goalId: null, descrizione: 'Tidal', nota: null, createdAt: '', stima: false, ...extra,
});
const voce = (extra: Record<string, unknown> = {}) => ({
  id: 'v1', nome: 'Tidal', importo: 10.99, frequenzaMesi: 1, primoAddebito: '2026-10-04', giornoAddebito: 4, importiRate: null,
  accountId: 'a', categoriaId: null, stato: 'attiva', creataIl: '2026-10-01', fermataIl: null, modificataIl: '2026-10-01', ...extra,
});

function apri() {
  window.history.pushState({}, '', '/history');
  render(
    <AnnullaProvider>
      <HistoryPage />
    </AnnullaProvider>
  );
}

// Il salvataggio è davvero partito e finito (movimento scritto, modulo chiuso, lista riletta): solo allora "nessuna domanda" vale.
async function salvataggioFinito() {
  await waitFor(() => expect(modificaMovimento).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByText('salva-mock')).not.toBeInTheDocument());
  await waitFor(() => expect(vi.mocked(getTransactions).mock.calls.length).toBeGreaterThanOrEqual(2));
}

async function modificaERisparmia() {
  await waitFor(() => expect(screen.getByLabelText('Modifica transazione')).toBeInTheDocument());
  fireEvent.click(screen.getByLabelText('Modifica transazione'));
  fireEvent.click(screen.getByText('salva-mock'));
}

beforeEach(() => {
  vi.clearAllMocks();
  importoModulo.valore = 12.5;
  vi.mocked(getTransactions).mockResolvedValue([riga('tx1')]);
  vi.mocked(getSpeseFisse).mockResolvedValue([voce()] as never);
  vi.mocked(getMovimentiDelleFisse).mockResolvedValue({ tx1: { spesaFissaId: 'v1', data: '2026-11-04' } });
});

describe('Storico: spese fisse', () => {
  it('il movimento registrato da una spesa fissa porta il segno "fissa"; gli altri no', async () => {
    vi.mocked(getTransactions).mockResolvedValue([riga('tx1'), riga('tx2', { descrizione: 'Caffè' })]);
    apri();
    await waitFor(() => expect(screen.getByText('Caffè')).toBeInTheDocument());
    expect(screen.getAllByText('fissa')).toHaveLength(1);
  });

  it('se il registro non si legge lo Storico funziona lo stesso, senza segno', async () => {
    vi.mocked(getMovimentiDelleFisse).mockRejectedValue(new Error('giù'));
    apri();
    await waitFor(() => expect(screen.getByText('Tidal')).toBeInTheDocument());
    expect(screen.queryByText('fissa')).not.toBeInTheDocument();
  });

  it('importo cambiato: chiede se usarlo anche le prossime volte; Sì cambia l\'importo della voce', async () => {
    apri();
    await modificaERisparmia();
    expect(await screen.findByText('Usa 12,50 € anche le prossime volte?')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Sì'));
    await waitFor(() => expect(modificaSpesaFissaAzione).toHaveBeenCalledWith('v1', { importo: 12.5 }));
    await waitFor(() => expect(screen.queryByText(/anche le prossime volte/)).not.toBeInTheDocument());
  });

  it('No chiude la domanda senza toccare la voce', async () => {
    apri();
    await modificaERisparmia();
    await screen.findByText(/anche le prossime volte/);
    fireEvent.click(screen.getByText('No'));
    await waitFor(() => expect(screen.queryByText(/anche le prossime volte/)).not.toBeInTheDocument());
    expect(modificaSpesaFissaAzione).not.toHaveBeenCalled();
  });

  it('importo uguale a quello della voce: nessuna domanda', async () => {
    importoModulo.valore = 10.99;
    apri();
    await modificaERisparmia();
    await salvataggioFinito();
    expect(screen.queryByText(/anche le prossime volte/)).not.toBeInTheDocument();
    expect(modificaSpesaFissaAzione).not.toHaveBeenCalled();
  });

  it('voce ferma o sparita, o movimento senza voce: nessuna domanda', async () => {
    vi.mocked(getSpeseFisse).mockResolvedValue([voce({ stato: 'fermata', fermataIl: '2026-11-05' })] as never);
    apri();
    await modificaERisparmia();
    await salvataggioFinito();
    expect(screen.queryByText(/anche le prossime volte/)).not.toBeInTheDocument();
    expect(modificaSpesaFissaAzione).not.toHaveBeenCalled();
  });

  it('voce a rate: Sì cambia solo la rata di quella data', async () => {
    // rate ogni 6 mesi dal 15 gennaio: il movimento del 15 luglio è la rata 1 (120)
    vi.mocked(getTransactions).mockResolvedValue([riga('tx1', { data: '2026-07-15', importo: 120 })]);
    vi.mocked(getSpeseFisse).mockResolvedValue([
      voce({ nome: 'Assicurazione', importo: 100, frequenzaMesi: 6, primoAddebito: '2026-01-15', giornoAddebito: 15, importiRate: [100, 120] }),
    ] as never);
    vi.mocked(getMovimentiDelleFisse).mockResolvedValue({ tx1: { spesaFissaId: 'v1', data: '2026-07-15' } });
    importoModulo.valore = 130;
    apri();
    await modificaERisparmia();
    await screen.findByText('Usa 130 € anche le prossime volte?');
    fireEvent.click(screen.getByText('Sì'));
    await waitFor(() =>
      expect(modificaSpesaFissaAzione).toHaveBeenCalledWith('v1', { importiRate: [100, 130], importo: 100 })
    );
  });

  it('voce a rate: nuovo importo uguale a quello di quella rata, nessuna domanda', async () => {
    vi.mocked(getTransactions).mockResolvedValue([riga('tx1', { data: '2026-07-15', importo: 100 })]);
    vi.mocked(getSpeseFisse).mockResolvedValue([
      voce({ nome: 'Assicurazione', importo: 100, frequenzaMesi: 6, primoAddebito: '2026-01-15', giornoAddebito: 15, importiRate: [100, 120] }),
    ] as never);
    vi.mocked(getMovimentiDelleFisse).mockResolvedValue({ tx1: { spesaFissaId: 'v1', data: '2026-07-15' } });
    importoModulo.valore = 120;
    apri();
    await modificaERisparmia();
    await salvataggioFinito();
    expect(screen.queryByText(/anche le prossime volte/)).not.toBeInTheDocument();
    expect(modificaSpesaFissaAzione).not.toHaveBeenCalled();
  });

  it('se Sì non riesce lo dice e la domanda resta', async () => {
    vi.mocked(modificaSpesaFissaAzione).mockRejectedValueOnce(new Error('no'));
    apri();
    await modificaERisparmia();
    await screen.findByText(/anche le prossime volte/);
    fireEvent.click(screen.getByText('Sì'));
    expect(await screen.findByText('Non è riuscito. Riprova.')).toBeInTheDocument();
    expect(screen.getByText(/anche le prossime volte/)).toBeInTheDocument();
  });
});
