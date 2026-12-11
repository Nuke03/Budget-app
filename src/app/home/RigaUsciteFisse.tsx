'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { formatEuro } from '@/lib/format';

export interface UscitaFissa {
  nome: string;
  importo: number;
  transactionId: string;
}

// "Chiudi" nasconde proprio queste uscite: una nuova spesa fissa uscita fa tornare la riga.
const chiave = (ids: string[]): string => `fisse-uscite-chiuse:${ids.join('+')}`;

function eraChiusa(k: string): boolean {
  try {
    return window.localStorage.getItem(k) !== null;
  } catch {
    return false;
  }
}

// Le spese fisse uscite da sole negli ultimi giorni. Con una sola si può correggere l'importo.
export function RigaUsciteFisse({ uscite }: { uscite: UscitaFissa[] }) {
  const k = chiave(uscite.map((u) => u.transactionId).sort());
  const salvata = useSyncExternalStore(
    () => () => {},
    () => eraChiusa(k),
    () => false
  );
  const [chiusaOra, setChiusaOra] = useState<string | null>(null);
  if (uscite.length === 0 || salvata || chiusaOra === k) return null;

  const totale = Math.round(uscite.reduce((t, u) => t + u.importo, 0) * 100) / 100;
  const una = uscite.length === 1 ? uscite[0] : null;

  function chiudi() {
    try {
      window.localStorage.setItem(k, '1');
    } catch {
      // Senza memoria la riga si nasconde solo finché la pagina resta aperta.
    }
    setChiusaOra(k);
  }

  return (
    <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-rule bg-surface-muted px-4 text-[15px]">
      {una ? (
        <>
          <p className="min-h-11 flex-1 py-2.5">
            Oggi è uscito {una.nome} {formatEuro(una.importo)}
          </p>
          <Link
            href={`/history?modifica=${encodeURIComponent(una.transactionId)}`}
            className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-dark"
          >
            Modifica
          </Link>
        </>
      ) : (
        <Link href="/history" className="min-h-11 flex-1 py-2.5">
          Oggi sono uscite {uscite.length} spese fisse: {formatEuro(totale)}
        </Link>
      )}
      <button type="button" onClick={chiudi} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-dark">
        Chiudi
      </button>
    </div>
  );
}
