import { notFound } from 'next/navigation';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import type { Andamento } from '@/lib/calculations/supporto/andamento';
import type { Consiglio } from '@/lib/calculations/supporto/consiglio';
import type { RigaLibretto } from '@/lib/calculations/supporto/home';
import type { Account, Category, Transaction } from '@/lib/types';
import type { GoalWithQuotaMensile } from '../goals/GoalsList';
import { HomeDashboard } from '../HomeDashboard';
import { InPari } from '../in-pari/InPari';
import { ApriFoglio } from './ApriFoglio';
import { SpostaContoProva } from './SpostaContoProva';
import type { SpostaConto } from '@/lib/calculations/spostaSulConto';
import { pianoInVigore, pianoDelMese } from '@/lib/calculations/casa/versamenti';
import { statoVociDaParte } from '@/lib/calculations/casa/fondi';
import { casaHomeDati } from '@/lib/calculations/supporto/casaHome';
import { chiGestisce } from '@/lib/calculations/supporto/gestore';
import { CasaHome } from '../casa/CasaHome';
import { VistaSemplice } from '../casa/VistaSemplice';
import { CasaDettagli } from '../casa/dettagli/CasaDettagli';
import { finanzeCasa } from '../casa/finanzeCasa';
import { CheckinMensile } from '../casa/controllo/CheckinMensile';
import { AvvisoProva, ContiProva, GuidaPivaProva, ObiettiviProva, PivaHubProva, ScadenzePivaProva, StoricoProva } from './VisteProva';
import { categoriePivaProva, contiPivaProva, datiPivaProva, impostazioniPivaProva, scadenzePivaProva } from './pivaProva';
import { AttesaProva, AvvisoFondiProva, ImparaProva, LezioneProva, PassoImprevistiProva, PrimiPassiProva, RicominciaProva } from './VisteImparaProva';
import { checkinProva, datiCasaProva } from './casaProva';

// Solo in sviluppo: Home e /in-pari con dati di prova, senza login né Supabase,
// per poterle fotografare. Fuori dallo sviluppo la pagina non esiste (404).

