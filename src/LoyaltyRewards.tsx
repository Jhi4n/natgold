import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Gift } from 'lucide-react';
import { getCheckoutCatalog } from './commerce';
import type { CatalogService } from './commerce';
import { supabase } from './content';
import { formatSaleDate, operationError } from './operations';

export type RewardProgress = {
  enabled: boolean; reward_label: string | null; paid_services: number; stamps: number;
  available: number; redemptions: { date: string; reward: string }[];
};
type RewardSettings = {
  revision: number; enabled: boolean; paid_services: number; reward_label: string | null;
  service_id: number | null; started_at: string | null;
};

async function request<T>(name: string, args?: Record<string, unknown>) {
  if (!supabase) throw new Error('Supabase no está configurado');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export function LoyaltyStampCard({ progress }: { progress: RewardProgress }) {
  if (!progress.enabled && !progress.redemptions.length) return null;
  return <section className="ops-card ops-stack"><h2><Gift size={19} aria-hidden="true"/> Tarjeta de sellos</h2>
    {progress.enabled && <>
      <p>{progress.reward_label}</p>
      <p>{progress.available ? `Beneficios disponibles: ${progress.available}` : `${progress.stamps} de ${progress.paid_services} visitas pagadas`}</p>
      <div className="ops-stamps" aria-hidden="true">
        {Array.from({ length: progress.paid_services }, (_, index) =>
          <span data-filled={index < progress.stamps || undefined} key={index}>{index < progress.stamps ? <Check size={17}/> : index + 1}</span>)}
        <span data-prize="" data-filled={progress.available > 0 || undefined}><Gift size={19}/></span>
      </div>
    </>}
    {!!progress.redemptions.length && <details><summary>Canjes registrados</summary>
      <ul className="ops-recent">{progress.redemptions.map((item, index) => <li key={item.date + index}>
        <strong>{item.reward}</strong><small>{formatSaleDate(item.date)}</small>
      </li>)}</ul>
    </details>}
  </section>;
}

export function LoyaltyRewardsForClient({ clientId, revision = 0, onRedeemed }: {
  clientId: string; revision?: number; onRedeemed?: () => void;
}) {
  const [progress, setProgress] = useState<RewardProgress | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    let active = true;
    setProgress(null);
    setError('');
    setConfirmation(null);
    request<RewardProgress>('get_mvp_client_rewards', { p_client: clientId }).then(value => { if (active) setProgress(value); })
      .catch(error => { if (active && error?.code !== 'PGRST202') setError(operationError(error, 'No se pudo consultar la tarjeta de sellos.', 'panel-fidelidad.sql')); });
    return () => { active = false; };
  }, [clientId, revision]);

  async function redeem() {
    if (!confirmation || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      setProgress(await request<RewardProgress>('redeem_mvp_loyalty_reward', { p_id: confirmation, p_client: clientId }));
      setConfirmation(null);
      setMessage('Canje registrado.');
      onRedeemed?.();
    } catch (error) {
      setError(operationError(error, 'El beneficio no está disponible o ya se canjeó.', 'panel-fidelidad.sql'));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <>
    {progress && <LoyaltyStampCard progress={progress}/>}
    {!!progress?.available && !confirmation && <div><button className="ops-button" type="button" onClick={() => { setMessage(''); setConfirmation(crypto.randomUUID()); }}>Registrar canje</button></div>}
    {confirmation && <div className="ops-confirm ops-stack"><p>Confirma la entrega de {progress?.reward_label} a este cliente.</p>
      <div className="ops-actions"><button className="admin-primary" type="button" disabled={busy} onClick={() => void redeem()}>{busy ? 'Registrando…' : 'Confirmar canje'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setConfirmation(null)}>Cancelar</button></div>
    </div>}
    {error && <p role="alert" className="ops-error">{error}</p>}
    {message && <p role="status" className="ops-success">{message}</p>}
  </>;
}

export function LoyaltyRewardSettings() {
  const [settings, setSettings] = useState<RewardSettings | null>(null);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([request<RewardSettings>('get_mvp_loyalty_reward_settings'), getCheckoutCatalog()])
      .then(([value, catalog]) => { if (active) { setSettings(value); setServices(catalog.services); } })
      .catch(error => { if (active) setError(operationError(error, 'No se pudieron cargar las reglas de la tarjeta.', 'panel-fidelidad.sql')); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy) return;
    const data = new FormData(event.currentTarget);
    const service = String(data.get('service'));
    const serviceId = service ? Number(service) : null;
    const paid = Number(data.get('paid'));
    const enabled = data.has('enabled');
    const label = String(data.get('reward')).trim();
    setError('');
    if (enabled && !label) { setError('Escribe el premio antes de habilitar los canjes.'); return; }
    if (settings.started_at && (paid !== settings.paid_services || serviceId !== settings.service_id) && !data.has('confirm')) {
      setError('Confirma el inicio de un nuevo ciclo para cambiar la meta o el servicio.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      setSettings(await request<RewardSettings>('save_mvp_loyalty_reward_settings', {
        p_revision: settings.revision, p_enabled: enabled, p_paid: paid, p_label: label || null, p_service: serviceId,
      }));
      setMessage('Tarjeta de sellos actualizada.');
    } catch (error) {
      setError(operationError(error, 'No se pudieron guardar las reglas.', 'panel-fidelidad.sql'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="ops-card ops-stack"><h2>Reglas de la tarjeta de sellos</h2>
    {settings ? <form className="ops-stack" key={settings.revision} onSubmit={save}>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Visitas pagadas por premio<input name="paid" type="number" min={1} max={20} defaultValue={settings.paid_services} required/></label>
        <label>Servicio elegible<select name="service" defaultValue={settings.service_id ?? ''}>
          <option value="">Cualquier servicio pagado</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
        </select></label>
        <label>Premio<input name="reward" defaultValue={settings.reward_label ?? ''} maxLength={160}/></label>
        <label className="ops-check"><input name="enabled" type="checkbox" defaultChecked={settings.enabled}/> Mostrar sellos y habilitar canjes</label>
      </fieldset>
      {settings.started_at && <label className="ops-check"><input name="confirm" type="checkbox"/> Iniciar un nuevo ciclo si cambio la meta o el servicio</label>}
      <p>Cuenta una visita por venta pagada, desde el inicio de cada ciclo. El historial de canjes se conserva.</p>
      <div><button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar reglas'}</button></div>
    </form> : !error && <p role="status">Cargando reglas…</p>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </section>;
}
