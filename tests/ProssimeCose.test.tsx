import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ProssimeCose } from '@/app/home/ProssimeCose';
import type { Prossimo } from '@/lib/calculations/supporto/home';

const quota: Prossimo = { testo: 'Il tuo versamento è da fare.', href: '/casa', tipo: 'casa' };
const isee: Prossimo = { id: 'isee', testo: 'Rifai la DSU.', href: '/agevolazioni', tipo: 'agevolazione' };
const sposta: Prossimo = { testo: 'Sposta 40,18 € sul Trade Republic.', href: '/?sposta=fissa-a', tipo: 'sposta' };

// jsdom non impagina: le misure della striscia si danno a mano (schede da 300, finestra da 340).
function misura(striscia: HTMLElement) {
  const schede = within(striscia).getAllByRole('listitem');
  schede.forEach((s, i) => Object.defineProperty(s, 'offsetLeft', { configurable: true, value: i * 300 }));
  Object.defineProperty(striscia, 'clientWidth', { configurable: true, value: 340 });
  Object.defineProperty(striscia, 'scrollWidth', { configurable: true, value: schede.length * 300 });
}
const puntini = () => screen.getAllByRole('button', { name: /^Vai alla/ });
const attivo = () => puntini().findIndex((p) => p.getAttribute('aria-current') === 'true');

describe('ProssimeCose', () => {
  it('senza cose da fare non c è niente', () => {
    const { container } = render(<ProssimeCose cose={[]} onPiuTardi={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('con una cosa sola: la scheda di sempre, senza puntini', () => {
    render(<ProssimeCose cose={[quota]} onPiuTardi={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Prossimo: Il tuo versamento è da fare.' })).toHaveAttribute('href', '/casa');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('con più cose: una scheda per ognuna, ognuna col suo indirizzo, e un puntino per scheda', () => {
    render(<ProssimeCose cose={[quota, isee, sposta]} onPiuTardi={vi.fn()} />);
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/casa', '/agevolazioni', '/?sposta=fissa-a']);
    expect(screen.getByRole('link', { name: 'Prossimo: Il tuo versamento è da fare.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Poi: Sposta 40,18 € sul Trade Republic.' })).toBeInTheDocument();
    expect(puntini().map((p) => p.getAttribute('aria-label'))).toEqual(['Vai alla 1 di 3', 'Vai alla 2 di 3', 'Vai alla 3 di 3']);
    expect(attivo()).toBe(0);
  });

  it('scorrendo il puntino segue la scheda; in fondo è l ultimo', () => {
    render(<ProssimeCose cose={[quota, isee, sposta]} onPiuTardi={vi.fn()} />);
    const striscia = screen.getByRole('list');
    misura(striscia);
    striscia.scrollLeft = 290;
    fireEvent.scroll(striscia);
    expect(attivo()).toBe(1);
    // L'ultima scheda non arriva mai al bordo sinistro: la striscia finisce prima.
    striscia.scrollLeft = 560;
    fireEvent.scroll(striscia);
    expect(attivo()).toBe(2);
    striscia.scrollLeft = 0;
    fireEvent.scroll(striscia);
    expect(attivo()).toBe(0);
  });

  it('toccare un puntino porta alla sua scheda', () => {
    render(<ProssimeCose cose={[quota, isee, sposta]} onPiuTardi={vi.fn()} />);
    const striscia = screen.getByRole('list');
    misura(striscia);
    fireEvent.click(puntini()[1]);
    expect(striscia.scrollLeft).toBe(300);
  });

  it('"Più tardi" c è solo sull agevolazione e dice quale', () => {
    const onPiuTardi = vi.fn();
    render(<ProssimeCose cose={[quota, isee, sposta]} onPiuTardi={onPiuTardi} />);
    fireEvent.click(screen.getByRole('button', { name: 'Più tardi' }));
    expect(onPiuTardi).toHaveBeenCalledWith('isee');
  });

  it('se una scheda sparisce mentre guardi l ultima, il puntino resta su una che c è', () => {
    const { rerender } = render(<ProssimeCose cose={[quota, isee, sposta]} onPiuTardi={vi.fn()} />);
    const striscia = screen.getByRole('list');
    misura(striscia);
    striscia.scrollLeft = 560;
    fireEvent.scroll(striscia);
    rerender(<ProssimeCose cose={[quota, sposta]} onPiuTardi={vi.fn()} />);
    expect(attivo()).toBe(1);
  });
});
