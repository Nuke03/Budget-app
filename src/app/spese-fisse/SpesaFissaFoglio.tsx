'use client';

import { useState } from 'react';
import { SceltePill } from '../casa/SceltePill';
import { Campo, CLASSE_CAMPO, CLASSE_PRIMARIO, ErroreMovimento } from '../casa/CampiMovimento';
import { creaSpesaFissaAzione, modificaSpesaFissaAzione } from './actions';
import {
  dataAddebito,
  importoAddebito,
  primoAddebitoMensile,
  prossimoAddebito,
  type FrequenzaFissa,
  type SpesaFissa,
} from '@/lib/calculations/speseFisse';
import { parseImporto } from '@/lib/calculations/casa/parseImporto';

export interface ContoScelta {
  id: string;
  nome: string;
  contaInDisponibile: boolean;
}

const FREQUENZE = [
  { chiave: '1', etichetta: 'Ogni mese' },
  { chiave: '2', etichetta: 'Ogni 2 mesi' },
  { chiave: '3', etichetta: 'Ogni 3 mesi' },
  { chiave: '6', etichetta: 'Ogni 6 mesi' },
  { chiave: '12', etichetta: 'Ogni anno' },
];

const virgola = (n: number) => String(n).replace('.', ',');
const alCentesimo = (n: number) => Math.round(n * 100) / 100;

// Con una voce già esistente le rate si mostrano a partire da quella in arrivo: la prima è la prossima.
function rateInArrivo(voce: SpesaFissa, prossimo: string): number[] {
  if (voce.frequenzaMesi === 1) return [voce.importo];
  const n = 12 / voce.frequenzaMesi;
  let k = 0;
  while (dataAddebito(voce, k) !== prossimo) k++;
  return Array.from({ length: n }, (_, i) => importoAddebito(voce, dataAddebito(voce, k + i)));
}

