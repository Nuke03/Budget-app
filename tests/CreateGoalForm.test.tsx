import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CreateGoalForm } from '@/app/goals/CreateGoalForm';

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({}),
}));

vi.mock('@/lib/data/transactions', () => ({
  getRecentTransactionAmounts: vi.fn().mockResolvedValue([]),
}));

describe('CreateGoalForm', () => {
  it('richiede una scadenza quando la modalità è dilazionato', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Regalo anniversario' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Modalità'), { target: { value: 'dilazionato' } });

    expect(screen.getByText('Crea cassetto')).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Scadenza'), { target: { value: '2026-11-27' } });

    expect(screen.getByText('Crea cassetto')).toBeEnabled();
  });

  it('non richiede scadenza quando la modalità è bloccato', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Telepass' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '130' } });

    expect(screen.getByText('Crea cassetto')).toBeEnabled();
  });

  it('invia frequenzaMesi corretta in base al preset selezionato', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Tidal' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '10' } });
    fireEvent.click(screen.getByLabelText('Ricorrente'));
    fireEvent.change(screen.getByLabelText('Scadenza'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('Frequenza'), { target: { value: '3' } });

    fireEvent.click(screen.getByText('Crea cassetto'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ ricorrente: true, frequenzaMesi: 3 })
    );
  });

  it('richiede una scadenza per un ricorrente anche se bloccato (serve per calcolare il ciclo)', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Tidal' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '10' } });
    fireEvent.click(screen.getByLabelText('Ricorrente'));

    expect(screen.getByText('Crea cassetto')).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Scadenza'), { target: { value: '2026-01-01' } });

    expect(screen.getByText('Crea cassetto')).toBeEnabled();
  });

  it('mostra il pannello di suggerimento quando si seleziona una categoria', async () => {
    const categories = [
      { id: 'cat-1', nome: 'Bollette luce', tipo: 'expense' as const, colore: null, archiviata: false, ruolo: null },
    ];
    render(<CreateGoalForm categories={categories} onSubmit={vi.fn()} />);

    expect(screen.queryByLabelText('Quante spese passate')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'cat-1' } });

    expect(await screen.findByLabelText('Quante spese passate')).toBeInTheDocument();
  });

  it('precompila i campi con i valori iniziali e usa l\'etichetta di modifica', () => {
    render(
      <CreateGoalForm
        categories={[]}
        initial={{
          nome: 'Telepass',
          importoTarget: 130,
          modalita: 'bloccato',
          scadenza: null,
          categoriaId: null,
          ricorrente: false,
          frequenzaMesi: null,
        }}
        submitLabel="Salva modifiche"
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Nome')).toHaveValue('Telepass');
    expect(screen.getByLabelText('Importo target')).toHaveValue(130);
    expect(screen.getByText('Salva modifiche')).toBeInTheDocument();
  });

  it('mostra un pulsante Annulla solo se viene passato onCancel, e lo chiama al click', () => {
    const onCancel = vi.fn();
    render(<CreateGoalForm categories={[]} onCancel={onCancel} onSubmit={vi.fn()} />);

    fireEvent.click(screen.getByText('Annulla'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('"Dove li tieni": con un conto risparmio si sceglie, e va nel cassetto', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} conti={[{ id: 'tr', nome: 'Trade Republic' }]} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Tagliando' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Dove li tieni'), { target: { value: 'tr' } });
    fireEvent.click(screen.getByText('Crea cassetto'));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ nome: 'Tagliando', accountId: 'tr' });
  });

  it('"Dove li tieni": di partenza sul conto di tutti i giorni', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} conti={[{ id: 'tr', nome: 'Trade Republic' }]} onSubmit={onSubmit} />);
    expect(screen.getByLabelText('Dove li tieni')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Regalo' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '50' } });
    fireEvent.click(screen.getByText('Crea cassetto'));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ accountId: null });
  });

  it('"Dove li tieni": in modifica parte dal conto del cassetto', () => {
    render(
      <CreateGoalForm
        categories={[]}
        conti={[{ id: 'tr', nome: 'Trade Republic' }]}
        initial={{ nome: 'Tagliando', importoTarget: 250, modalita: 'dilazionato', scadenza: '2027-09-14', categoriaId: null, ricorrente: false, frequenzaMesi: null, accountId: 'tr' }}
        onSubmit={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Dove li tieni')).toHaveValue('tr');
  });

  it('senza conti risparmio la domanda non c è e il cassetto non cambia conto', () => {
    const onSubmit = vi.fn();
    render(<CreateGoalForm categories={[]} onSubmit={onSubmit} />);
    expect(screen.queryByLabelText('Dove li tieni')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Telepass' } });
    fireEvent.change(screen.getByLabelText('Importo target'), { target: { value: '130' } });
    fireEvent.click(screen.getByText('Crea cassetto'));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('accountId');
  });
});
