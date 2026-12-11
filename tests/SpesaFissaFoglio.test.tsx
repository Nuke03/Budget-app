// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { assertNessunaParolaVietata } from './helpers/paroleVietate';
import type { SpesaFissa } from '@/lib/calculations/speseFisse';

const crea = vi.fn(async (_input?: unknown) => {});
const modifica = vi.fn(async (_id?: string, _input?: unknown) => {});
vi.mock('@/app/spese-fisse/actions', () => ({
  creaSpesaFissaAzione: (input: unknown) => crea(input),
  modificaSpesaFissaAzione: (id: string, input: unknown) => modifica(id, input),
  fermaSpesaFissaAzione: vi.fn(),
}));

import { SpesaFissaFoglio } from '@/app/spese-fisse/SpesaFissaFoglio';

const conti = [
  { id: 'c-risp', nome: 'Risparmio', contaInDisponibile: false },
  { id: 'c-main', nome: 'Conto principale', contaInDisponibile: true },
];
const categorie = [
  { id: 'cat-casa', nome: 'Casa' },
  { id: 'cat-abb', nome: 'Abbonamenti' },
];
const OGGI = '2026-12-11';

function monta(over: Partial<React.ComponentProps<typeof SpesaFissaFoglio>> = {}) {
  const onSalvato = vi.fn();
  const r = render(<SpesaFissaFoglio conti={conti} categorie={categorie} oggi={OGGI} onSalvato={onSalvato} {...over} />);
  return { onSalvato, ...r };
}

const scrivi = (etichetta: string, valore: string) =>
  fireEvent.change(screen.getByLabelText(etichetta), { target: { value: valore } });
const salva = () => fireEvent.click(screen.getByRole('button', { name: 'Salva' }));

beforeEach(() => {
  crea.mockClear();
  modifica.mockClear();
});
afterEach(cleanup);

describe('SpesaFissaFoglio, creazione', () => {
  it('caso Tidal: nome, importo e giorno; il resto è proposto', async () => {
    const { onSalvato, container } = monta();
    assertNessunaParolaVietata(container);
    // proposti: ogni mese, conto principale, categoria Abbonamenti
    expect(screen.getByRole('radio', { name: 'Ogni mese' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Conto')).toHaveValue('c-main');
    expect(screen.getByLabelText('Categoria')).toHaveValue('cat-abb');
    // niente campi in più di una spesa normale (nome, importo, conto, categoria) oltre al giorno
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.queryByLabelText('Data del prossimo addebito')).not.toBeInTheDocument();

    scrivi('Nome', '  Tidal ');
    scrivi('Importo', '10,99');
    scrivi('Giorno del mese', '5');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).toHaveBeenCalledWith({
      nome: 'Tidal',
      importo: 10.99,
      frequenzaMesi: 1,
      primoAddebito: '2027-01-05',
      giornoAddebito: 5,
      importiRate: null,
      accountId: 'c-main',
      categoriaId: 'cat-abb',
    });
  });

  it('senza una categoria Abbonamenti parte senza categoria', () => {
    monta({ categorie: [{ id: 'cat-casa', nome: 'Casa' }] });
    expect(screen.getByLabelText('Categoria')).toHaveValue('');
  });

  it('frequenza 6 mesi: la data del prossimo addebito e due rate, proposte uguali all importo', async () => {
    const { onSalvato } = monta();
    scrivi('Nome', 'Assicurazione');
    scrivi('Importo', '230');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    expect(screen.queryByLabelText('Giorno del mese')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Data del prossimo addebito')).toBeInTheDocument();
    expect(screen.getByLabelText('1ª rata')).toHaveValue('230');
    expect(screen.getByLabelText('2ª rata')).toHaveValue('230');
    expect(screen.queryByLabelText('3ª rata')).not.toBeInTheDocument();
    scrivi('Data del prossimo addebito', '2027-03-15');
    scrivi('2ª rata', '190');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).toHaveBeenCalledWith(
      expect.objectContaining({
        importo: 230,
        frequenzaMesi: 6,
        primoAddebito: '2027-03-15',
        giornoAddebito: 15,
        importiRate: [230, 190],
      }),
    );
  });

  it('rate tutte uguali all importo: si salva senza rate', async () => {
    const { onSalvato } = monta();
    scrivi('Nome', 'Canone');
    scrivi('Importo', '30');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 3 mesi' }));
    expect(screen.getAllByLabelText(/ rata$/)).toHaveLength(4);
    scrivi('Data del prossimo addebito', '2027-01-31');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).toHaveBeenCalledWith(expect.objectContaining({ importiRate: null, giornoAddebito: 31 }));
  });

  it('le rate non toccate seguono l importo', () => {
    monta();
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    scrivi('Importo', '50');
    expect(screen.getByLabelText('1ª rata')).toHaveValue('50');
    scrivi('2ª rata', '40');
    scrivi('Importo', '60');
    expect(screen.getByLabelText('1ª rata')).toHaveValue('60');
    expect(screen.getByLabelText('2ª rata')).toHaveValue('40');
  });

  it('ogni anno: una sola cifra, niente rate', () => {
    monta();
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni anno' }));
    expect(screen.getByLabelText('Data del prossimo addebito')).toBeInTheDocument();
    expect(screen.queryByLabelText(/ rata$/)).not.toBeInTheDocument();
  });

  it('data nel passato: messaggio chiaro, nessuna chiamata', () => {
    monta();
    scrivi('Nome', 'Assicurazione');
    scrivi('Importo', '230');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    scrivi('Data del prossimo addebito', '2026-12-01');
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('deve essere dopo oggi');
    expect(crea).not.toHaveBeenCalled();
  });

  it('oggi non vale: il prossimo addebito è dopo', () => {
    monta();
    scrivi('Nome', 'Assicurazione');
    scrivi('Importo', '230');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    scrivi('Data del prossimo addebito', OGGI);
    salva();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(crea).not.toHaveBeenCalled();
  });

  it('data mancante: messaggio chiaro', () => {
    monta();
    scrivi('Nome', 'Assicurazione');
    scrivi('Importo', '230');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('Scegli la data');
    expect(crea).not.toHaveBeenCalled();
  });

  it.each(['', 'abc', '0', '-5', '1.000.000.000', '10,999,1'])('importo "%s" non valido: messaggio, nessuna chiamata', (valore) => {
    monta();
    scrivi('Nome', 'Tidal');
    scrivi('Importo', valore);
    scrivi('Giorno del mese', '5');
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('importo');
    expect(crea).not.toHaveBeenCalled();
  });

  it('una rata non valida: messaggio, nessuna chiamata', () => {
    monta();
    scrivi('Nome', 'Assicurazione');
    scrivi('Importo', '230');
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    scrivi('Data del prossimo addebito', '2027-03-15');
    scrivi('2ª rata', 'boh');
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('2ª rata');
    expect(crea).not.toHaveBeenCalled();
  });

  it('nome vuoto: messaggio, nessuna chiamata', () => {
    monta();
    scrivi('Importo', '10');
    scrivi('Giorno del mese', '5');
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('nome');
    expect(crea).not.toHaveBeenCalled();
  });

  it.each(['', '0', '32', '5,5', 'x'])('giorno "%s" non valido: messaggio, nessuna chiamata', (giorno) => {
    monta();
    scrivi('Nome', 'Tidal');
    scrivi('Importo', '10');
    scrivi('Giorno del mese', giorno);
    salva();
    expect(screen.getByRole('alert')).toHaveTextContent('giorno');
    expect(crea).not.toHaveBeenCalled();
  });

  it('se il salvataggio fallisce lo dice e non chiude', async () => {
    crea.mockRejectedValueOnce(new Error('db'));
    const { onSalvato } = monta();
    scrivi('Nome', 'Tidal');
    scrivi('Importo', '10');
    scrivi('Giorno del mese', '5');
    salva();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Non sono riuscito a salvare'));
    expect(onSalvato).not.toHaveBeenCalled();
  });

  it('senza conti si salva senza conto', async () => {
    const { onSalvato } = monta({ conti: [] });
    scrivi('Nome', 'Tidal');
    scrivi('Importo', '10');
    scrivi('Giorno del mese', '5');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).toHaveBeenCalledWith(expect.objectContaining({ accountId: null }));
  });
});