// Il foglio di una spesa fissa. Per il caso semplice (Tidal) bastano nome, importo e giorno: ogni mese,
// conto principale e categoria "Abbonamenti" sono già scelti. Il controllo dei dati è anche qui, non solo
// sul server: il calendario dell'iPhone ignora min e max.
export function SpesaFissaFoglio({
  conti,
  categorie,
  oggi,
  voce,
  onSalvato,
}: {
  conti: ContoScelta[];
  categorie: { id: string; nome: string }[];
  oggi: string;
  // Presente in modifica.
  voce?: SpesaFissa;
  onSalvato: () => void;
}) {
  const prossimo = voce ? prossimoAddebito(voce, oggi) : null;
  const inArrivo = voce && prossimo ? rateInArrivo(voce, prossimo) : null;

  const [nome, setNome] = useState(voce?.nome ?? '');
  const [importo, setImporto] = useState(inArrivo ? virgola(inArrivo[0]) : '');
  const [frequenza, setFrequenza] = useState<FrequenzaFissa>(voce?.frequenzaMesi ?? 1);
  const [giorno, setGiorno] = useState(voce ? String(voce.giornoAddebito) : '');
  const [data, setData] = useState(prossimo ?? '');
  // Le rate scritte a mano; quelle non toccate seguono l'importo.
  const [rate, setRate] = useState<Record<number, string>>(
    voce?.importiRate && inArrivo ? Object.fromEntries(inArrivo.map((r, i) => [i, virgola(r)])) : {}
  );
  const [contoId, setContoId] = useState(() => {
    if (voce) return conti.some((c) => c.id === voce.accountId) ? (voce.accountId as string) : '';
    return (conti.find((c) => c.contaInDisponibile) ?? conti[0])?.id ?? '';
  });
  const [categoriaId, setCategoriaId] = useState(() => {
    if (voce) return categorie.some((c) => c.id === voce.categoriaId) ? (voce.categoriaId as string) : '';
    return categorie.find((c) => c.nome.trim().toLowerCase() === 'abbonamenti')?.id ?? '';
  });
  const [errore, setErrore] = useState<string | null>(null);
  const [inCorso, setInCorso] = useState(false);

  const nRate = 12 / frequenza;
  const conRate = frequenza !== 1 && nRate > 1;

  function cambiaFrequenza(chiave: string) {
    setFrequenza(Number(chiave) as FrequenzaFissa);
    setRate({});
  }

  async function salva() {
    if (inCorso) return;
    const nomePulito = nome.trim();
    if (nomePulito === '' || nomePulito.length > 60) {
      setErrore('Scrivi il nome della spesa, al massimo 60 lettere.');
      return;
    }
    const valore = parseImporto(importo.trim().replace(/\s/g, ''));
    if (valore === null || alCentesimo(valore) <= 0 || alCentesimo(valore) >= 1_000_000_000) {
      setErrore("L'importo va scritto come un numero maggiore di zero, per esempio 10,99.");
      return;
    }
    const importoPulito = alCentesimo(valore);

    let giornoAddebito: number;
    let primoAddebito: string;
    if (frequenza === 1) {
      if (!/^\d{1,2}$/.test(giorno.trim()) || Number(giorno) < 1 || Number(giorno) > 31) {
        setErrore('Il giorno del mese va da 1 a 31.');
        return;
      }
      giornoAddebito = Number(giorno);
      primoAddebito = primoAddebitoMensile(giornoAddebito, oggi);
    } else {
      if (data === '') {
        setErrore('Scegli la data del prossimo addebito.');
        return;
      }
      if (data <= oggi) {
        setErrore('La data del prossimo addebito deve essere dopo oggi.');
        return;
      }
      primoAddebito = data;
      giornoAddebito = Number(data.slice(8, 10));
    }

    let importiRate: number[] | null = null;
    let importoVoce = importoPulito;
    if (conRate) {
      const importi: number[] = [];
      for (let i = 0; i < nRate; i++) {
        const testo = (rate[i] ?? importo).trim().replace(/\s/g, '');
        const r = parseImporto(testo);
        if (r === null || alCentesimo(r) <= 0 || alCentesimo(r) >= 1_000_000_000) {
          setErrore(`La ${i + 1}ª rata va scritta come un numero maggiore di zero.`);
          return;
        }
        importi.push(alCentesimo(r));
      }
      // Rate tutte uguali all'importo: la voce resta semplice.
      if (importi.some((r) => r !== importoPulito)) {
        importiRate = importi;
        importoVoce = importi[0];
      }
    }

    setErrore(null);
    setInCorso(true);
    try {
      const input = {
        nome: nomePulito,
        importo: importoVoce,
        frequenzaMesi: frequenza,
        primoAddebito,
        giornoAddebito,
        importiRate,
        accountId: contoId === '' ? null : contoId,
        categoriaId: categoriaId === '' ? null : categoriaId,
      };
      if (voce) await modificaSpesaFissaAzione(voce.id, input);
      else await creaSpesaFissaAzione(input);
      onSalvato();
    } catch {
      setErrore('Non sono riuscito a salvare. Riprova fra poco.');
    } finally {
      setInCorso(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-5 pb-6">
      <Campo etichetta="Nome">
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Per esempio Tidal" className={CLASSE_CAMPO} />
      </Campo>
      <Campo etichetta="Importo">
        <input inputMode="decimal" placeholder="Per esempio 10,99" value={importo} onChange={(e) => setImporto(e.target.value)} className={CLASSE_CAMPO} />
      </Campo>
      <div className="flex flex-col gap-1.5">
        <p className="text-[13px] text-ink-2">Ogni quanto esce?</p>
        <SceltePill legenda="Ogni quanto esce?" opzioni={FREQUENZE} valore={String(frequenza)} onChange={cambiaFrequenza} scorrevole />
      </div>
      {frequenza === 1 ? (
        <Campo etichetta="Giorno del mese">
          <input inputMode="numeric" placeholder="Da 1 a 31" value={giorno} onChange={(e) => setGiorno(e.target.value)} className={CLASSE_CAMPO} />
        </Campo>
      ) : (
        <Campo etichetta="Data del prossimo addebito">
          <input type="date" value={data} onChange={(e) => setData(e.target.value)} className={CLASSE_CAMPO} />
        </Campo>
      )}
      {conRate ? (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-ink-2">Se le rate sono diverse, scrivi l&apos;importo di ognuna.</p>
          {Array.from({ length: nRate }, (_, i) => (
            <Campo key={i} etichetta={`${i + 1}ª rata`}>
              <input
                inputMode="decimal"
                value={rate[i] ?? importo}
                onChange={(e) => setRate((r) => ({ ...r, [i]: e.target.value }))}
                className={CLASSE_CAMPO}
              />
            </Campo>
          ))}
        </div>
      ) : null}
      <Campo etichetta="Conto">
        <select value={contoId} onChange={(e) => setContoId(e.target.value)} className={CLASSE_CAMPO}>
          {conti.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value="">Nessun conto</option>
        </select>
      </Campo>
      <Campo etichetta="Categoria">
        <select value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)} className={CLASSE_CAMPO}>
          {categorie.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value="">Senza categoria</option>
        </select>
      </Campo>
      <ErroreMovimento testo={errore} />
      <button type="button" onClick={salva} disabled={inCorso} className={CLASSE_PRIMARIO}>
        Salva
      </button>
    </div>
  );
}
