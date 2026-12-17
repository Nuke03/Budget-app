import { euroInFrase } from '../format';
import { prossimoAddebito, testoSpostaFissa, type SpesaFissa } from './speseFisse';

// Una voce di un bonifico verso un conto: un cassetto o una spesa fissa, con quanto le tocca.
export interface VoceSposta {
  tipo: 'cassetto' | 'fissa';
  id: string;
  nome: string;
  importo: number;
  // Quando servono i soldi (scadenza del cassetto, prossimo addebito della spesa): decide l'ordine.
  entro: string | null;
}

// Tutto quello che va spostato su un conto: un bonifico solo.
export interface SpostaConto {
  accountId: string;
  nomeConto: string;
  totale: number;
  voci: VoceSposta[];
  // Solo con una spesa fissa sola: la sua frase di sempre.
  fissa?: { voce: SpesaFissa; rata: number; mesi: number };
}

const centesimi = (n: number) => Math.round((n + Number.EPSILON) * 100);

function primaLePiuVicine(a: VoceSposta, b: VoceSposta): number {
  if (a.entro === b.entro) return 0;
  if (a.entro === null) return 1;
  if (b.entro === null) return -1;
  return a.entro < b.entro ? -1 : 1;
}

// Raggruppa per conto i cassetti e le spese fisse con qualcosa da spostare. I conti che non ci sono più si
// saltano. I gruppi vanno dalla voce più vicina; dentro un gruppo, le voci dalla più vicina.
export function spostaPerConto(
  cassetti: { goal: { id: string; nome: string; scadenza: string | null; suConto?: { accountId: string } | null }; daSpostare: number }[],
  fisse: { voce: SpesaFissa; rata: number; mesi: number }[],
  conti: { id: string; nome: string }[],
  oggi: string
): SpostaConto[] {
  const perConto = new Map<string, { voci: VoceSposta[]; fisse: typeof fisse }>();
  const aggiungi = (accountId: string, voce: VoceSposta, fissa?: (typeof fisse)[number]) => {
    if (!conti.some((c) => c.id === accountId) || centesimi(voce.importo) <= 0) return;
    const g = perConto.get(accountId) ?? { voci: [], fisse: [] };
    g.voci.push(voce);
    if (fissa) g.fisse.push(fissa);
    perConto.set(accountId, g);
  };
  for (const c of cassetti) {
    const accountId = c.goal.suConto?.accountId;
    if (!accountId) continue;
    aggiungi(accountId, { tipo: 'cassetto', id: c.goal.id, nome: c.goal.nome, importo: c.daSpostare, entro: c.goal.scadenza });
  }
  for (const f of fisse) {
    if (!f.voce.accountId) continue;
    aggiungi(f.voce.accountId, { tipo: 'fissa', id: f.voce.id, nome: f.voce.nome, importo: f.rata, entro: prossimoAddebito(f.voce, oggi) }, f);
  }
  return [...perConto.entries()]
    .map(([accountId, g]) => {
      const voci = [...g.voci].sort(primaLePiuVicine);
      const gruppo: SpostaConto = {
        accountId,
        nomeConto: conti.find((c) => c.id === accountId)!.nome,
        totale: voci.reduce((t, v) => t + centesimi(v.importo), 0) / 100,
        voci,
      };
      if (voci.length === 1 && g.fisse.length === 1) gruppo.fissa = g.fisse[0];
      return gruppo;
    })
    .sort((a, b) => primaLePiuVicine(a.voci[0], b.voci[0]));
}

function elenco(nomi: string[]): string {
  return nomi.length <= 1 ? (nomi[0] ?? '') : `${nomi.slice(0, -1).join(', ')} e ${nomi[nomi.length - 1]}`;
}

// La frase della Home e della notifica, una per conto. Una spesa fissa da sola tiene la sua frase di sempre.
// `chiave` distingue le schede già avvisate dalle notifiche.
export function schedeSposta(gruppi: SpostaConto[], oggi: string): { chiave: string; testo: string; href: string }[] {
  return gruppi.map((g) => {
    if (g.fissa) {
      const prossimo = prossimoAddebito(g.fissa.voce, oggi);
      if (prossimo) {
        return {
          chiave: g.fissa.voce.id,
          testo: testoSpostaFissa(g.fissa, g.nomeConto, prossimo),
          href: `/?sposta=fissa-${g.fissa.voce.id}`,
        };
      }
    }
    return {
      chiave: `conto-${g.accountId}`,
      testo: `Sposta ${euroInFrase(g.totale)} sul ${g.nomeConto} per ${elenco(g.voci.map((v) => v.nome))}.`,
      href: `/?sposta=conto-${g.accountId}`,
    };
  });
}

// Un bonifico di `importo` diviso fra le voci, dalla più vicina, ognuna fino alla sua parte. Oltre il totale
// non si va. Torna solo le voci che ricevono qualcosa.
export function dividiImporto(voci: VoceSposta[], importo: number): VoceSposta[] {
  if (!Number.isFinite(importo)) return [];
  let resto = centesimi(importo);
  const out: VoceSposta[] = [];
  for (const v of voci) {
    if (resto <= 0) break;
    const parte = Math.min(resto, centesimi(v.importo));
    if (parte <= 0) continue;
    out.push({ ...v, importo: parte / 100 });
    resto -= parte;
  }
  return out;
}