const tidal: SpesaFissa = {
  id: 'v1',
  nome: 'Tidal',
  importo: 10.99,
  frequenzaMesi: 1,
  primoAddebito: '2026-12-20',
  giornoAddebito: 20,
  importiRate: null,
  accountId: 'c-main',
  categoriaId: 'cat-abb',
  stato: 'attiva',
  creataIl: '2026-11-01',
  fermataIl: null,
  modificataIl: '2026-11-01',
};
const assicurazione: SpesaFissa = {
  ...tidal,
  id: 'v2',
  nome: 'Assicurazione',
  importo: 230,
  frequenzaMesi: 6,
  primoAddebito: '2026-09-15',
  giornoAddebito: 15,
  importiRate: [230, 190],
  accountId: 'c-risp',
  categoriaId: null,
};

describe('SpesaFissaFoglio, modifica', () => {
  it('parte dai valori della voce e salva con la modifica', async () => {
    const { onSalvato } = monta({ voce: tidal });
    expect(screen.getByLabelText('Nome')).toHaveValue('Tidal');
    expect(screen.getByLabelText('Importo')).toHaveValue('10,99');
    expect(screen.getByLabelText('Giorno del mese')).toHaveValue('20');
    expect(screen.getByLabelText('Categoria')).toHaveValue('cat-abb');
    scrivi('Importo', '12,40');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).not.toHaveBeenCalled();
    expect(modifica).toHaveBeenCalledWith(
      'v1',
      expect.objectContaining({ importo: 12.4, giornoAddebito: 20, primoAddebito: '2026-12-20', frequenzaMesi: 1 }),
    );
  });

  it('voce a rate: la data è il prossimo addebito e la prima rata è quella in arrivo', async () => {
    // 15 settembre 2026 era la rata 1 (230); il prossimo addebito è il 15 marzo 2027, rata 2 (190)
    const { onSalvato } = monta({ voce: assicurazione });
    expect(screen.getByLabelText('Data del prossimo addebito')).toHaveValue('2027-03-15');
    expect(screen.getByLabelText('1ª rata')).toHaveValue('190');
    expect(screen.getByLabelText('2ª rata')).toHaveValue('230');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith(
      'v2',
      expect.objectContaining({ importo: 190, importiRate: [190, 230], primoAddebito: '2027-03-15', giornoAddebito: 15 }),
    );
  });
});
