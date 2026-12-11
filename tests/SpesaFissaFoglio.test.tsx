// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { assertNessunaParolaVietata } from './helpers/paroleVietate';
import type { SpesaFissa } from '@/lib/calculations/speseFisse';

const crea = vi.fn<(input: unknown) => Promise<void>>(async () => {});
const modifica = vi.fn<(id: string, input: unknown) => Promise<void>>(async () => {});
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
  it('parte dai valori della voce; senza cambiare niente chiude senza scrivere', () => {
    const { onSalvato } = monta({ voce: tidal });
    expect(screen.getByLabelText('Nome')).toHaveValue('Tidal');
    expect(screen.getByLabelText('Importo')).toHaveValue('10,99');
    expect(screen.getByLabelText('Giorno del mese')).toHaveValue('20');
    expect(screen.getByLabelText('Categoria')).toHaveValue('cat-abb');
    salva();
    expect(onSalvato).toHaveBeenCalled();
    expect(modifica).not.toHaveBeenCalled();
  });

  it('cambia solo l importo: manda solo l importo', async () => {
    const { onSalvato } = monta({ voce: tidal });
    scrivi('Importo', '12,40');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(crea).not.toHaveBeenCalled();
    expect(modifica).toHaveBeenCalledWith('v1', { importo: 12.4 });
  });

  it('cambia solo il nome: manda solo il nome', async () => {
    const { onSalvato } = monta({ voce: tidal });
    scrivi('Nome', ' Tidal HiFi ');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', { nome: 'Tidal HiFi' });
  });

  it('cambia il giorno: manda il nuovo programma', async () => {
    const { onSalvato } = monta({ voce: tidal });
    scrivi('Giorno del mese', '5');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', {
      frequenzaMesi: 1,
      primoAddebito: '2027-01-05',
      giornoAddebito: 5,
      importo: 10.99,
      importiRate: null,
    });
  });

  it('cambia il conto e la categoria: li manda, e solo quelli', async () => {
    const { onSalvato } = monta({ voce: tidal });
    fireEvent.change(screen.getByLabelText('Conto'), { target: { value: 'c-risp' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: '' } });
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', { accountId: 'c-risp', categoriaId: null });
  });

  it('conto archiviato: se ne vede il nome e, se non lo cambi, non si manda', async () => {
    const archiviata = { ...tidal, accountId: 'c-vecchio' };
    const { onSalvato } = monta({ voce: archiviata, contiArchiviati: [{ id: 'c-vecchio', nome: 'Vecchia carta' }] });
    expect(screen.getByLabelText('Conto')).toHaveValue('c-vecchio');
    expect(screen.getByRole('option', { name: 'Vecchia carta (archiviato)' })).toBeInTheDocument();
    scrivi('Nome', 'Tidal HiFi');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    const [, patch] = modifica.mock.calls[0] as [string, Record<string, unknown>];
    expect(patch).toEqual({ nome: 'Tidal HiFi' });
    expect(patch).not.toHaveProperty('accountId');
  });

  it('conto archiviato cambiato a un altro: si manda il nuovo', async () => {
    const { onSalvato } = monta({ voce: { ...tidal, accountId: 'c-vecchio' } });
    expect(screen.getByRole('option', { name: 'Conto archiviato' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Conto'), { target: { value: 'c-main' } });
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', { accountId: 'c-main' });
  });

  it('voce a rate: la data è il prossimo addebito e la prima rata è quella in arrivo', () => {
    // 15 settembre 2026 era la rata 1 (230); il prossimo addebito è il 15 marzo 2027, rata 2 (190)
    monta({ voce: assicurazione });
    expect(screen.getByLabelText('Data del prossimo addebito')).toHaveValue('2027-03-15');
    expect(screen.getByLabelText('1ª rata')).toHaveValue('190');
    expect(screen.getByLabelText('2ª rata')).toHaveValue('230');
  });

  it('voce a rate, rata cambiata senza toccare la data: le rate tornano nell ordine salvato', async () => {
    const { onSalvato } = monta({ voce: assicurazione });
    scrivi('2ª rata', '200'); // è la rata salvata per prima: 230 -> 200
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v2', { importiRate: [200, 190], importo: 200 });
  });

  it('voce a rate in modifica: il campo Importo non si vede, ci sono solo le rate', () => {
    monta({ voce: assicurazione });
    expect(screen.queryByLabelText('Importo')).not.toBeInTheDocument();
    expect(screen.getByLabelText('1ª rata')).toBeInTheDocument();
  });

  it('voce a rate: cambiare la prima rata manda le rate nuove e l importo è la prima rata salvata', async () => {
    const { onSalvato } = monta({ voce: assicurazione });
    scrivi('1ª rata', '200'); // la rata in arrivo è la salvata per seconda: 190 -> 200
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v2', { importiRate: [230, 200], importo: 230 });
  });

  it('voce a rate: rate rese tutte uguali diventano una voce semplice con quell importo', async () => {
    const { onSalvato } = monta({ voce: assicurazione });
    scrivi('1ª rata', '210');
    scrivi('2ª rata', '210');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v2', { importiRate: null, importo: 210 });
  });

  it('voce senza rate portata a 6 mesi: le rate si scrivono una per una', async () => {
    const { onSalvato } = monta({ voce: tidal });
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni 6 mesi' }));
    expect(screen.queryByLabelText('Importo')).not.toBeInTheDocument();
    scrivi('Data del prossimo addebito', '2027-05-20');
    scrivi('2ª rata', '20');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', expect.objectContaining({ frequenzaMesi: 6, importo: 10.99, importiRate: [10.99, 20] }));
  });

  it('voce a rate, nuova data: riparte da quella data con le rate come mostrate', async () => {
    const { onSalvato } = monta({ voce: assicurazione });
    scrivi('Data del prossimo addebito', '2027-04-01');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v2', {
      frequenzaMesi: 6,
      primoAddebito: '2027-04-01',
      giornoAddebito: 1,
      importo: 190,
      importiRate: [190, 230],
    });
  });

  it('cambia la frequenza: manda il nuovo programma', async () => {
    const { onSalvato } = monta({ voce: tidal });
    fireEvent.click(screen.getByRole('radio', { name: 'Ogni anno' }));
    scrivi('Data del prossimo addebito', '2027-05-20');
    salva();
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
    expect(modifica).toHaveBeenCalledWith('v1', {
      frequenzaMesi: 12,
      primoAddebito: '2027-05-20',
      giornoAddebito: 20,
      importo: 10.99,
      importiRate: null,
    });
  });
});
