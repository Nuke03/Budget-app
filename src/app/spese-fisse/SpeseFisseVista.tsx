'use client';

import { useState } from 'react';
import { CoverHeader } from '../CoverHeader';
import { FoglioInferiore } from '../FoglioInferiore';
import { ConfermaPesante } from '../ConfermaPesante';
import { CLASSE_NEUTRO, CLASSE_PRIMARIO, CLASSE_SCHEDA } from '../casa/CampiMovimento';
import { SpesaFissaFoglio, type ContoScelta } from './SpesaFissaFoglio';
import { fermaSpesaFissaAzione } from './actions';
import { importoAddebito, prossimoAddebito, riepilogoFisse, type SpesaFissa } from '@/lib/calculations/speseFisse';
import { euroInFrase, formatDataLunga, formatEuro } from '@/lib/format';

const ERRORE = 'Non sono riuscito a fermarla. Riprova fra poco.';

function ogni(mesi: number): string {
  if (mesi === 1) return 'ogni mese';
  if (mesi === 12) return 'ogni anno';
  return `ogni ${mesi} mesi`;
}

export function SpeseFisseVista({
  voci,
  conti,
  categorie,
  contiArchiviati = [],
  oggi,
  apriNuova,
}: {
  voci: SpesaFissa[];
  conti: ContoScelta[];
  categorie: { id: string; nome: string }[];
  contiArchiviati?: { id: string; nome: string }[];
  oggi: string;
  apriNuova: boolean;
}) {
  const [foglio, setFoglio] = useState<'nuova' | SpesaFissa | null>(apriNuova ? 'nuova' : null);
  const [daFermare, setDaFermare] = useState<SpesaFissa | null>(null);
  const [errore, setErrore] = useState<string | null>(null);

  const attive = voci.filter((v) => v.stato === 'attiva');
  const { mensile, annuale } = riepilogoFisse(attive);
  // La voce che pesa di più in un anno: "Tidal costa 132 € l'anno."
  const piuCara = attive.reduce<{ voce: SpesaFissa; annuale: number } | null>((m, v) => {
    const a = riepilogoFisse([v]).annuale;
    return m === null || a > m.annuale ? { voce: v, annuale: a } : m;
  }, null);

  async function ferma(voce: SpesaFissa) {
    setDaFermare(null);
    setErrore(null);
    try {
      await fermaSpesaFissaAzione(voce.id);
    } catch {
      setErrore(ERRORE);
    }
  }

  return (
    <>
      <CoverHeader titolo="Spese fisse" />
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-28 pt-5">
        {attive.length === 0 ? (
          <section aria-label="Nessuna spesa fissa" className={CLASSE_SCHEDA}>
            <p className="text-[15px] text-foreground">Hai un cassetto per un abbonamento? Chiudilo e scrivilo qui.</p>
            <p className="text-[13px] text-ink-2">Abbonamenti, canone, assicurazione: escono da sole.</p>
          </section>
        ) : (
          <section aria-label="Quanto costano" className={CLASSE_SCHEDA}>
            <p className="font-serif text-lg font-bold">
              {euroInFrase(mensile)} al mese, {euroInFrase(annuale)} l&apos;anno
            </p>
            {piuCara ? (
              <p className="text-[15px] text-foreground">
                {piuCara.voce.nome} costa {euroInFrase(Math.round(piuCara.annuale))} l&apos;anno.
              </p>
            ) : null}
          </section>
        )}

        {errore ? (
          <p role="alert" className="text-[15px] text-foreground">
            {errore}
          </p>
        ) : null}

        {attive.length > 0 ? (
          <ul className="overflow-hidden rounded-[var(--radius-lg)] border border-rule bg-page">
            {attive.map((v) => {
              const prossimo = prossimoAddebito(v, oggi);
              return (
                <li key={v.id} className="flex flex-col gap-2 border-b border-rule px-4 py-3 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-base font-semibold text-foreground">{v.nome}</span>
                    <span className="num shrink-0 text-base text-foreground">{formatEuro(prossimo ? importoAddebito(v, prossimo) : v.importo)}</span>
                  </div>
                  <p className="text-[13px] text-ink-2">
                    {ogni(v.frequenzaMesi)}
                    {prossimo ? ` · prossimo addebito il ${formatDataLunga(prossimo)}` : ''}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" aria-label={`Modifica ${v.nome}`} onClick={() => setFoglio(v)} className={CLASSE_NEUTRO}>
                      Modifica
                    </button>
                    <button type="button" aria-label={`Ferma ${v.nome}`} onClick={() => setDaFermare(v)} className={CLASSE_NEUTRO}>
                      Ferma
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        <button type="button" onClick={() => setFoglio('nuova')} className={CLASSE_PRIMARIO}>
          Aggiungi una spesa fissa
        </button>
      </main>

      {foglio !== null ? (
        <FoglioInferiore titolo={foglio === 'nuova' ? 'Aggiungi una spesa fissa' : 'Modifica la spesa fissa'} onClose={() => setFoglio(null)}>
          <SpesaFissaFoglio
            conti={conti}
            categorie={categorie}
            contiArchiviati={contiArchiviati}
            oggi={oggi}
            voce={foglio === 'nuova' ? undefined : foglio}
            onSalvato={() => setFoglio(null)}
          />
        </FoglioInferiore>
      ) : null}

      {daFermare ? (
        <ConfermaPesante
          titolo={`Fermare ${daFermare.nome}?`}
          frase="Non esce più da sola e smetto di metterla da parte. Le spese già registrate restano."
          tipo="ferma_spesa_fissa"
          salta={false}
          etichettaConferma="Ferma"
          onConferma={() => ferma(daFermare)}
          onChiudi={() => setDaFermare(null)}
        />
      ) : null}
    </>
  );
}
