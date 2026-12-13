import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Trophy } from 'lucide-react';
import {
  approveGoldCampaign, closeGoldCampaign, readGoldCampaignHistory, readGoldCampaignSettings, readPublicGoldCampaign,
  recordGoldCampaignReward, restartGoldCampaign, saveGoldCampaignDraft,
} from './GoldCampaignApi';
import type { GoldCampaignSettings, GoldHistory, PublicGoldCampaign } from './GoldCampaignApi';
import { formatCount, formatSaleDate, operationError } from './operations';

function GoldProgress({ valid, goal }: { valid: number; goal: number }) {
  return <div className="ops-gold-progress">
    <strong>{formatCount(valid)} / {formatCount(goal)}</strong>
    <span>clientes validados</span>
    <progress max={goal} value={valid} aria-label={`${valid} de ${goal} clientes validados`}/>
  </div>;
}

export function GoldCampaignPublic() {
  const [campaign, setCampaign] = useState<PublicGoldCampaign | null>(null);
  useEffect(() => {
    let current = true;
    function refresh() {
      readPublicGoldCampaign().then(value => { if (current) setCampaign(value); }).catch(() => {});
    }
    refresh();
    window.addEventListener('pageshow', refresh);
    return () => { current = false; window.removeEventListener('pageshow', refresh); };
  }, []);
  if (!campaign) return null;
  return <section className="ops ops-gold-public" aria-labelledby="gold-public-title">
    <div><Trophy size={28} aria-hidden="true"/><h2 id="gold-public-title">Cliente de Oro</h2>
      <p className="ops-preline">{campaign.prize}</p>
      {campaign.status === 'goal_reached' && <p>Meta alcanzada.</p>}
      <details><summary data-digital-event="promotion">Condiciones de participación</summary><p className="ops-preline">{campaign.terms}</p></details>
    </div>
    <GoldProgress valid={campaign.valid_visits} goal={campaign.target}/>
  </section>;
}

function ParticipationHistory({ settings, revision }: { settings: GoldCampaignSettings; revision: number }) {
  const [cycle, setCycle] = useState('');
  const [offset, setOffset] = useState(0);
  const [history, setHistory] = useState<GoldHistory | null>(null);
  const [error, setError] = useState('');
  const cycleId = cycle || settings.cycle_id;
  const archived = settings.archive.find(item => item.cycle_id === cycle);

  useEffect(() => {
    let current = true;
    setError('');
    setHistory(null);
    readGoldCampaignHistory(cycleId, offset).then(result => { if (current) setHistory(result); })
      .catch(error => {
        if (current) setError(operationError(error, 'No se pudo consultar la participación.', 'panel-campanas.sql'));
      });
    return () => { current = false; };
  }, [cycleId, offset, revision]);

  return <details className="ops-card">
    <summary>Historial de participaciones</summary>
    <div className="ops-stack">
      {settings.archive.length > 0 && <label className="ops-field">Campaña<select value={cycle} onChange={event => {
        setCycle(event.target.value);
        setOffset(0);
      }}>
        <option value="">Campaña actual</option>
        {settings.archive.map(item => <option key={item.cycle_id} value={item.cycle_id}>
          {item.prize} · {formatSaleDate(item.approved_at)}
        </option>)}
      </select></label>}
      {archived && <dl className="ops-detail-grid">
        <div><dt>Cierre</dt><dd>{formatSaleDate(archived.ended_at)}</dd></div>
        <div><dt>Clientes al cierre</dt><dd>{formatCount(archived.valid_visits)} / {formatCount(archived.target)}</dd></div>
        {archived.rewarded_at && <>
          <div><dt>Ganador</dt><dd>{archived.winner_name || 'Cliente registrado'}</dd></div>
          <div><dt>Entrega</dt><dd>{formatSaleDate(archived.rewarded_at)}</dd></div>
        </>}
      </dl>}
      {error ? <p className="ops-error" role="alert">{error}</p> : !history ? <p role="status">Consultando participaciones…</p>
        : history.entries.length ? <ul className="ops-team">
          {history.entries.map(entry => <li key={entry.position}>
            <div><strong>{entry.client_name || 'Cliente registrado'}</strong><small>{formatSaleDate(entry.created_at)}</small></div>
            <span>{entry.rewarded ? 'Premio entregado' : entry.customer_position === 1 ? 'Validada' : entry.voided_at ? '' : 'Registro repetido'}
              {entry.voided_at && <small>Venta anulada</small>}</span>
          </li>)}
        </ul> : <p className="ops-muted">Todavía no hay participaciones en esta campaña.</p>}
      {history && history.total > 30 && <div className="ops-actions">
        <button type="button" className="ops-button" disabled={!offset} onClick={() => setOffset(previous => previous - 30)}>Anterior</button>
        <span>Página {offset / 30 + 1}</span>
        <button type="button" className="ops-button" disabled={offset + 30 >= history.total} onClick={() => setOffset(previous => previous + 30)}>Siguiente</button>
      </div>}
    </div>
  </details>;
}

