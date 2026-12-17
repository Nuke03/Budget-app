'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import type { Prossimo } from '@/lib/calculations/supporto/home';

// Le cose da fare, dalla più urgente. Una sola: una scheda ferma. Più di una: una striscia che si scorre di
// lato, con un puntino per scheda. La scheda dopo spunta dal bordo, così si capisce che ce n'è un'altra.
export function ProssimeCose({ cose, onPiuTardi }: { cose: Prossimo[]; onPiuTardi: (id: string) => void }) {
  const striscia = useRef<HTMLUListElement>(null);
  const [vista, setVista] = useState(0);

  if (cose.length === 0) return null;
  if (cose.length === 1) return <Scheda cosa={cose[0]} inizio="Prossimo:" onPiuTardi={onPiuTardi} />;

  const attiva = Math.min(vista, cose.length - 1);

  // Dove comincia ogni scheda, contando dalla prima.
  function inizi(el: HTMLUListElement): number[] {
    const schede = Array.from(el.children) as HTMLElement[];
    return schede.map((s) => s.offsetLeft - schede[0].offsetLeft);
  }

  function segui() {
    const el = striscia.current;
    if (!el) return;
    // L'ultima scheda non arriva al bordo sinistro: la striscia finisce prima.
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) {
      setVista(cose.length - 1);
      return;
    }
    const distanze = inizi(el).map((x) => Math.abs(x - el.scrollLeft));
    setVista(distanze.indexOf(Math.min(...distanze)));
  }

  function vai(i: number) {
    const el = striscia.current;
    if (el) el.scrollLeft = inizi(el)[i];
  }

  return (
    <section aria-label="Cose da fare">
      <ul
        ref={striscia}
        onScroll={segui}
        className="relative -mx-3 flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth scroll-px-3 px-3 py-1 [scrollbar-width:none] motion-reduce:scroll-auto [&::-webkit-scrollbar]:hidden"
      >
        {cose.map((cosa, i) => (
          <li key={`${cosa.tipo}:${cosa.href}:${cosa.testo}`} className="flex w-[88%] shrink-0 snap-start">
            <Scheda cosa={cosa} inizio={i === 0 ? 'Prossimo:' : 'Poi:'} onPiuTardi={onPiuTardi} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-center">
        {cose.map((cosa, i) => (
          <button
            key={`${cosa.tipo}:${cosa.href}:${cosa.testo}`}
            type="button"
            aria-label={`Vai alla ${i + 1} di ${cose.length}`}
            aria-current={i === attiva ? 'true' : undefined}
            onClick={() => vai(i)}
            className="flex h-8 w-6 items-center justify-center"
          >
            <span className={`h-2 w-2 rounded-full ${i === attiva ? 'bg-brand' : 'bg-ink-2 opacity-50'}`} />
          </button>
        ))}
      </div>
    </section>
  );
}

function Scheda({ cosa, inizio, onPiuTardi }: { cosa: Prossimo; inizio: string; onPiuTardi: (id: string) => void }) {
  const { id } = cosa;
  return (
    <div className="w-full rounded-[var(--radius-md)] border border-rule bg-surface-muted">
      <Link href={cosa.href} className="block min-h-11 p-4 text-[15px]">
        <b className="font-semibold text-brand-dark">{inizio}</b> {cosa.testo}
      </Link>
      {cosa.tipo === 'agevolazione' && id ? (
        <button
          type="button"
          onClick={() => onPiuTardi(id)}
          className="mx-2 mb-1 inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-dark"
        >
          Più tardi
        </button>
      ) : null}
    </div>
  );
}
