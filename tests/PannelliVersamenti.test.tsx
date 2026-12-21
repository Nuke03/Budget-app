import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PannelliVersamenti } from '@/app/casa/PannelliVersamenti';
import { CasaAzioniContext } from '@/app/casa/CasaAzioni';
import { assertNessunaParolaVietata } from './helpers/paroleVietate';
import type { DebitoMembro } from '@/lib/calculations/casa/debitiMembri';
import type { RigaMese } from '@/lib/calculations/casa/versamenti';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

const membri = [
  { userId: 'u1', nome: 'Fabio' },
  { userId: 'u2', nome: 'Anna' },
];
const riga = (mese: string, atteso: number, versato: number): RigaMese => ({
  mese, atteso, versato, mancano: Math.max(0, atteso - versato),
});
const righe = {
  u1: [riga('2026-11-01', 777, 777)],
  u2: [riga('2026-10-01', 603, 0), riga('2026-11-01', 603, 300)],
};
const debito: DebitoMembro = {
  debitoreId: 'u2',
  creditoreId: 'u1',
  importo: 603,
  mesi: [{ mese: '2026-10-01', importo: 603, versato: 603 }],
};

function monta(over: Partial<React.ComponentProps<typeof PannelliVersamenti>> = {}) {
  const apri = vi.fn();
  const utente = render(
    <CasaAzioniContext.Provider value={{ apri }}>
      <PannelliVersamenti
        meUserId="u1"
        membri={membri}
        righe={righe}
        debiti={[debito]}
        crediti={{ u1: 0, u2: 0 }}
        meseCorrente="2026-11-01"
        {...over}
      />
    </CasaAzioniContext.Provider>
  );
  return { ...utente, apri };
}

