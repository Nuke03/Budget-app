import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ScalaCreditoForm } from '@/app/casa/ScalaCreditoForm';

const { recordTransfer } = vi.hoisted(() => ({ recordTransfer: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/data/transfers', async (orig) => ({ ...(await orig<object>()), recordTransfer }));

const parti = [
  { mese: '2026-12-01', importo: 13, resta: 0 },
  { mese: '2027-01-01', importo: 92.05, resta: 907.95 },
];

describe('ScalaCreditoForm', () => {
  beforeEach(() => recordTransfer.mockReset().mockResolvedValue('id'));
  const monta = () => {
    const onDone = vi.fn();
    render(<ScalaCreditoForm householdId="h1" meUserId="u1" parti={parti} onDone={onDone} onClose={vi.fn()} />);
    return onDone;
  };

  it('dice cosa cambia per ogni mese', () => {
    monta();
    expect(screen.getByText(/dicembre/)).toHaveTextContent('13 € su dicembre: la quota è coperta.');
    expect(screen.getByText(/gennaio/)).toHaveTextContent('92,05 € su gennaio: restano da versare 907,95 €.');
  });

  it('registra una riga per mese, senza toccare i conti', async () => {
    const onDone = monta();
    fireEvent.click(screen.getByRole('button', { name: 'Scala 105,05 €' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(recordTransfer.mock.calls.map((c) => c[1])).toEqual(
      parti.map((p) => expect.objectContaining({
        householdId: 'h1', causale: 'rimborso', importo: p.importo, meseCompetenza: p.mese, beneficiarioUserId: 'u1', soloRegistrazione: true,
      }))
    );
  });

  it('se il secondo mese non si salva, riprova solo quello', async () => {
    recordTransfer.mockResolvedValueOnce('a').mockRejectedValueOnce(new Error('rete')).mockResolvedValueOnce('b');
    const onDone = monta();
    const bottone = screen.getByRole('button', { name: 'Scala 105,05 €' });
    fireEvent.click(bottone);
    await screen.findByRole('alert');
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Scala/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(recordTransfer.mock.calls.map((c) => c[1].meseCompetenza)).toEqual(['2026-12-01', '2027-01-01', '2027-01-01']);
  });
});
