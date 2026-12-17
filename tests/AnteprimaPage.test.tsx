import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/navigation', () => ({ notFound, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/anteprima', useSearchParams: () => new URLSearchParams() }));

import AnteprimaPage from '@/app/anteprima/page';
import { AnnullaProvider } from '@/app/AnnullaProvider';

describe('/anteprima', () => {
  // I dati di prova sono pensati per novembre (stipendio del mese, F24 del 30): il test non segue il calendario vero.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-18T12:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    notFound.mockClear();
  });

  it('in produzione chiama notFound()', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(AnteprimaPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
  });

  it('con NODE_ENV=test chiama notFound()', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    await expect(AnteprimaPage({ searchParams: Promise.resolve({ vista: 'home' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('in sviluppo non chiama notFound()', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const el = await AnteprimaPage({ searchParams: Promise.resolve({ vista: 'vuota' }) });
    expect(notFound).not.toHaveBeenCalled();
    expect(el).toBeTruthy();
  });

  it.each(['casa', 'casa-semplice', 'casa-dettagli', 'checkin', 'storico', 'obiettivi', 'conti', 'annulla'])('in sviluppo la vista %s si costruisce', async (vista) => {
    vi.stubEnv('NODE_ENV', 'development');
    const el = await AnteprimaPage({ searchParams: Promise.resolve({ vista }) });
    expect(notFound).not.toHaveBeenCalled();
    expect(el).toBeTruthy();
  });

  it.each(['casa', 'casa-semplice', 'casa-dettagli', 'checkin', 'storico', 'obiettivi', 'conti', 'annulla'])('in produzione la vista %s dà 404', async (vista) => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(AnteprimaPage({ searchParams: Promise.resolve({ vista }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it.each([
    ['impara', "Lista d'attesa"],
    ['lezione', 'Con i tuoi numeri'],
    ['primi-passi', '2 di 6'],
    ['passo-imprevisti', 'Crea il cuscinetto'],
    ['avviso-fondi', 'È un imprevisto vero?'],
    ['attesa', 'Lo voglio ancora'],
    ['ricomincia', 'Ricomincia da zero'],
  ])('anteprima: ogni vista nuova si apre senza errori (%s)', async (vista, testo) => {
    vi.stubEnv('NODE_ENV', 'development');
    const el = await AnteprimaPage({ searchParams: Promise.resolve({ vista }) });
    render(<AnnullaProvider>{el}</AnnullaProvider>);
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText('Dati di prova')).toBeTruthy();
    expect(screen.getAllByText(testo).length).toBeGreaterThan(0);
  });

  describe('viste P.IVA', () => {
    async function mostra(vista: string) {
      vi.stubEnv('NODE_ENV', 'development');
      const el = await AnteprimaPage({ searchParams: Promise.resolve({ vista }) });
      render(<AnnullaProvider>{el}</AnnullaProvider>);
    }

    it('piva: il hub con i dati di Miriam', async () => {
      await mostra('piva');
      expect(await screen.findByText('Di ogni incasso metti da parte il 13,7%.')).toBeTruthy();
      expect(screen.getByText(/servono circa 4\.300 €, ne hai messi da parte 3\.100 €/)).toBeTruthy();
      expect(screen.getByText('Stipendio di novembre')).toBeTruthy();
      expect(screen.getByText('Te ne restano 640 €')).toBeTruthy();
      expect(screen.getByText('Cuscinetto')).toBeTruthy();
      expect(screen.getByText('2.900 €')).toBeTruthy();
      expect(screen.getByText(/3 fatture, 1 da 90 giorni/)).toBeTruthy();
      expect(screen.getByText(/Prossima scadenza: F24 \(il modulo per pagare le tasse\), 30 novembre\./)).toBeTruthy();
      expect(screen.getByText(/^\+ Incasso$/)).toBeTruthy();
      expect(screen.getByText(/^\+ Fattura$/)).toBeTruthy();
    });

    it('piva-guida: il primo passo con il preset ENPAP', async () => {
      await mostra('piva-guida');
      expect(screen.getByText(/ENPAP/)).toBeTruthy();
    });

    it('piva-scadenze: pagata, mancano 780 col cumulativo, cifra in arrivo, nota del primo anno', async () => {
      await mostra('piva-scadenze');
      expect(screen.getByText(/Pagata il/)).toBeTruthy();
      expect(screen.getByText(/servono in tutto 3\.880 €: mancano 780 €/)).toBeTruthy();
      expect(screen.getByText('cifra in arrivo dal commercialista')).toBeTruthy();
      expect(screen.getByText(/Gli acconti si calcolano sulle tasse dell.anno prima/)).toBeTruthy();
    });
  });
});