describe('PannelliVersamenti', () => {
  it('mostra Fabio 777 di 777 € fatto e Anna 300 di 603 € mancano 303 €', () => {
    const { apri } = monta();
    expect(screen.getByText('Versamenti di novembre 2026')).toBeInTheDocument();
    expect(screen.getByText('Fabio: 777 di 777 €, fatto')).toBeInTheDocument();
    expect(screen.getByText('Anna: 300 di 603 €, mancano 303 €')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Registra un versamento' }));
    expect(apri).toHaveBeenCalledWith({ tipo: 'versamento' });
  });

  const gennaio = (versato: number) => ({
    riga: riga('2026-12-01', 1000, versato),
    scadenza: '2026-12-05',
  });

  it('con il mese in corso coperto dice quanto versare il mese dopo e apre il modulo già pronto', () => {
    const { apri } = monta({ prossimo: gennaio(92.05) });
    expect(screen.getByText('dicembre 2026: mancano 907,95 € su 1.000 €, entro il 5 dicembre')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Registra il versamento di dicembre' }));
    expect(apri).toHaveBeenCalledWith({ tipo: 'versamento', mese: '2026-12-01', importo: 907.95 });
    expect(screen.queryByRole('button', { name: 'Registra un versamento' })).toBeNull();
  });

  it('con il mese dopo già versato lo dice, senza chiedere altro', () => {
    monta({ prossimo: gennaio(1000) });
    expect(screen.getByText('dicembre 2026: 1.000 € già versati')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registra un versamento' })).toBeInTheDocument();
  });

  it('se il mese in corso non è coperto il pulsante resta quello di sempre', () => {
    monta({ meUserId: 'u2', prossimo: gennaio(0) });
    expect(screen.getByRole('button', { name: 'Registra un versamento' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registra il versamento di dicembre' })).toBeNull();
  });

  it('mostra arretrati e debiti con il testo del brief', () => {
    monta();
    expect(screen.getByText('ottobre 2026: Anna 603 €, ancora da versare')).toBeInTheDocument();
    expect(
      screen.getByText(
        'ottobre 2026: Fabio ha versato 603 € per Anna. Anna deve a Fabio 603 € (quota di ottobre 2026).'
      )
    ).toBeInTheDocument();
  });

  it('dopo una restituzione parziale dice quanto è stato versato e quanto è ancora dovuto', () => {
    const parziale: DebitoMembro = {
      ...debito,
      importo: 403,
      mesi: [{ mese: '2026-10-01', importo: 403, versato: 603 }],
    };
    monta({ debiti: [parziale] });
    expect(
      screen.getByText(
        'ottobre 2026: Fabio ha versato 603 € per Anna. Anna deve ancora a Fabio 403 € (quota di ottobre 2026).'
      )
    ).toBeInTheDocument();
  });

  it('se nessuno ha ancora versato non scrive "ha versato 0 €"', () => {
    const zero: DebitoMembro = { ...debito, mesi: [{ mese: '2026-10-01', importo: 603, versato: 0 }] };
    monta({ debiti: [zero] });
    expect(screen.getByText('ottobre 2026: Anna deve ancora 603 € a Fabio (la sua quota).')).toBeInTheDocument();
    expect(screen.queryByText(/ha versato 0/)).not.toBeInTheDocument();
  });

  it('un debito da Tricount dice saldo di partenza, senza versato né quota', () => {
    const tricount: DebitoMembro = {
      ...debito,
      mesi: [{ mese: '2026-10-01', importo: 603, versato: 603, origine: 'tricount' }],
    };
    monta({ debiti: [tricount] });
    expect(screen.getByText('Saldo di partenza da Tricount: Anna deve a Fabio 603 €.')).toBeInTheDocument();
    expect(screen.queryByText(/ha versato/)).not.toBeInTheDocument();
  });

  it('Restituisci solo al debitore, Non chiedere più solo al creditore', () => {
    const { apri, unmount } = monta({ meUserId: 'u2' });
    expect(screen.getByRole('button', { name: 'Restituisci' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Non chiedere più' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restituisci' }));
    expect(apri).toHaveBeenCalledWith({ tipo: 'restituisci', debito, nomeCreditore: 'Fabio' });
    unmount();

    const creditore = monta({ meUserId: 'u1' });
    expect(screen.getByRole('button', { name: 'Non chiedere più' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restituisci' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Non chiedere più' }));
    expect(creditore.apri).toHaveBeenCalledWith({ tipo: 'rinuncia_debito', debito, nomeDebitore: 'Anna' });
  });

  it('il creditore vede In attesa del rimborso senza pulsante Rimborsa', () => {
    const { apri } = monta({ crediti: { u1: 45, u2: 0 }, debiti: [] });
    expect(screen.getByText('In attesa del rimborso: 45 €')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rimborsa' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lascia perdere il rimborso' }));
    expect(apri).toHaveBeenCalledWith({ tipo: 'rinuncia_credito', importo: 45 });
  });

  it('il creditore può scalare il credito dalla quota, se c è una quota da coprire', () => {
    const scala = [{ mese: '2026-11-01', importo: 45, resta: 732 }];
    const { apri } = monta({ crediti: { u1: 45, u2: 0 }, debiti: [], scala });
    fireEvent.click(screen.getByRole('button', { name: 'Scala dalla quota' }));
    expect(apri).toHaveBeenCalledWith({ tipo: 'scala_credito', parti: scala });
  });

  it('gli altri membri vedono Rimborsa', () => {
    const { apri } = monta({ meUserId: 'u2', crediti: { u1: 45, u2: 0 }, debiti: [] });
    expect(screen.getByText('A Fabio spettano 45 € per spese anticipate.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rimborsa' }));
    expect(apri).toHaveBeenCalledWith({
      tipo: 'rimborso',
      creditore: { userId: 'u1', nome: 'Fabio' },
      importo: 45,
    });
    expect(screen.queryByText(/In attesa del rimborso/)).toBeNull();
  });

  it('chi ha atteso 0 vede Nessun versamento in questo periodo', () => {
    monta({ righe: { u1: [riga('2026-11-01', 777, 777)], u2: [riga('2026-11-01', 0, 0)] }, debiti: [] });
    expect(screen.getByText(/Anna: Nessun versamento in questo periodo/)).toBeInTheDocument();
  });

  it('le frasi sui debiti non contengono "ritardo" né parole vietate', () => {
    const { container } = monta({ crediti: { u1: 45, u2: 0 } });
    expect((container.textContent ?? '').toLowerCase()).not.toContain('ritardo');
    assertNessunaParolaVietata(container);
  });
});
