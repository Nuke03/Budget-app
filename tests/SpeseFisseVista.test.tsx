// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { assertNessunaParolaVietata } from './helpers/paroleVietate';
import type { SpesaFissa } from '@/lib/calculations/speseFisse';

const ferma = vi.fn<(id: string) => Promise<void>>(async () => {});
const modifica = vi.fn<(id: string, input: unknown) => Promise<void>>(async () => {});
vi.mock('@/app/spese-fisse/actions', () => ({
  creaSpesaFissaAzione: vi.fn(async () => {}),
  modificaSpesaFissaAzione: (id: string, input: unknown) => modifica(id, input),
  fermaSpesaFissaAzione: (id: string) => ferma(id),
}));

import { SpeseFisseVista } from '@/app/spese-fisse/SpeseFisseVista';

const OGGI = '2026-12-11';
const base: SpesaFissa = {
  id: 'v1',
  nome: 'Tidal',
  importo: 11,
  frequenzaMesi: 1,
  primoAddebito: '2026-12-20',
  giornoAddebito: 20,
  importiRate: null,
  accountId: 'c1',
  categoriaId: null,
  stato: 'attiva',
  creataIl: '2026-11-01',
  fermataIl: null,
  modificataIl: '2026-11-01',
};
const iliad: SpesaFissa = { ...base, id: 'v2', nome: 'Iliad', importo: 5, giornoAddebito: 3, primoAddebito: '2026-12-03' };
const conti = [{ id: 'c1', nome: 'Conto principale', contaInDisponibile: true }];
const categorie = [{ id: 'cat-abb', nome: 'Abbonamenti' }];

function monta(voci: SpesaFissa[], apriNuova = false) {
  return render(<SpeseFisseVista voci={voci} conti={conti} categorie={categorie} oggi={OGGI} apriNuova={apriNuova} />);
}

beforeEach(() => {
  ferma.mockClear();
  modifica.mockClear();
});
afterEach(cleanup);

describe('SpeseFisseVista', () => {
  it('vuota: suggerisce di chiudere il cassetto e scriverlo qui', () => {
    const { container } = monta([]);
    expect(screen.getByText('Hai un cassetto per un abbonamento? Chiudilo e scrivilo qui.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aggiungi una spesa fissa' })).toBeInTheDocument();
    expect(screen.queryByText(/al mese/)).not.toBeInTheDocument();
    assertNessunaParolaVietata(container);
  });

  it('voce a rate: accanto al prossimo addebito va la rata di quel giorno', () => {
    const assic: SpesaFissa = { ...base, id: 'v3', nome: 'Assicurazione', importo: 230, frequenzaMesi: 6, primoAddebito: '2026-09-15', giornoAddebito: 15, importiRate: [230, 210] };
    monta([assic]);
    const riga = screen.getByText('Assicurazione').closest('li') as HTMLElement;
    // prima rata 230 a settembre, la prossima è marzo: 210
    expect(within(riga).getByText(/210/)).toBeInTheDocument();
    expect(within(riga).queryByText(/230/)).not.toBeInTheDocument();
  });

  it('con voci: prossimo addebito, riepilogo e riga didattica', () => {
    const { container } = monta([base, iliad]);
    // Tidal 11 x 12 = 132, Iliad 5 x 12 = 60: 192 l'anno, 16 al mese
    expect(screen.getByText('16 € al mese, 192 € l\'anno')).toBeInTheDocument();
    expect(screen.getByText('Tidal costa 132 € l\'anno.')).toBeInTheDocument();
    const tidal = screen.getByText('Tidal').closest('li') as HTMLElement;
    expect(within(tidal).getByText(/20 dicembre 2026/)).toBeInTheDocument();
    const i = screen.getByText('Iliad').closest('li') as HTMLElement;
    expect(within(i).getByText(/3 gennaio 2027/)).toBeInTheDocument();
    assertNessunaParolaVietata(container);
  });

  it('voce a rate: dice ogni quanto e conta le rate nell anno', () => {
    const assicurazione: SpesaFissa = {
      ...base,
      id: 'v3',
      nome: 'Assicurazione',
      importo: 230,
      frequenzaMesi: 6,
      primoAddebito: '2027-03-15',
      giornoAddebito: 15,
      importiRate: [230, 190],
    };
    monta([assicurazione]);
    expect(screen.getByText('35 € al mese, 420 € l\'anno')).toBeInTheDocument();
    expect(screen.getByText('Assicurazione costa 420 € l\'anno.')).toBeInTheDocument();
    expect(screen.getByText(/ogni 6 mesi/)).toBeInTheDocument();
  });

  it('non mostra le voci già fermate', () => {
    monta([base, { ...iliad, stato: 'fermata', fermataIl: '2026-12-01' }]);
    expect(screen.queryByText('Iliad')).not.toBeInTheDocument();
    expect(screen.getByText('11 € al mese, 132 € l\'anno')).toBeInTheDocument();
  });

  it('Ferma chiede conferma e poi chiama l azione', async () => {
    monta([base]);
    fireEvent.click(screen.getByRole('button', { name: 'Ferma Tidal' }));
    const dialogo = screen.getByRole('dialog', { name: /Fermare Tidal/ });
    expect(ferma).not.toHaveBeenCalled();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Ferma' }));
    await waitFor(() => expect(ferma).toHaveBeenCalledWith('v1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Lascia stare non ferma niente', () => {
    monta([base]);
    fireEvent.click(screen.getByRole('button', { name: 'Ferma Tidal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lascia stare' }));
    expect(ferma).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('se Ferma non riesce lo dice', async () => {
    ferma.mockRejectedValueOnce(new Error('db'));
    monta([base]);
    fireEvent.click(screen.getByRole('button', { name: 'Ferma Tidal' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ferma' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Non sono riuscito'));
  });

  it('Modifica apre il foglio con la voce e salva', async () => {
    monta([base]);
    fireEvent.click(screen.getByRole('button', { name: 'Modifica Tidal' }));
    const dialogo = screen.getByRole('dialog', { name: 'Modifica la spesa fissa' });
    fireEvent.change(within(dialogo).getByLabelText('Importo'), { target: { value: '12,40' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(modifica).toHaveBeenCalledWith('v1', { importo: 12.4 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Aggiungi apre il foglio nuovo', () => {
    monta([base]);
    fireEvent.click(screen.getByRole('button', { name: 'Aggiungi una spesa fissa' }));
    expect(screen.getByRole('dialog', { name: 'Aggiungi una spesa fissa' })).toBeInTheDocument();
  });

  it('con ?nuova=1 il foglio si apre da solo', () => {
    monta([], true);
    expect(screen.getByRole('dialog', { name: 'Aggiungi una spesa fissa' })).toBeInTheDocument();
  });
});