const giorniFa = (oggi: string, n: number): string => {
  const d = new Date(`${oggi}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

const conti: Account[] = [
  { id: 'c1', nome: 'Conto principale', saldoAttuale: 1890.5, contaInDisponibile: true, targetSaldo: null, archiviato: false },
  { id: 'c2', nome: 'Risparmi', saldoAttuale: 650, contaInDisponibile: false, targetSaldo: null, archiviato: false },
];

const categorie: Category[] = [
  { id: 'k1', nome: 'Spesa', tipo: 'expense', colore: null, archiviata: false, ruolo: null },
  { id: 'k2', nome: 'Ristoranti', tipo: 'expense', colore: null, archiviata: false, ruolo: null },
  { id: 'k3', nome: 'Trasporti', tipo: 'expense', colore: null, archiviata: false, ruolo: null },
  { id: 'k4', nome: 'Stipendio', tipo: 'income', colore: null, archiviata: false, ruolo: null },
];

function righe(oggi: string): RigaLibretto[] {
  return [
    { id: 'r1', data: oggi, descrizione: 'Caffè', importo: 1.4, tipo: 'expense', stima: false, nelMese: 412.9, colore: '#F97362' },
    { id: 'r2', data: giorniFa(oggi, 1), descrizione: 'Spesa al supermercato', importo: 38.2, tipo: 'expense', stima: true, nelMese: 411.5, colore: '#0F9D6B' },
    { id: 'r3', data: giorniFa(oggi, 2), descrizione: 'Stipendio', importo: 1450, tipo: 'income', stima: false, nelMese: 373.3, colore: '#F5A524' },
    { id: 'r4', data: giorniFa(oggi, 3), descrizione: 'Abbonamento treno', importo: 27.5, tipo: 'expense', stima: false, nelMese: 373.3, colore: '#3B9AE1' },
  ];
}

function andamento(oggi: string, solito: number | null): Andamento {
  const giorno = Number(oggi.slice(8, 10));
  const curva = Array.from({ length: giorno }, (_, i) => ({
    giorno: i + 1,
    mese: Math.round(((412.9 * (i + 1)) / giorno) * 100) / 100,
    solito: solito === null ? null : Math.round(((solito * (i + 1)) / giorno) * 100) / 100,
  }));
  return {
    spesoFinora: 412.9,
    solito,
    mesiConfronto: solito === null ? 0 : 3,
    curva,
    perCategoria: [
      { categoriaId: 'k1', mese: 210, solito: solito === null ? null : 160 },
      { categoriaId: 'k2', mese: 120.9, solito: solito === null ? null : 110 },
      { categoriaId: 'k3', mese: 82, solito: solito === null ? null : 90 },
    ],
  };
}

const consiglio: Consiglio = {
  tipo: 'categoria_sopra',
  testo: 'Questo mese la spesa è un po’ sopra il solito.',
  perche: 'Finora hai speso 210 € in spesa, di solito a questo punto sei a 160 €.',
  lezione: 'dove-vanno',
  categoriaId: 'k1',
};

const consiglioVuoto: Consiglio = {
  tipo: 'senza_dettaglio',
  testo: 'Segna qualche spesa: dopo qualche giorno ti dico come va.',
  perche: 'Non ci sono ancora abbastanza spese per un confronto.',
  lezione: 'dove-vanno',
};

function movimenti(oggi: string): Transaction[] {
  const base = { goalId: null, nota: null, createdAt: '2026-01-01T00:00:00.000Z', stima: false, accountId: 'c1' };
  const t = (id: string, giorno: number, tipo: 'expense' | 'income', importo: number, categoriaId: string, descrizione: string): Transaction => ({
    ...base,
    id,
    data: giorniFa(oggi, giorno),
    tipo,
    importo,
    categoriaId,
    descrizione,
  });
  return [
    t('t1', 0, 'expense', 1.4, 'k2', 'Caffè'),
    t('t2', 0, 'expense', 12.8, 'k2', 'Pranzo'),
    t('t3', 0, 'expense', 54.3, 'k1', 'Spesa settimanale'),
    t('t4', 1, 'expense', 38.2, 'k1', 'Spesa al supermercato'),
    t('t5', 1, 'expense', 27.5, 'k3', 'Abbonamento treno'),
    t('t6', 1, 'expense', 9, 'k2', 'Pizza'),
    t('t7', 2, 'income', 1450, 'k4', 'Stipendio'),
    t('t8', 2, 'expense', 62.4, 'k1', 'Spesa'),
    t('t9', 2, 'expense', 18.9, 'k3', 'Benzina'),
    t('t10', 2, 'expense', 4.5, 'k2', 'Gelato'),
  ];
}

function obiettivi(oggi: string): GoalWithQuotaMensile[] {
  const base = { categoriaId: null, ricorrente: false, frequenzaMesi: null, stato: 'aperto' as const, createdAt: '2026-01-01T00:00:00.000Z' };
  return [
    { ...base, id: 'g1', nome: 'Vacanza estiva', importoTarget: 1200, modalita: 'bloccato', scadenza: null, quotaMensile: null, accantonato: 300 },
    { ...base, id: 'g2', nome: 'Computer nuovo', importoTarget: 900, modalita: 'dilazionato', scadenza: giorniFa(oggi, -150), quotaMensile: 150, accantonato: 220 },
    {
      ...base,
      id: 'g3',
      nome: 'Tagliando',
      importoTarget: 250,
      modalita: 'dilazionato',
      scadenza: giorniFa(oggi, -270),
      quotaMensile: 27.78,
      accantonato: 55.56,
      accountId: 'c2',
      nomeConto: 'Risparmi',
      suConto: { accountId: 'c2', spostato: 27.78 },
      sulConto: 27.78,
      daSpostare: 27.78,
    },
  ];
}

const gruppoProva: SpostaConto = {
  accountId: 'c2',
  nomeConto: 'Risparmi',
  totale: 87.96,
  voci: [
    { tipo: 'fissa', id: 'f1', nome: 'Assicurazione auto', importo: 40.18, entro: '2027-06-12' },
    { tipo: 'cassetto', id: 'g1', nome: 'Bollo auto', importo: 13.33, entro: '2027-08-31' },
    { tipo: 'cassetto', id: 'g2', nome: 'Tagliando', importo: 27.78, entro: '2027-09-14' },
    { tipo: 'cassetto', id: 'g3', nome: 'Revisione auto', importo: 6.67, entro: '2027-12-01' },
  ],
};

function Banner() {
  return (
    <p className="bg-surface-muted px-3 py-1 text-center text-xs font-semibold uppercase tracking-[0.1em] text-ink-2">
      Dati di prova
    </p>
  );
}

export default async function AnteprimaPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();

  const { vista } = await searchParams;
  const scelta = typeof vista === 'string' ? vista : 'home';
  const oggi = oggiRomaISO();
  const dataTarget = `${giorniFa(oggi, -12)}T00:00:00.000Z`;

  if (scelta === 'in-pari') {
    return (
      <>
        <Banner />
        <InPari
          periodo={{ dal: giorniFa(oggi, 3), al: giorniFa(oggi, 1) }}
          conti={conti.map((c) => ({ id: c.id, nome: c.nome }))}
          casa={null}
          andamento={andamento(oggi, 380)}
          consiglio={consiglio}
          oggi={oggi}
        />
      </>
    );
  }

  if (scelta === 'casa' || scelta === 'casa-semplice' || scelta === 'casa-dettagli') {
    const dati = datiCasaProva(oggi, scelta === 'casa-semplice' ? 'altro' : 'gestore');
    const me = dati.casa.me.userId;
    const mese = `${oggi.slice(0, 7)}-01`;
    const pianoOra = pianoInVigore(dati.piani, mese);
    const libretto = casaHomeDati(dati, me, oggi);
    const mesiArretrati = (dati.righe[me] ?? []).filter((r) => r.mancano > 0).map((r) => r.mese);
    if (scelta === 'casa-dettagli') {
      return (
        <>
          <Banner />
          <CasaDettagli
            casa={dati.casa}
            piano={pianoDelMese(dati.piani, mese)}
            meseCorrente={mese}
            finanze={finanzeCasa(dati, [], mese)}
            origin="http://localhost:3000"
            mostraTricount
            gestisce={chiGestisce(dati.casa.household, dati.casa.members) === me}
          />
        </>
      );
    }
    if (scelta === 'casa-semplice') {
      return (
        <>
          <Banner />
          <VistaSemplice
            casa={dati.casa}
            vista={libretto.vistaSemplice}
            aggiunta={dati.aggiunta}
            contiPersonali={[]}
            debiti={dati.debiti}
            mesiArretrati={mesiArretrati}
            oggi={oggi}
          />
        </>
      );
    }
    return (
      <>
        <Banner />
        <CasaHome
          casa={dati.casa}
          libretto={libretto}
          spiegazione={dati.disponibile.spiegazione}
          vociDaParte={pianoOra ? statoVociDaParte(pianoOra.items, dati.obiettiviConAccantonato).filter((v) => v.stato === 'da_mettere') : []}
          aggiunta={dati.aggiunta}
          contiPersonali={[]}
          debiti={dati.debiti}
          mesiArretrati={mesiArretrati}
          oggi={oggi}
        />
      </>
    );
  }

  const vistePercorso: Record<string, React.ReactNode> = {
    impara: <ImparaProva oggi={oggi} />,
    lezione: <LezioneProva />,
    'primi-passi': <PrimiPassiProva />,
    'passo-imprevisti': <PassoImprevistiProva />,
    'avviso-fondi': <AvvisoFondiProva />,
    attesa: <AttesaProva oggi={oggi} />,
    ricomincia: <RicominciaProva />,
  };
  if (Object.hasOwn(vistePercorso, scelta)) {
    return (
      <>
        <Banner />
        {vistePercorso[scelta]}
      </>
    );
  }

  if (scelta === 'checkin') {
    return (
      <>
        <Banner />
        <CheckinMensile dati={checkinProva(oggi)} />
      </>
    );
  }

  if (scelta === 'storico') {
    return (
      <>
        <Banner />
        <StoricoProva transactions={movimenti(oggi)} categories={categorie} righeNeutre={[]} />
      </>
    );
  }

  if (scelta === 'sposta-conto') {
    return (
      <>
        <Banner />
        <SpostaContoProva conti={conti} gruppo={gruppoProva} />
      </>
    );
  }

  if (scelta === 'obiettivi') {
    return (
      <>
        <Banner />
        <ObiettiviProva goals={obiettivi(oggi)} categories={categorie} />
      </>
    );
  }

  if (scelta === 'conti') {
    return (
      <>
        <Banner />
        <ContiProva accounts={[...conti, { id: 'c3', nome: 'Carta prepagata', saldoAttuale: 120.3, contaInDisponibile: true, targetSaldo: 200, archiviato: false }]} />
      </>
    );
  }

  if (scelta === 'piva') {
    return (
      <>
        <Banner />
        <PivaHubProva settings={impostazioniPivaProva(oggi)} dati={datiPivaProva(oggi)} />
      </>
    );
  }

  if (scelta === 'piva-guida') {
    return (
      <>
        <Banner />
        <GuidaPivaProva conti={contiPivaProva} categorie={categoriePivaProva} />
      </>
    );
  }

  if (scelta === 'piva-scadenze') {
    const impostazioni = impostazioniPivaProva(oggi);
    return (
      <>
        <Banner />
        <ScadenzePivaProva
          scadenze={scadenzePivaProva(oggi)}
          saldoVaso={3100}
          guidataDal={impostazioni.guidataDal ?? oggi}
          anno={Number(oggi.slice(0, 4))}
          oggi={oggi}
        />
      </>
    );
  }

  const vuota = scelta === 'vuota';

  return (
    <>
      <Banner />
      <HomeDashboard
        disponibileLibero={vuota ? 0 : 1240.5}
        margineGiornaliero={vuota ? 0 : 45}
        dataTarget={dataTarget}
        accounts={vuota ? [] : conti}
        categories={categorie}
        goals={[]}
        righe={vuota ? [] : righe(oggi)}
        storico={[]}
        andamento={vuota ? { ...andamento(oggi, null), spesoFinora: 0, curva: [], perCategoria: [] } : andamento(oggi, 380)}
        consiglio={vuota ? consiglioVuoto : consiglio}
        prossimo={vuota ? null : { testo: 'Rimettiti in pari: dal 9 al 11 non hai segnato spese', href: '/in-pari', tipo: 'in_pari' }}
        prossimoDati={
          vuota
            ? null
            : {
                inPari: { dal: giorniFa(oggi, 3), al: giorniFa(oggi, 1) },
                promemoriaCasa: [{ id: 'versamento:prova', testo: 'Il tuo versamento di 390 € è da fare entro il 1 del mese.', href: '/casa' }],
                agevolazione: { id: 'agevolazione-prova', testo: "L'ISEE è scaduto il 31 dicembre: rifai la DSU.", href: '/agevolazioni' },
                sposta: [{ testo: 'Sposta 87,96 € sul Risparmi per Assicurazione auto, Bollo auto, Tagliando e Revisione auto.', href: '/anteprima?sposta=conto-c2' }],
              }
        }
        notificheAttive={null}
        chiavePubblica={null}
        oggi={oggi}
        spostaConti={vuota ? [] : [gruppoProva]}
      />
      {scelta === 'foglio' ? <ApriFoglio /> : null}
      {scelta === 'annulla' ? <AvvisoProva testo="Spesa eliminata." /> : null}
    </>
  );
}
