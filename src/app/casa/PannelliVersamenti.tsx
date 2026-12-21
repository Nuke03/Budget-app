'use client';

import { format, parseISO } from 'date-fns';
import { it } from 'date-fns/locale';
import { formatNumero, giornoEMeseScadenza, nomeMese } from '@/lib/format';
import type { DebitoMembro } from '@/lib/calculations/casa/debitiMembri';
import type { RigaMese } from '@/lib/calculations/casa/versamenti';
import type { ParteQuota } from '@/lib/calculations/casa/scalaCredito';
import { CLASSE_LINK, CLASSE_SCHEDA } from './CampiMovimento';
import { useCasaAzioni } from './CasaAzioni';

const etichettaMese = (mese: string): string => format(parseISO(mese), 'LLLL yyyy', { locale: it });
const SEZIONE = CLASSE_SCHEDA;
const AZIONE = CLASSE_LINK;

// Cosa c'è da versare, cosa è stato anticipato per conto di altri e cosa spetta a chi ha speso di tasca sua.
export function PannelliVersamenti({
  meUserId,
  membri,
  righe,
  debiti,
  crediti,
  meseCorrente,
  scala = [],
  prossimo = null,
}: {
  meUserId: string;
  membri: { userId: string; nome: string }[];
  righe: Record<string, RigaMese[]>;
  debiti: DebitoMembro[];
  crediti: Record<string, number>;
  meseCorrente: string;
  // Come chi guarda può scalare il suo credito dalla quota; vuoto se non c'è niente da scalare.
  scala?: ParteQuota[];
  // La quota del mese dopo di chi guarda, null se non c'è.
  prossimo?: { riga: RigaMese; scadenza: string } | null;
}) {
  const { apri } = useCasaAzioni();
  const nome = (id: string) => membri.find((m) => m.userId === id)?.nome ?? 'Un membro';

  const arretrati = membri.flatMap((m) =>
    (righe[m.userId] ?? []).filter((r) => r.mese < meseCorrente && r.mancano > 0).map((r) => ({ nome: m.nome, riga: r }))
  );
  // Il mese dopo si propone solo quando quello in corso (e prima) è coperto.
  const dopo = prossimo && prossimo.riga.atteso > 0 ? prossimo : null;
  const daVersareDopo = dopo && dopo.riga.mancano > 0 && !(righe[meUserId] ?? []).some((r) => r.mancano > 0) ? dopo.riga : null;
  const conCredito = membri.filter((m) => (crediti[m.userId] ?? 0) > 0);

  return (
    <>
      <section className={SEZIONE}>
        <h2 className="font-serif text-lg font-semibold">Versamenti di {etichettaMese(meseCorrente)}</h2>
        <ul className="flex flex-col gap-1.5">
          {membri.map((m) => {
            const riga = (righe[m.userId] ?? []).find((r) => r.mese === meseCorrente);
            if (!riga || riga.atteso === 0) {
              return (
                <li key={m.userId} className="text-[15px]">
                  {`${m.nome}: Nessun versamento in questo periodo`}
                </li>
              );
            }
            const stato = riga.mancano > 0 ? `mancano ${formatNumero(riga.mancano)} €` : 'fatto';
            return (
              <li key={m.userId} className="text-[15px]">
                {`${m.nome}: ${formatNumero(riga.versato)} di ${formatNumero(riga.atteso)} €, ${stato}`}
              </li>
            );
          })}
        </ul>
        {dopo ? (
          <p className="border-t border-rule pt-3 text-[15px]">
            {dopo.riga.mancano > 0
              ? `${etichettaMese(dopo.riga.mese)}: mancano ${formatNumero(dopo.riga.mancano)} € su ${formatNumero(dopo.riga.atteso)} €, entro il ${giornoEMeseScadenza(dopo.scadenza, Number(dopo.scadenza.slice(8, 10)))}`
              : `${etichettaMese(dopo.riga.mese)}: ${formatNumero(dopo.riga.versato)} € già versati`}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() =>
            apri(daVersareDopo ? { tipo: 'versamento', mese: daVersareDopo.mese, importo: daVersareDopo.mancano } : { tipo: 'versamento' })
          }
          className={AZIONE + ' self-start'}
        >
          {daVersareDopo ? `Registra il versamento di ${nomeMese(daVersareDopo.mese)}` : 'Registra un versamento'}
        </button>
      </section>

      {arretrati.length > 0 || debiti.length > 0 ? (
        <section className={SEZIONE}>
          <h2 className="font-serif text-lg font-semibold">Arretrati e quote coperte</h2>
          <ul className="flex flex-col gap-2">
            {arretrati.map(({ nome: n, riga }) => (
              <li key={`${n}-${riga.mese}`} className="text-[15px]">
                {`${etichettaMese(riga.mese)}: ${n} ${formatNumero(riga.mancano)} €, ancora da versare`}
              </li>
            ))}
            {debiti.map((d) => (
              <li key={`${d.creditoreId}-${d.debitoreId}`} className="flex flex-col gap-1 text-[15px]">
                {d.mesi.map((m) => (
                  <span key={`${m.mese}-${m.origine ?? 'quota'}`}>
                    {m.origine === 'tricount'
                      ? `Saldo di partenza da Tricount: ${nome(d.debitoreId)} deve${m.importo === m.versato ? '' : ' ancora'} a ${nome(d.creditoreId)} ${formatNumero(m.importo)} €.`
                      : m.versato === 0
                        ? `${etichettaMese(m.mese)}: ${nome(d.debitoreId)} deve ancora ${formatNumero(m.importo)} € a ${nome(d.creditoreId)} (la sua quota).`
                        : `${etichettaMese(m.mese)}: ${nome(d.creditoreId)} ha versato ${formatNumero(m.versato)} € per ${nome(d.debitoreId)}. ${nome(d.debitoreId)} deve${m.importo === m.versato ? '' : ' ancora'} a ${nome(d.creditoreId)} ${formatNumero(m.importo)} € (quota di ${etichettaMese(m.mese)}).`}
                  </span>
                ))}
                {d.debitoreId === meUserId ? (
                  <button
                    type="button"
                    onClick={() => apri({ tipo: 'restituisci', debito: d, nomeCreditore: nome(d.creditoreId) })}
                    className={AZIONE + ' self-start'}
                  >
                    Restituisci
                  </button>
                ) : null}
                {d.creditoreId === meUserId ? (
                  <button
                    type="button"
                    onClick={() => apri({ tipo: 'rinuncia_debito', debito: d, nomeDebitore: nome(d.debitoreId) })}
                    className={AZIONE + ' self-start'}
                  >
                    Non chiedere più
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {conCredito.length > 0 ? (
        <section className={SEZIONE}>
          <h2 className="font-serif text-lg font-semibold">Crediti</h2>
          <ul className="flex flex-col gap-2">
            {conCredito.map((m) => {
              const importo = crediti[m.userId];
              return (
                <li key={m.userId} className="flex flex-col gap-1 text-[15px]">
                  {m.userId === meUserId ? (
                    <>
                      <span>{`In attesa del rimborso: ${formatNumero(importo)} €`}</span>
                      {scala.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => apri({ tipo: 'scala_credito', parti: scala })}
                          className={AZIONE + ' self-start'}
                        >
                          Scala dalla quota
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => apri({ tipo: 'rinuncia_credito', importo })}
                        className={AZIONE + ' self-start'}
                      >
                        Lascia perdere il rimborso
                      </button>
                    </>
                  ) : (
                    <>
                      <span>{`A ${m.nome} spettano ${formatNumero(importo)} € per spese anticipate.`}</span>
                      <button
                        type="button"
                        onClick={() =>
                          apri({ tipo: 'rimborso', creditore: { userId: m.userId, nome: m.nome }, importo })
                        }
                        className={AZIONE + ' self-start'}
                      >
                        Rimborsa
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
