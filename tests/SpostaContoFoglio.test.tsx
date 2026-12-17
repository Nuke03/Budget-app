import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { assertNessunaParolaVietata } from './helpers/paroleVietate';

const spostaSulContoMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/data/spostamenti', () => ({ spostaSulConto: spostaSulContoMock }));
vi.mock('@/lib/calculations/casa/oggi', () => ({ oggiRomaISO: () => '2027-01-05' }));

import { SpostaContoFoglio } from '@/app/sposta/SpostaContoFoglio';
import type { SpostaConto } from '@/lib/calculations/spostaSulConto';
import type { Account } from '@/lib/types';

const conto = (id: string, nome: string, extra: Partial<Account> = {}): Account => ({
  id,
  nome,
  saldoAttuale: 100,
  contaInDisponibile: true,
  targetSaldo: null,
  archiviato: false,
  ...extra,
});
const conti = [conto('cor', 'Crédit Agricole'), conto('com', 'Conto comune'), conto('tr', 'Trade Republic', { contaInDisponibile: false })];
const gruppo: SpostaConto = {
  accountId: 'tr',
  nomeConto: 'Trade Republic',
  totale: 87.96,
  voci: [
    { tipo: 'fissa', id: 'ass', nome: 'Assicurazione auto', importo: 40.18, entro: '2027-06-12' },
    { tipo: 'cassetto', id: 'bol', nome: 'Bollo auto', importo: 13.33, entro: '2027-08-31' },
    { tipo: 'cassetto', id: 'tag', nome: 'Tagliando', importo: 27.78, entro: '2027-09-14' },
    { tipo: 'cassetto', id: 'rev', nome: 'Revisione auto', importo: 6.67, entro: '2027-12-01' },
  ],
};

function apri() {
  const onFatto = vi.fn();
  const onClose = vi.fn();
  const r = render(<SpostaContoFoglio conti={conti} gruppo={gruppo} daAccountId="cor" onFatto={onFatto} onClose={onClose} />);
  return { onFatto, onClose, ...r };
}

beforeEach(() => {
  spostaSulContoMock.mockReset();
  spostaSulContoMock.mockResolvedValue(4);
});

describe('SpostaContoFoglio', () => {
  it('dice quanto spostare, dove e per cosa', () => {
    const { container } = apri();
    expect(screen.getByText('Fai un bonifico di 87,96 € verso Trade Republic, poi conferma qui.')).toBeInTheDocument();
    for (const nome of ['Assicurazione auto', 'Bollo auto', 'Tagliando', 'Revisione auto']) expect(screen.getByText(nome)).toBeInTheDocument();
    expect(screen.getByLabelText('Importo')).toHaveValue('87,96');
    assertNessunaParolaVietata(container);
  });

  it('"Fatto, li ho spostati" scrive un bonifico diviso fra le voci', async () => {
    const { onFatto } = apri();
    fireEvent.click(screen.getByRole('button', { name: 'Fatto, li ho spostati' }));
    await waitFor(() => expect(onFatto).toHaveBeenCalled());
    expect(spostaSulContoMock).toHaveBeenCalledWith({}, {
      daAccountId: 'cor',
      aAccountId: 'tr',
      data: '2027-01-05',
      voci: gruppo.voci,
    });
  });

  it('se sposti meno copre prima le voci più vicine', async () => {
    const { onFatto } = apri();
    fireEvent.change(screen.getByLabelText('Importo'), { target: { value: '50' } });
    expect(screen.getByText('Con meno di 87,96 € copro prima le cose più vicine: il resto te lo chiedo dopo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fatto, li ho spostati' }));
    await waitFor(() => expect(onFatto).toHaveBeenCalled());
    expect(spostaSulContoMock.mock.calls[0][1].voci.map((v: { id: string; importo: number }) => [v.id, v.importo])).toEqual([
      ['ass', 40.18],
      ['bol', 9.82],
    ]);
  });

  it('più del totale non si può', () => {
    apri();
    fireEvent.change(screen.getByLabelText('Importo'), { target: { value: '100' } });
    expect(screen.getByText('Qui al massimo 87,96 €. Il resto spostalo con "Sposta tra i tuoi conti".')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fatto, li ho spostati' })).toBeDisabled();
  });

  it('il conto di arrivo non è fra quelli di partenza', () => {
    apri();
    const da = screen.getByRole('radiogroup', { name: 'Da' });
    expect(da.textContent).not.toContain('Trade Republic');
  });

  it('se la scrittura non riesce lo dice e non chiude', async () => {
    spostaSulContoMock.mockRejectedValue(new Error('giù'));
    const { onFatto } = apri();
    fireEvent.click(screen.getByRole('button', { name: 'Fatto, li ho spostati' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Non sono riuscito a spostarli. Riprova tra poco.');
    expect(onFatto).not.toHaveBeenCalled();
  });
});
