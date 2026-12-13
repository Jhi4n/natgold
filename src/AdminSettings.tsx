import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { getCheckoutCatalog, savePaymentMethods, saveService } from './commerce';
import type { CatalogService } from './commerce';
import { LoyaltySettings } from './Loyalty';
import { LoyaltyRewardSettings } from './LoyaltyRewards';
import { formatMoney, operationError, payments } from './operations';
import type { Payment } from './operations';
import { getBusinessSettings, listTeam, saveBusinessSettings, saveTeamMember } from './panelSettings';
import type { BusinessSettings, TeamMember, TeamRole } from './panelSettings';
import { moduleLabels, readPanelModules, roleLabels, savePanelModule } from './panelAccess';
import type { Module } from './panelAccess';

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
      setError(requestError(error, 'No se pudo guardar la configuración. Verifica los valores ingresados.', 'panel-operaciones.sql'));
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
        price: price === '' ? null : Number(price), duration_minutes: Number(data.get('duration')) });
      setEditing(null);
    }, 'Servicio guardado.');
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
      <div className="ops-card-heading"><h2>Catálogo de servicios</h2>
        <button type="button" className="ops-button" disabled={busy || !catalog} onClick={() => setEditing('new')}><Plus size={17} aria-hidden="true"/> Nuevo servicio</button>
      </div>
      {!catalog && !error && <p role="status">Cargando catálogo…</p>}
      {catalog && <div className="ops-table-wrap" tabIndex={0} aria-label="Catálogo">
        <table><thead><tr><th>Servicio</th><th>Precio</th><th>Duración</th><th>Estado</th><th>Edición</th></tr></thead>
          <tbody>{catalog.services.map(service => <tr key={service.id}>
            <td><strong>{service.name}</strong></td><td>{service.price == null ? 'Por configurar' : formatMoney(service.price)}</td>
            <td>{service.duration_minutes} min</td><td>{service.active ? 'Activo' : 'Inactivo'}</td>
            <td><button type="button" className="ops-button" disabled={busy} onClick={() => setEditing(service)}>Editar</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    {editing && <form className="ops-card ops-stack" key={draft?.id ?? 'new'} onSubmit={submitService}>
      <h2>{draft ? 'Editar servicio' : 'Nuevo servicio'}</h2>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Nombre<input name="name" maxLength={100} defaultValue={draft?.name} required/></label>
        <label>Precio (USD)<input name="price" type="number" min="0" step=".01" max="999999.99" defaultValue={draft?.price ?? ''}/></label>
        <label>Duración en minutos<input name="duration" type="number" min="1" max="600" defaultValue={draft?.duration_minutes ?? 30} required/></label>
        <label className="ops-check"><input name="active" type="checkbox" defaultChecked={draft?.active ?? true}/> Disponible en recepción</label>
      </fieldset>
      <div className="ops-actions"><button type="submit" className="admin-primary" disabled={busy}>Guardar servicio</button>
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

function TeamSettings({ currentUser }: { currentUser: string }) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<TeamMember | null>(null);
  useEffect(() => {
    let active = true;
    listTeam().then(rows => { if (active) setMembers(rows); }).catch(error => {
      if (active) setError(requestError(error, 'No se pudieron cargar los usuarios autorizados.'));
    });
    return () => { active = false; };
  }, []);

  async function save(email: string, role: TeamRole | 'none') {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await saveTeamMember(email, role);
      setMembers(await listTeam());
      setRemove(null);
      setMessage(role === 'none' ? 'Acceso revocado.' : 'Permiso guardado.');
    } catch (error) {
      setError(requestError(error, 'Verifica que el correo exista en Supabase Authentication y que puedas cambiar su rol.'));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save(String(data.get('email')).trim(), data.get('role') as TeamRole);
  }

  return <section className="ops-card ops-stack"><h2>Usuarios del panel</h2>
    <p>Asigna un rol a una cuenta existente de Supabase Authentication.</p>
    <form className="ops-stack" onSubmit={submit}>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Correo de la cuenta<input type="email" name="email" required/></label>
        <label>Rol<select name="role"><option value="reception">Recepción</option><option value="owner">Propietario</option><option value="superadmin">Superadministrador — desarrollador</option></select></label>
      </fieldset>
      <div><button className="admin-primary" type="submit" disabled={busy}>Guardar permiso</button></div>
    </form>
    {members ? <ul className="ops-team">{members.map(member => <li key={member.id}>
      <div><strong>{member.email}</strong><small>{roleLabels[member.team_role]}</small></div>
      {member.id !== currentUser && <button type="button" className="ops-button ops-danger" disabled={busy} onClick={() => setRemove(member)}>Revocar acceso</button>}
    </li>)}</ul> : !error && <p role="status">Cargando usuarios…</p>}
    {remove && <div className="ops-confirm ops-stack">
      <p>Confirma que deseas revocar el acceso de {remove.email}.</p>
      <div className="ops-actions"><button className="ops-button ops-danger" type="button" disabled={busy} onClick={() => void save(remove.email, 'none')}>Confirmar</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setRemove(null)}>Cancelar</button></div>
    </div>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
  </section>;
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
    <p>La configuración se aplica al propietario. Recepción conserva sus permisos operativos básicos. El desarrollador mantiene acceso completo.</p>
    {modules ? Object.entries(moduleLabels).map(([key, label]) => <label className="ops-check" key={key}>
      <input type="checkbox" checked={modules[key as Module] === true} disabled={busy || ['configuration', 'cash_management', 'accounting'].includes(key)}
        onChange={event => void toggle(key as Module, event.target.checked)}/>{label}</label>) : !error && <p role="status">Consultando módulos…</p>}
    {error && <p className="ops-error" role="alert">{error} <button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
  </section>;
}

export function AdminSettings({ revision, currentUser, onChanged, archive, section }: {
  revision: number; currentUser: string; onChanged: () => void; archive?: ReactNode; section?: string;
}) {
  const tabs = [['business', 'Negocio'], ['catalog', 'Catálogo y pagos'], ['loyalty', 'Fidelización'], ['users', 'Usuarios'], ['modules', 'Módulos']] as const;
  const [tab, setTab] = useState<typeof tabs[number][0]>('business');
  useEffect(() => { if (section === 'fidelidad') setTab('loyalty'); }, [section]);
  return <div className="ops ops-stack">
    <div className="ops-actions" aria-label="Áreas de configuración">{tabs.map(([id, label]) =>
      <button className="ops-button" key={id} type="button" aria-pressed={id === tab} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === 'business' && <><BusinessForm/>{archive}</>}
    {tab === 'catalog' && <CatalogSettings revision={revision} onChanged={onChanged}/>}
    {tab === 'loyalty' && <><LoyaltySettings/><LoyaltyRewardSettings/></>}
    {tab === 'users' && <TeamSettings currentUser={currentUser}/>}
    {tab === 'modules' && <ModuleSettings onChanged={onChanged}/>}
  </div>;
}
