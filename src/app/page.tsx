import { createClient } from '@/lib/supabase/server';
import { conUtente } from '@/lib/utenteOLogin';
import { loadHomeData } from '@/lib/loadHomeData';
import { oggiRomaISO } from '@/lib/calculations/casa/oggi';
import { registraDovuti } from '@/lib/data/speseFisse';
import { chiaviVapid } from '@/lib/chiaviVapid';
import { HomeDashboard } from './HomeDashboard';

export default async function HomePage() {
  const supabase = await createClient();
  // I dati partono insieme alla verifica dell'utente, non dopo.
  const adesso = new Date();
  // Prima si registra quello che è uscito da solo, poi le letture lo trovano. Se non riesce la Home si apre lo stesso.
  await registraDovuti(supabase, oggiRomaISO(adesso)).catch(() => {});
  const { user, dati: data } = await conUtente(supabase, (id) => loadHomeData(supabase, adesso, id));

  return (
    <HomeDashboard
      disponibileLibero={data.disponibileLibero}
      margineGiornaliero={data.margineGiornaliero}
      dataTarget={data.dataTarget.toISOString()}
      accounts={data.accounts}
      categories={data.categories}
      goals={data.goals}
      casa={data.casa}
      piva={data.piva}
      pivaNonLetta={data.pivaNonLetta}
      righe={data.righe}
      storico={data.storico}
      andamento={data.andamento}
      consiglio={data.consiglio}
      prossimo={data.prossimo}
      prossimoDati={data.prossimoDati}
      riservaRientri={data.riservaRientri}
      riservaFisse={data.riservati.fisse}
      fisseDaSpostare={data.fisseDaSpostare}
      spostaConti={data.spostaConti}
      usciteOggi={data.usciteOggi}
      fisseRegistrate={data.fisseRegistrate}
      rientriConti={data.rientriConti}
      rientri={data.rientri}
      notificheAttive={data.notificheAttive}
      primiPassi={data.primiPassi}
      lezioneDelGiorno={data.lezioneDelGiorno}
      chiavePubblica={chiaviVapid()?.pubblica ?? null}
      meUserId={user.id}
      oggi={oggiRomaISO()}
    />
  );
}
