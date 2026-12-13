import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Trophy } from 'lucide-react';
import {
  approveGoldCampaign, readGoldCampaignSettings, readPublicGoldCampaign, recordGoldCampaignReward, saveGoldCampaignDraft,
} from './GoldCampaignApi';
import type { GoldCampaignSettings, PublicGoldCampaign } from './GoldCampaignApi';
import { formatCount, formatSaleDate, operationError } from './operations';

function GoldProgress({ valid, goal }: { valid: number; goal: number }) {
  return <div className="ops-gold-progress">
    <strong>{formatCount(valid)} / {formatCount(goal)}</strong>
    <span>visitas validadas</span>
    <progress max={goal} value={valid} aria-label={`${valid} de ${goal} visitas validadas`}/>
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
      <details><summary>Condiciones de participación</summary><p className="ops-preline">{campaign.terms}</p></details>
    </div>
    <GoldProgress valid={campaign.valid_visits} goal={campaign.target}/>
  </section>;
}

export function GoldCampaignPanel({ revision: activity = 0, onChanged }: { revision?: number; onChanged?: () => void }) {
  const [settings, setSettings] = useState<GoldCampaignSettings | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'approve' | 'reward' | null>(null);

  useEffect(() => {
    let current = true;
    readGoldCampaignSettings().then(value => { if (current) setSettings(value); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo consultar Cliente de Oro.', 'cliente-oro.sql')); });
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
      setError(operationError(error, failure, 'cliente-oro.sql'));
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
    }
  }

  return <section className="ops-card ops-stack">
    <div className="ops-card-heading"><div><h2><Trophy size={21} aria-hidden="true"/> Cliente de Oro</h2>
      <p>{settings?.rewarded_at ? 'Premio entregado' : settings?.approved_at ? 'Campaña aprobada' : 'Borrador privado'}</p></div>
      {settings?.target && <GoldProgress valid={settings.valid_visits} goal={settings.target}/>}
    </div>
    {settings ? settings.approved_at ? <>
      <dl className="ops-detail-grid"><div><dt>Premio aprobado</dt><dd>{settings.prize}</dd></div>
        <div><dt>Publicación</dt><dd>{formatSaleDate(settings.approved_at)}</dd></div>
        {settings.winner_client_id && <div><dt>Cliente que alcanzó la meta</dt><dd>{settings.winner_name || 'Cliente registrado'}</dd></div>}
        {settings.rewarded_at && <div><dt>Entrega</dt><dd>{formatSaleDate(settings.rewarded_at)}</dd></div>}
      </dl>
      <p className="ops-preline">{settings.terms}</p>
      {settings.winner_sale_id && !settings.rewarded_at && !confirm && <div><button className="admin-primary" type="button"
        onClick={() => setConfirm('reward')}>Registrar entrega</button></div>}
    </> : <>
      <form className="ops-stack" onSubmit={save} key={settings.revision}>
        <fieldset className="ops-stack" disabled={busy || !!confirm}>
          <label className="ops-field">Meta de visitas<input name="target" type="number" min={1} max={2147483647} required defaultValue={settings.target ?? ''}/></label>
          <label className="ops-field">Premio<input name="prize" maxLength={160} required defaultValue={settings.prize ?? ''}/></label>
          <label className="ops-field">Condiciones<textarea name="terms" rows={5} maxLength={1600} required defaultValue={settings.terms ?? ''}/></label>
          <p>El cliente de la visita válida que complete la meta gana. Recepción debe marcar las ventas elegibles que lleguen por la web.</p>
          <div className="ops-actions"><button className="ops-button" type="submit">Guardar borrador</button>
            {settings.target && <button className="admin-primary" type="button" onClick={() => setConfirm('approve')}>Revisar y publicar</button>}</div>
        </fieldset>
      </form>
    </> : error ? <div><button type="button" className="ops-button" onClick={() => { setError(''); setRefresh(value => value + 1); }}>Reintentar</button></div>
      : <p role="status" className="ops-muted">Consultando la campaña…</p>}
    {confirm && <div className="ops-confirm ops-stack">
      <h3>{confirm === 'approve' ? 'Publicar la campaña' : 'Confirmar entrega del premio'}</h3>
      {confirm === 'approve' ? <p className="ops-preline">{settings?.prize} · {settings?.target} visitas<br/>{settings?.terms}</p>
        : <p>Confirma que entregaste el premio a {settings?.winner_name || 'la persona que alcanzó la meta'}.</p>}
      <div className="ops-actions"><button className="admin-primary" disabled={busy} type="button" onClick={runConfirmation}>
        {busy ? 'Guardando…' : confirm === 'approve' ? 'Confirmar publicación' : 'Confirmar entrega'}
      </button><button className="ops-button" disabled={busy} type="button" onClick={() => setConfirm(null)}>Cancelar</button></div>
    </div>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </section>;
}