export function GoldCampaignPanel({ revision: activity = 0, onChanged }: { revision?: number; onChanged?: () => void }) {
  const [settings, setSettings] = useState<GoldCampaignSettings | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'approve' | 'reward' | 'close' | 'restart' | null>(null);

  useEffect(() => {
    let current = true;
    readGoldCampaignSettings().then(value => { if (current) setSettings(value); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo consultar Cliente de Oro.', 'panel-campanas.sql')); });
    return () => { current = false; };
  }, [refresh, activity]);

  async function update(action: () => Promise<boolean>, success: string, failure: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!(await action())) {
        setError('La campaña cambió. Revisa el estado actualizado.');
      } else {
        setMessage(success);
        onChanged?.();
      }
      setConfirm(null);
      setSettings(await readGoldCampaignSettings());
    } catch (error) {
      setError(operationError(error, failure, 'panel-campanas.sql'));
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const data = new FormData(event.currentTarget);
    const draft = { target: Number(data.get('target')), prize: String(data.get('prize')).trim(), terms: String(data.get('terms')).trim() };
    void update(() => saveGoldCampaignDraft(settings.revision, draft), 'Borrador guardado.', 'Revisa la meta, el premio y las condiciones.');
  }

  function runConfirmation() {
    if (!settings) return;
    if (confirm === 'approve') {
      void update(() => approveGoldCampaign(settings.revision), 'Campaña publicada.', 'No se pudo aprobar la campaña.');
    } else if (confirm === 'reward' && settings.winner_sale_id) {
      const saleId = settings.winner_sale_id;
      void update(() => recordGoldCampaignReward(saleId), 'Entrega registrada.', 'No se pudo registrar la entrega.');
    } else if (confirm === 'close') {
      void update(() => closeGoldCampaign(settings.revision), 'Campaña finalizada.', 'No se pudo finalizar la campaña.');
    } else if (confirm === 'restart') {
      void update(() => restartGoldCampaign(settings.revision), 'Nueva campaña en borrador.', 'No se pudo iniciar una nueva campaña.');
    }
  }

  const confirmationTitles = {
    approve: 'Publicar la campaña', reward: 'Confirmar entrega del premio',
    close: 'Finalizar la campaña', restart: 'Crear una nueva campaña',
  };
  const confirmationButtons = {
    approve: 'Confirmar publicación', reward: 'Confirmar entrega',
    close: 'Confirmar cierre', restart: 'Crear borrador',
  };

  return <section className="ops-card ops-stack">
    <div className="ops-card-heading"><div><h2><Trophy size={21} aria-hidden="true"/> Cliente de Oro</h2>
      <p>{settings?.rewarded_at ? 'Premio entregado' : settings?.ended_at ? 'Campaña finalizada'
        : settings?.winner_sale_id ? 'Meta alcanzada' : settings?.approved_at ? 'Activa' : 'Borrador privado'}</p></div>
      {settings?.target && <GoldProgress valid={settings.valid_visits} goal={settings.target}/>}
    </div>
    {settings ? settings.approved_at ? <>
      <dl className="ops-detail-grid"><div><dt>Premio aprobado</dt><dd>{settings.prize}</dd></div>
        <div><dt>Publicación</dt><dd>{formatSaleDate(settings.approved_at)}</dd></div>
        <div><dt>Clientes restantes</dt><dd>{formatCount(Math.max(0, (settings.target ?? 0) - settings.valid_visits))}</dd></div>
        {settings.ended_at && <div><dt>Cierre</dt><dd>{formatSaleDate(settings.ended_at)}</dd></div>}
        {settings.winner_client_id && <div><dt>Cliente que alcanzó la meta</dt><dd>{settings.winner_name || 'Cliente registrado'}</dd></div>}
        {settings.rewarded_at && <div><dt>Entrega</dt><dd>{formatSaleDate(settings.rewarded_at)}</dd></div>}
      </dl>
      <p className="ops-preline">{settings.terms}</p>
      {!confirm && <div className="ops-actions">
        {settings.ended_at ? <button className="ops-button" type="button" onClick={() => setConfirm('restart')}>Nueva campaña</button>
          : settings.winner_sale_id ? <button className="admin-primary" type="button" onClick={() => setConfirm('reward')}>Registrar entrega</button>
          : <button className="ops-button" type="button" onClick={() => setConfirm('close')}>Finalizar campaña</button>}
      </div>}
    </> : <>
      <form className="ops-stack" onSubmit={save} key={settings.revision}>
        <fieldset className="ops-stack" disabled={busy || !!confirm}>
          <label className="ops-field">Meta de clientes<input name="target" type="number" min={1} max={2147483647} required defaultValue={settings.target ?? 100}/></label>
          <label className="ops-field">Premio<input name="prize" maxLength={160} required defaultValue={settings.prize ?? ''}/></label>
          <label className="ops-field">Condiciones<textarea name="terms" rows={5} maxLength={1600} required defaultValue={settings.terms ?? ''}/></label>
          <p>Cada cliente participa una vez por campaña. Recepción confirma las visitas que cumplen las condiciones. En el panel básico se admite cualquier canal de llegada. La participación que completa la meta determina quién gana.</p>
          <div className="ops-actions"><button className="ops-button" type="submit">Guardar borrador</button>
            {settings.target && <button className="admin-primary" type="button" onClick={() => setConfirm('approve')}>Revisar y publicar</button>}</div>
        </fieldset>
      </form>
    </> : error ? <div><button type="button" className="ops-button" onClick={() => { setError(''); setRefresh(value => value + 1); }}>Reintentar</button></div>
      : <p role="status" className="ops-muted">Consultando la campaña…</p>}
    {confirm && <div className="ops-confirm ops-stack">
      <h3>{confirmationTitles[confirm]}</h3>
      {confirm === 'approve' && <p className="ops-preline">{settings?.prize} · {settings?.target} clientes<br/>{settings?.terms}</p>}
      {confirm === 'reward' && <p>Confirma que entregaste el premio a {settings?.winner_name || 'la persona que alcanzó la meta'}.</p>}
      {confirm === 'close' && <p>La campaña dejará de recibir participaciones y quedará disponible en el historial.</p>}
      {confirm === 'restart' && <p>Se archivará el ciclo anterior y podrás revisar las condiciones de un nuevo borrador.</p>}
      <div className="ops-actions"><button className="admin-primary" disabled={busy} type="button" onClick={runConfirmation}>
        {busy ? 'Guardando…' : confirmationButtons[confirm]}
      </button><button className="ops-button" disabled={busy} type="button" onClick={() => setConfirm(null)}>Cancelar</button></div>
    </div>}
    {settings && <ParticipationHistory key={settings.cycle_id} settings={settings} revision={activity}/>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </section>;
}
