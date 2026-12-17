import { describe, it, expect } from 'vitest';
import { getGoalPersonale, getOpenGoals, createGoal, updateGoal, closeGoal } from '@/lib/data/goals';
import { createRecordingClient, callsOf } from '../helpers/recordingSupabase';
import { fakeSelectClient, fakeMutationClient } from '../helpers/fakeSupabase';

const row = {
  id: '1',
  nome: 'Telepass',
  importo_target: 130,
  modalita: 'bloccato',
  scadenza: null,
  categoria_id: null,
  ricorrente: false,
  frequenza_mesi: null,
  stato: 'aperto',
  created_at: '2026-02-01T00:00:00Z',
};

describe('getOpenGoals', () => {
  it('mappa le righe in oggetti BudgetGoal', async () => {
    const supabase = fakeSelectClient([row]);
    const result = await getOpenGoals(supabase);

    expect(result).toEqual([
      {
        id: '1',
        nome: 'Telepass',
        importoTarget: 130,
        modalita: 'bloccato',
        scadenza: null,
        categoriaId: null,
        ricorrente: false,
        frequenzaMesi: null,
        stato: 'aperto',
        createdAt: '2026-02-01T00:00:00Z',
        accantonaDa: undefined,
        primoGiroPieno: true,
        ruolo: null,
        accountId: null,
      },
    ]);
  });

  it('legge il conto del cassetto', async () => {
    const [g] = await getOpenGoals(fakeSelectClient([{ ...row, account_id: 'tr' }]));
    expect(g.accountId).toBe('tr');
  });
});

describe('conto del cassetto', () => {
  const input = {
    nome: 'Tagliando',
    importoTarget: 250,
    modalita: 'dilazionato' as const,
    scadenza: '2027-09-14',
    categoriaId: null,
    ricorrente: false,
    frequenzaMesi: null,
  };

  it('createGoal scrive account_id solo se passato', async () => {
    const con = createRecordingClient([row]);
    await createGoal(con.client, { ...input, accountId: 'tr' });
    expect(callsOf(con.calls[0], 'insert')[0][0]).toMatchObject({ account_id: 'tr' });
    const senza = createRecordingClient([row]);
    await createGoal(senza.client, input);
    expect(callsOf(senza.calls[0], 'insert')[0][0]).not.toHaveProperty('account_id');
  });

  it('updateGoal scrive account_id solo se passato, anche null', async () => {
    const con = createRecordingClient([row]);
    await updateGoal(con.client, '1', { ...input, accountId: null });
    expect(callsOf(con.calls[0], 'update')[0][0]).toMatchObject({ account_id: null });
    const senza = createRecordingClient([row]);
    await updateGoal(senza.client, '1', input);
    expect(callsOf(senza.calls[0], 'update')[0][0]).not.toHaveProperty('account_id');
  });
});

describe('createGoal', () => {
  it('inserisce e ritorna l\'obiettivo mappato', async () => {
    const supabase = fakeMutationClient(row);
    const result = await createGoal(supabase, {
      nome: 'Telepass',
      importoTarget: 130,
      modalita: 'bloccato',
      scadenza: null,
      categoriaId: null,
      ricorrente: false,
      frequenzaMesi: null,
    });

    expect(result.nome).toBe('Telepass');
  });
});

describe('createGoal accantona_da', () => {
  const input = {
    nome: 'Telepass',
    importoTarget: 130,
    modalita: 'bloccato' as const,
    scadenza: null,
    categoriaId: null,
    ricorrente: false,
    frequenzaMesi: null,
  };

  it('scrive accantona_da quando passato', async () => {
    const { client, calls } = createRecordingClient([row]);
    await createGoal(client, { ...input, accantonaDa: '2026-11-09' });
    expect(callsOf(calls[0], 'insert')[0][0]).toMatchObject({ accantona_da: '2026-11-09' });
  });

  it('senza il campo scrive accantona_da null', async () => {
    const { client, calls } = createRecordingClient([row]);
    await createGoal(client, input);
    expect(callsOf(calls[0], 'insert')[0][0]).toMatchObject({ accantona_da: null });
  });
});

describe('updateGoal', () => {
  it('aggiorna e ritorna l\'obiettivo mappato', async () => {
    const supabase = fakeMutationClient(row);
    const result = await updateGoal(supabase, '1', {
      nome: 'Telepass',
      importoTarget: 150,
      modalita: 'bloccato',
      scadenza: null,
      categoriaId: null,
      ricorrente: false,
      frequenzaMesi: null,
    });

    expect(result.nome).toBe('Telepass');
  });
});

describe('closeGoal', () => {
  it('non lancia errori quando la scrittura va a buon fine', async () => {
    const supabase = fakeMutationClient(null);
    await expect(closeGoal(supabase, '1')).resolves.toBeUndefined();
  });
});

describe('ruolo obiettivo', () => {
  it('mappa ruolo, null se assente', async () => {
    const result = await getOpenGoals(fakeSelectClient([{ ...row, ruolo: 'imprevisti' }, row]));
    expect(result.map((g) => g.ruolo)).toEqual(['imprevisti', null]);
  });

  it('createGoal scrive ruolo e lo legge', async () => {
    const { client, calls } = createRecordingClient([{ ...row, ruolo: 'imprevisti' }]);
    const g = await createGoal(client, {
      nome: 'Imprevisti', importoTarget: 200, modalita: 'bloccato', scadenza: null,
      categoriaId: null, ricorrente: false, frequenzaMesi: null, ruolo: 'imprevisti',
    });
    expect((callsOf(calls[0], 'insert')[0][0] as { ruolo: string }).ruolo).toBe('imprevisti');
    expect((callsOf(calls[0], 'select')[0][0] as string)).toContain('ruolo');
    expect(g.ruolo).toBe('imprevisti');
  });
});

describe('getGoalPersonale', () => {
  it('cerca per id, solo fra gli obiettivi personali dell utente, aperti o chiusi', async () => {
    const { client, calls } = createRecordingClient([{ ...row, stato: 'chiuso', ruolo: 'imprevisti' }]);
    const g = await getGoalPersonale(client, 'g1', 'u1');
    expect(g).toMatchObject({ id: '1', stato: 'chiuso', ruolo: 'imprevisti' });
    expect(callsOf(calls[0], 'is')[0]).toEqual(['household_id', null]);
    expect(callsOf(calls[0], 'eq')).toEqual([['id', 'g1'], ['user_id', 'u1']]);
  });

  it('non trovato: null', async () => {
    const { client } = createRecordingClient([]);
    expect(await getGoalPersonale(client, 'g1', 'u1')).toBeNull();
  });
});
