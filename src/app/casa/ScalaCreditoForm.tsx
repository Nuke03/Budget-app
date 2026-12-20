'use client';

import { useState } from 'react';
import { formatNumero, nomeMese } from '@/lib/format';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import type { ParteQuota } from '@/lib/calculations/casa/scalaCredito';
import { useRegistraMovimento } from './useRegistraMovimento';
import { Annulla, ErroreMovimento, Registra } from './CampiMovimento';

// Le spese di casa pagate di tasca propria diventano quota già versata: nessun bonifico, nessun saldo che cambia.
export function ScalaCreditoForm({
  householdId,
  meUserId,
  parti,
  onDone,
  onClose,
}: {
  householdId: string;
  meUserId: string;
  parti: ParteQuota[];
  onDone: () => void;
  onClose: () => void;
}) {
  // Una riga per mese: se una non si salva, quelle già salvate non si ripetono.
  const [rimaste, setRimaste] = useState(parti);
  const { inCorso, errore, registra } = useRegistraMovimento({ onDone: () => {} });
  const totale = Math.round(rimaste.reduce((s, p) => s + p.importo, 0) * 100) / 100;

  async function invia(e: React.FormEvent) {
    e.preventDefault();
    for (const p of rimaste) {
      const ok = await registra({
        householdId,
        causale: 'rimborso',
        importo: p.importo,
        data: oggiRomaISO(),
        beneficiarioUserId: meUserId,
        meseCompetenza: p.mese,
        soloRegistrazione: true,
      });
      if (!ok) return;
      setRimaste((r) => r.filter((x) => x.mese !== p.mese));
    }
    onDone();
  }

  return (
    <form onSubmit={invia} className="flex flex-col gap-3 px-5 pb-6">
      <p className="text-[15px]">Quello che hai pagato per la casa conta come quota già versata. Non serve nessun bonifico.</p>
      <ul className="flex flex-col gap-1.5">
        {rimaste.map((p) => (
          <li key={p.mese} className="text-[15px]">
            {`${formatNumero(p.importo)} € su ${nomeMese(p.mese)}: ${
              p.resta > 0 ? `restano da versare ${formatNumero(p.resta)} €.` : 'la quota è coperta.'
            }`}
          </li>
        ))}
      </ul>
      <ErroreMovimento testo={errore} />
      <Registra disabilitato={inCorso || rimaste.length === 0} etichetta={`Scala ${formatNumero(totale)} €`} />
      <Annulla onClose={onClose} />
    </form>
  );
}
