'use client';

import { SpostaContoFoglio } from '../sposta/SpostaContoFoglio';
import type { SpostaConto } from '@/lib/calculations/spostaSulConto';
import type { Account } from '@/lib/types';

// Solo per l'anteprima: il foglio del bonifico unico, aperto, senza scrivere niente.
export function SpostaContoProva({ conti, gruppo }: { conti: Account[]; gruppo: SpostaConto }) {
  return <SpostaContoFoglio conti={conti} gruppo={gruppo} daAccountId={conti[0]?.id} onFatto={() => {}} onClose={() => {}} />;
}
