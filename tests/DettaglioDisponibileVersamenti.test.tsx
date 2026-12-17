import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DettaglioDisponibile } from '@/app/home/DettaglioDisponibile';
import { formatEuro } from '@/lib/format';

const goal = {
  id: 'g1', nome: 'Assicurazione', importoTarget: 1200, modalita: 'dilazionato' as const, scadenza: '2026-12-01',
  categoriaId: null, ricorrente: false, frequenzaMesi: null, stato: 'aperto' as const,
  createdAt: '2026-06-01T00:00:00Z', accantonato: 400,
};

describe('DettaglioDisponibile: da spostare', () => {
  it('mostra la riga "Da spostare sui conti risparmio" quando il valore è > 0', () => {
    render(<DettaglioDisponibile accounts={[]} casa={null} goals={[]} daSpostare={250} />);
    expect(screen.getByText('Da spostare sui conti risparmio')).toBeInTheDocument();
    const riga = screen.getByText('Da spostare sui conti risparmio').parentElement as HTMLElement;
    expect(within(riga).getByText(`-${formatEuro(250)}`)).toBeInTheDocument();
  });

  it('non mostra la riga quando il valore è 0', () => {
    render(<DettaglioDisponibile accounts={[]} casa={null} goals={[]} daSpostare={0} />);
    expect(screen.queryByText('Da spostare sui conti risparmio')).not.toBeInTheDocument();
  });

  it('non mostra la riga se il prop manca', () => {
    render(<DettaglioDisponibile accounts={[]} casa={null} goals={[]} />);
    expect(screen.queryByText('Da spostare sui conti risparmio')).not.toBeInTheDocument();
  });
});

describe('DettaglioDisponibile: conferme', () => {
  it('per un obiettivo con conferme dice che conta quanto hai confermato', () => {
    render(<DettaglioDisponibile accounts={[]} casa={null} goals={[{ ...goal, versatoNellaFinestra: 400 }]} />);
    expect(screen.getByText('conta quanto hai confermato')).toBeInTheDocument();
  });

  it('senza conferme resta la frase di sempre', () => {
    render(<DettaglioDisponibile accounts={[]} casa={null} goals={[{ ...goal, versatoNellaFinestra: null }]} />);
    expect(screen.getByText('messo da parte finora')).toBeInTheDocument();
  });
});

describe('DettaglioDisponibile: cassetti su un conto', () => {
  const tr = { id: 'tr', nome: 'Trade Republic', saldoAttuale: 190, contaInDisponibile: false, targetSaldo: null, archiviato: false };
  it('toglie solo quello ancora da spostare, e dice dove', () => {
    render(
      <DettaglioDisponibile
        accounts={[tr]}
        casa={null}
        goals={[{ ...goal, accountId: 'tr', accantonato: 400, riservato: 27.78, suConto: { accountId: 'tr', spostato: 372.22 } }]}
      />
    );
    const gruppo = screen.getByRole('region', { name: 'Già messi da parte' });
    expect(within(gruppo).getByText('da spostare sul Trade Republic')).toBeInTheDocument();
    expect(within(gruppo).getAllByText(`-${formatEuro(27.78)}`)).toHaveLength(2);
  });

  it('già tutto sul conto: la riga non c è', () => {
    render(
      <DettaglioDisponibile
        accounts={[tr]}
        casa={null}
        goals={[{ ...goal, accountId: 'tr', accantonato: 400, riservato: 0, suConto: { accountId: 'tr', spostato: 400 } }]}
      />
    );
    expect(screen.queryByRole('region', { name: 'Già messi da parte' })).not.toBeInTheDocument();
  });
});

describe('DettaglioDisponibile: quota di casa del mese dopo', () => {
  it('la quota già messa da parte compare fra le cose di casa, con il suo mese', () => {
    const stato = {
      me: { userId: 'A' }, membri: [], righe: [], debiti: [], crediti: {}, avvisoArretrati: false,
      riservaVersamento: 1030, debitoDaRestituire: 0,
      anticipo: { mese: '2027-01-01', atteso: 1030, versato: 0, mancano: 1030 },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<DettaglioDisponibile accounts={[]} casa={{ aggiunta: null, stato: stato as any }} goals={[]} />);
    const riga = screen.getByText('Versamento alla casa, gennaio').parentElement as HTMLElement;
    expect(within(riga).getByText(`-${formatEuro(1030)}`)).toBeInTheDocument();
  });
});

describe('DettaglioDisponibile: quota del mese pagata dalla prossima entrata', () => {
  it('la quota rinviata non compare fra le cose di casa tolte dal disponibile', () => {
    const gennaio = { mese: '2027-01-01', atteso: 1030, versato: 500, mancano: 530 };
    const stato = {
      me: { userId: 'A' }, membri: [], righe: [gennaio], debiti: [], crediti: {}, avvisoArretrati: false,
      riservaVersamento: 0, debitoDaRestituire: 0, rinviata: gennaio,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<DettaglioDisponibile accounts={[]} casa={{ aggiunta: null, stato: stato as any }} goals={[]} />);
    expect(screen.queryByText('Versamento alla casa, gennaio')).not.toBeInTheDocument();
    expect(screen.getByText(`Versamento alla casa di gennaio, ${formatEuro(530)}: scade con la prossima entrata, lo paga quella.`)).toBeInTheDocument();
  });
});
