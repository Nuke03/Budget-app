'use client';

import { useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { spostaSulConto } from '@/lib/data/spostamenti';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { dividiImporto, type SpostaConto } from '@/lib/calculations/spostaSulConto';
import { formatEuro } from '@/lib/format';
import { FoglioInferiore } from '../FoglioInferiore';
import { SceltePill } from '../casa/SceltePill';
import { CLASSE_CAMPO, CLASSE_PRIMARIO } from '../casa/CampiMovimento';
import { ERRORE_SPOSTA } from './SpostaFoglio';
import type { Account } from '@/lib/types';

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const euroInFrase = (n: number) => formatEuro(n).replace(',00', '');

// Un bonifico solo verso il conto dei cassetti (e delle spese fisse che stanno lì): qui si registra quando è fatto.
// L'app lo divide fra le voci, dalla più vicina.
export function SpostaContoFoglio({
  conti,
  gruppo,
  daAccountId,
  onFatto,
  onClose,
}: {
  conti: Account[];
  gruppo: SpostaConto;
  // Il conto da cui di solito partono i soldi (il primo del disponibile).
  daAccountId?: string | null;
  onFatto: () => void;
  onClose: () => void;
}) {
  const partenze = conti.filter((c) => !c.archiviato && c.id !== gruppo.accountId);
  const [oggi] = useState(() => oggiRomaISO());
  const [da, setDa] = useState<string | null>(daAccountId && partenze.some((c) => c.id === daAccountId) ? daAccountId : null);
  const [importo, setImporto] = useState(String(gruppo.totale.toFixed(2)).replace('.', ','));
  const [data, setData] = useState(oggi);
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState(false);
  const occupato = useRef(false);

  const valore = Number(importo.trim().replace(',', '.'));
  const importoValido = importo.trim() !== '' && Number.isFinite(valore) && valore > 0;
  const troppo = importoValido && Math.round(valore * 100) > Math.round(gruppo.totale * 100);
  const meno = importoValido && Math.round(valore * 100) < Math.round(gruppo.totale * 100);
  const dataValida = DATA_ISO.test(data) && data <= oggi;
  const pronto = !!da && importoValido && !troppo && dataValida;

  async function invia() {
    if (!pronto || occupato.current) return;
    occupato.current = true;
    setInCorso(true);
    setErrore(false);
    try {
      await spostaSulConto(createClient(), { daAccountId: da!, aAccountId: gruppo.accountId, data, voci: dividiImporto(gruppo.voci, valore) });
    } catch {
      setErrore(true);
      occupato.current = false;
      setInCorso(false);
      return;
    }
    occupato.current = false;
    setInCorso(false);
    onFatto();
  }

  return (
    <FoglioInferiore titolo={`Sposta sul ${gruppo.nomeConto}`} onClose={() => !inCorso && onClose()}>
      <div className="flex flex-col gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <p className="text-[15px]">{`Fai un bonifico di ${euroInFrase(gruppo.totale)} verso ${gruppo.nomeConto}, poi conferma qui.`}</p>
        <ul aria-label="Per cosa" className="flex flex-col rounded-[var(--radius-sm)] bg-surface-muted px-3 py-1 text-[15px]">
          {gruppo.voci.map((v) => (
            <li key={`${v.tipo}-${v.id}`} className="flex justify-between gap-3 py-1.5">
              <span>{v.nome}</span>
              <span className="num text-ink-2">{formatEuro(v.importo)}</span>
            </li>
          ))}
        </ul>
        <SceltePill legenda="Da" opzioni={partenze.map((c) => ({ chiave: c.id, etichetta: c.nome }))} valore={da} onChange={setDa} />
        <label className="flex flex-col gap-1.5 text-[13px] text-ink-2">
          Importo
          <input
            inputMode="decimal"
            value={importo}
            onChange={(e) => setImporto(e.target.value)}
            className="num min-h-16 rounded-[var(--radius-md)] border border-rule bg-surface px-3 py-2 font-serif text-[40px] font-bold leading-none text-foreground outline-none focus-visible:border-brand"
          />
        </label>
        {meno ? (
          <p className="text-[13px] text-ink-2">{`Con meno di ${euroInFrase(gruppo.totale)} copro prima le cose più vicine: il resto te lo chiedo dopo.`}</p>
        ) : null}
        {troppo ? (
          <p className="text-[13px] text-ink-2">{`Qui al massimo ${euroInFrase(gruppo.totale)}. Il resto spostalo con "Sposta tra i tuoi conti".`}</p>
        ) : null}
        <label className="flex flex-col gap-1.5 text-[13px] text-ink-2">
          Data
          <input type="date" value={data} max={oggi} onChange={(e) => setData(e.target.value)} className={CLASSE_CAMPO} />
        </label>
        {!dataValida && data ? <p className="text-[13px] text-ink-2">La data non può essere futura.</p> : null}
        {errore ? (
          <p role="alert" className="text-[15px] font-medium text-danger">
            {ERRORE_SPOSTA}
          </p>
        ) : null}
        <button type="button" onClick={() => void invia()} disabled={!pronto || inCorso} className={CLASSE_PRIMARIO}>
          Fatto, li ho spostati
        </button>
      </div>
    </FoglioInferiore>
  );
}
