import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Plus } from 'lucide-react';
import {ComboEditor} from './ComboEditor';
import { getCheckoutCatalog, savePaymentMethods, saveService } from './commerce';
import type { CatalogService } from './commerce';
import { LoyaltySettings } from './Loyalty';
import { LoyaltyRewardSettings } from './LoyaltyRewards';
import { GoldCampaignPanel } from './GoldCampaign';
import { formatMoney, operationError, payments } from './operations';
import type { Payment } from './operations';
import { getBusinessSettings, saveBusinessSettings } from './panelSettings';
import type { BusinessSettings } from './panelSettings';
import { moduleLabels, readPanelModules, savePanelModule } from './panelAccess';
import type { Module } from './panelAccess';
import { posCategories } from './quickSaleApi';

const requestError = (error: unknown, fallback: string, file = 'panel-configuracion.sql') => operationError(error, fallback, file);

function BusinessForm() {
  const [current, setCurrent] = useState<BusinessSettings | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    getBusinessSettings().then(value => { if (active) setCurrent(value); })
      .catch(error => { if (active) setError(requestError(error, 'No se pudo cargar la información del negocio.')); });
    return () => { active = false; };
  }, [attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || busy) return;
    const form = new FormData(event.currentTarget);
    const read = (field: string) => String(form.get(field)).trim();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setCurrent(await saveBusinessSettings(current.revision, {
        name: read('name'), address: read('address'), hours: read('hours'), maps: read('maps'),
        phone: read('phone'), whatsapp: read('whatsapp'), instagram: read('instagram'),
      }));
      setMessage('Información del negocio actualizada.');
    } catch (error) {
      setError(requestError(error, 'Revisa el formato del teléfono y los enlaces del negocio.'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="ops-card ops-stack">
    <h2>Información del negocio</h2>
    {current ? <form className="ops-stack" key={current.revision} onSubmit={save}>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Nombre comercial<input name="name" defaultValue={current.name} required maxLength={100}/></label>
        <label>Dirección<input name="address" defaultValue={current.address} maxLength={220}/></label>
        <label>Horario<textarea name="hours" defaultValue={current.hours} rows={2} maxLength={240}/></label>
        <label>Google Maps<input name="maps" type="url" defaultValue={current.maps}/></label>
        <label>Teléfono con código de país<input name="phone" type="tel" defaultValue={current.phone} maxLength={16} placeholder="+593"/></label>
        <label>WhatsApp con código de país<input name="whatsapp" inputMode="numeric" defaultValue={current.whatsapp} maxLength={15} placeholder="593"/></label>
        <label>Instagram<input name="instagram" type="url" defaultValue={current.instagram}/></label>
      </fieldset>
      <div><button type="submit" className="admin-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar información'}</button></div>
    </form> : !error ? <p role="status">Cargando información…</p>
      : <div><button type="button" className="ops-button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></div>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </section>;
}

function CatalogSettings({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof getCheckoutCatalog>> | null>(null);
  const [editing, setEditing] = useState<CatalogService | 'new' | null>(null);
  const [composition,setComposition]=useState<CatalogService|null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    getCheckoutCatalog().then(value => { if (active) setCatalog(value); }).catch(error => {
      if (active) setError(requestError(error, 'No se pudo cargar el catálogo y los medios de pago.', 'panel-operaciones.sql'));
    });
    return () => { active = false; };
  }, [revision]);

  async function update(action: () => Promise<unknown>, description: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(description);
      onChanged();
    } catch (error) {
      setError(requestError(error, 'No se pudo guardar la configuración. Verifica los valores ingresados.', 'panel-ventas.sql'));
    } finally {
      setBusy(false);
    }
  }

  function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    const price = String(data.get('price')).trim();
    const existing = editing === 'new' ? null : editing;
    const slug = existing?.slug ?? name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    void update(async () => {
      await saveService({ id: existing?.id ?? null, slug, name, active: data.has('active'),
        price: price === '' ? null : Number(price), duration_minutes: Number(data.get('duration')),
        item_kind: String(data.get('kind')) as 'service' | 'product', product_commission_percent: Number(data.get('productCommission')),
        pos_category:String(data.get('category')) as CatalogService['pos_category'],price_mode:String(data.get('mode')) as CatalogService['price_mode'],
        reference_price:String(data.get('reference'))===''?null:Number(data.get('reference')),
        minimum_price:String(data.get('minimum'))===''?null:Number(data.get('minimum')),pos_featured:data.has('featured'),pos_note:String(data.get('note')).trim()||null });
      setEditing(null);
    }, 'Concepto del catálogo guardado.');
  }

  function submitPayments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selected = new FormData(event.currentTarget).getAll('payment') as Payment[];
    if (!selected.length) { setError('Selecciona al menos un método de pago.'); return; }
    void update(() => savePaymentMethods(selected), 'Métodos de pago actualizados.');
  }

  const draft = editing === 'new' ? null : editing;
  return <div className="ops-stack">
    <section className="ops-card ops-stack">
      <div className="ops-card-heading"><h2>Catálogo de servicios y productos</h2>
        <button type="button" className="ops-button" disabled={busy || !catalog} onClick={() => setEditing('new')}><Plus size={17} aria-hidden="true"/> Nuevo concepto</button>
      </div>
      {!catalog && !error && <p role="status">Cargando catálogo…</p>}
      {catalog && <div className="ops-table-wrap" tabIndex={0} aria-label="Catálogo">
        <table><thead><tr><th>Servicio</th><th>Precio</th><th>Duración</th><th>Estado</th><th>Edición</th></tr></thead>
          <tbody>{catalog.services.map(service => <tr key={service.id}>
            <td><strong>{service.name}</strong><small>{service.item_kind === 'product' ? `Producto · Comisión ${service.product_commission_percent ?? 0}%` : 'Servicio'}</small>{service.pos_note&&<small>{service.pos_note}</small>}</td><td>{service.price == null ? service.item_kind === 'product' ? 'Por configurar' : 'Precio variable' : formatMoney(service.price)}</td>
            <td>{service.item_kind === 'product' ? 'No aplica' : `${service.duration_minutes} min`}</td><td>{service.active ? 'Activo' : 'Inactivo'}</td>
            <td><div className="ops-actions"><button type="button" className="ops-button" disabled={busy} onClick={() => setEditing(service)}>Editar</button>
              {service.item_kind!=='product'&&<button type="button" className="ops-button" disabled={busy} onClick={()=>{setComposition(service);setEditing(null);}}>Composición</button>}</div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    {composition&&catalog&&<ComboEditor key={composition.id} item={composition} catalog={catalog.services} onClose={()=>setComposition(null)} onSaved={()=>{setComposition(null);setMessage('Composición actualizada para los siguientes cobros.');onChanged();}}/>}
    {editing && <form className="ops-card ops-stack" key={draft?.id ?? 'new'} onSubmit={submitService}>
      <h2>{draft ? 'Editar concepto' : 'Nuevo concepto'}</h2>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Nombre<input name="name" maxLength={100} defaultValue={draft?.name} required/></label>
        <label>Tipo<select name="kind" defaultValue={draft?.item_kind ?? 'service'}><option value="service">Servicio</option><option value="product">Producto</option></select></label>
        <label>Categoría de caja<select name="category" defaultValue={draft?.pos_category??(draft?.item_kind==='product'?'other':'cuts')}>
          {Object.entries(posCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Forma de indicar el precio<select name="mode" defaultValue={draft?.combo_tier!=null?'fixed':draft?.price_mode??(draft?.price==null?'manual':'fixed')}>
          <option value="manual" disabled={draft?.combo_tier!=null}>Precio variable al cobrar</option><option value="fixed">Tarifa fija</option><option value="from" disabled={draft?.combo_tier!=null}>Desde un precio mínimo</option></select></label>
        <label>Precio base (USD)<input name="price" type="number" min={draft?.combo_tier!=null?'.01':'0'} step=".01" max="999999.99" required={draft?.combo_tier!=null} defaultValue={draft?.price ?? ''}/><small>{draft?.combo_tier!=null?'Precio cerrado del combo; sus elecciones no añaden cargos.':'Déjalo vacío para que el administrador indique el importe en cada cobro.'}</small></label>
        <label>Duración del servicio en minutos<input name="duration" type="number" min="1" max="600" defaultValue={draft?.duration_minutes || 30} required/></label>
        <label>Comisión por producto (%)<input name="productCommission" type="number" min="0" max="100" step=".01" defaultValue={draft?.product_commission_percent ?? 0}/><small>Solo para productos. Los servicios usan la comisión del barbero.</small></label>
        <label>Precio de referencia (USD)<input name="reference" type="number" min="0" step=".01" max="999999.99" defaultValue={draft?.reference_price??''}/></label>
        <label>Precio mínimo si es «Desde» (USD)<input name="minimum" type="number" min="0" step=".01" max="999999.99" defaultValue={draft?.minimum_price??''}/></label>
        <label>Nota del catálogo<input name="note" maxLength={500} defaultValue={draft?.pos_note??''}/></label>
        <label className="ops-check"><input name="featured" type="checkbox" defaultChecked={draft?.pos_featured??false}/> Destacado en caja</label>
        <label className="ops-check"><input name="active" type="checkbox" defaultChecked={draft?.active ?? true}/> Disponible en recepción</label>
      </fieldset>
      <div className="ops-actions"><button type="submit" className="admin-primary" disabled={busy}>Guardar concepto</button>
        <button type="button" className="ops-button" onClick={() => setEditing(null)} disabled={busy}>Cancelar</button></div>
    </form>}
    {catalog && <form className="ops-card ops-stack" onSubmit={submitPayments} key={catalog.payment_methods.join(',')}>
      <h2>Métodos de pago</h2>
      <fieldset className="ops-grid" disabled={busy}>
        {Object.entries(payments).map(([method, label]) => <label className="ops-check" key={method}>
          <input type="checkbox" name="payment" value={method} defaultChecked={catalog.payment_methods.includes(method as Payment)}/>{label}
        </label>)}
      </fieldset>
      <div><button className="admin-primary" type="submit" disabled={busy}>Guardar métodos</button></div>
    </form>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </div>;
}

function ModuleSettings({ onChanged }: { onChanged: () => void }) {
  const [modules, setModules] = useState<Partial<Record<Module, boolean>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setError(''); readPanelModules().then(value => { if (active) setModules(value); })
    .catch(error => { if (active) setError(requestError(error, 'No se pudieron consultar los módulos.', 'panel-basico.sql')); });
    return () => { active = false; }; }, [attempt]);
  async function toggle(key: Module, enabled: boolean) {
    if (busy) return; setBusy(true); setError('');
    try { await savePanelModule(key, enabled); setModules(await readPanelModules()); onChanged(); }
    catch (error) { setError(requestError(error, 'No se pudo cambiar el módulo.', 'panel-basico.sql')); }
    finally { setBusy(false); }
  }
  return <section className="ops-card ops-stack"><h2>Módulos habilitados</h2>
    <p>Administra las funciones opcionales y los accesos operativos de recepción.</p>
    {modules?.commercial_center&&<p>Las ofertas, pruebas y licencias adicionales se administran en <a href="#plataforma">Plataforma comercial</a>. Estos flags no sustituyen una contratación.</p>}
    {modules ? Object.entries(moduleLabels).filter(([key]) => !['basic_dashboard','website_impact','commercial_center','commercial_platform','commercial_reports','crm_insights','commission_insights'].includes(key)&&!(modules.commercial_center&&key==='extended_sales_analysis')).map(([key, label]) => <label className="ops-check" key={key}>
      <input type="checkbox" checked={modules[key as Module] === true} disabled={busy || ['configuration', 'cash_management', 'accounting'].includes(key)}
        onChange={event => void toggle(key as Module, event.target.checked)}/>{label}</label>) : !error && <p role="status">Consultando módulos…</p>}
    {error && <p className="ops-error" role="alert">{error} <button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
  </section>;
}

export function AdminSettings({ revision, developer, onChanged, archive, section }: {
  revision: number; developer: boolean; onChanged: () => void; archive?: ReactNode; section?: string;
}) {
  const tabs = [['business', 'Negocio'], ['catalog', 'Catálogo y pagos'], ['campaign', 'Cliente de Oro'], ['loyalty', 'Fidelización'], ['modules', 'Módulos']] as const;
  const [tab, setTab] = useState<typeof tabs[number][0]>('business');
  useEffect(() => { if (section === 'fidelidad') setTab('loyalty'); }, [section]);
  return <div className="ops ops-stack">
    <div className="ops-actions" aria-label="Áreas de configuración">{tabs.filter(([id]) => developer || !['modules','loyalty'].includes(id)).map(([id, label]) =>
      <button className="ops-button" key={id} type="button" aria-pressed={id === tab} onClick={() => setTab(id)}>{label}</button>)}
      <a className="ops-button" href="#equipo">Usuarios</a>
    </div>
    {tab === 'business' && <><BusinessForm/>{archive}</>}
    {tab === 'catalog' && <CatalogSettings revision={revision} onChanged={onChanged}/>}
    {tab === 'campaign' && <GoldCampaignPanel revision={revision} onChanged={onChanged}/>}
    {tab === 'loyalty' && developer && <><LoyaltySettings/><LoyaltyRewardSettings/></>}
    {tab === 'modules' && developer && <ModuleSettings onChanged={onChanged}/>}
  </div>;
}
