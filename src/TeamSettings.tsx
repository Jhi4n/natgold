import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { createTeamMember, listTeam, saveTeamMember } from './panelSettings';
import type { Team, TeamMember } from './panelSettings';
import { roleLabels } from './panelAccess';
import type { EmployeeRole, PanelRole } from './panelAccess';
import { operationError } from './operations';
import './operations.css';

const employeeRoles: EmployeeRole[] = ['reception', 'barber', 'admin'];
const legacyRoles: PanelRole[] = ['owner', 'superadmin'];
const allRoles: PanelRole[] = [...employeeRoles, ...legacyRoles];
type FormMode = 'create' | 'assign';

export function TeamSettings({ currentUser, developer, revision }: { currentUser: string; developer: boolean; revision: number }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [mode, setMode] = useState<FormMode | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PanelRole>('reception');
  const [barberId, setBarberId] = useState('');
  const [query, setQuery] = useState('');
  const [filterRole, setFilterRole] = useState<PanelRole | ''>('');
  const [remove, setRemove] = useState<TeamMember | null>(null);
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const formTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    setLoadError('');
    listTeam().then(value => { if (active) setTeam(value); })
      .catch(error => { if (active) setLoadError(operationError(error, 'No se pudo cargar el equipo.', 'panel-equipo.sql')); });
    return () => { active = false; };
  }, [attempt, revision]);

  function edit(nextMode: FormMode, member?: TeamMember, profileId?: string) {
    setMode(nextMode);
    setEmail(member?.email ?? '');
    setRole(member?.team_role ?? (profileId ? 'barber' : 'reception'));
    setBarberId(member?.barber_id ?? profileId ?? '');
    setRemove(null);
    setCredentials(null);
    setMessage('');
    setError('');
    window.requestAnimationFrame(() => formTitle.current?.focus());
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || (event ? !mode : !remove?.email)) return;
    setBusy(true);
    setError('');
    setMessage('');
    setCredentials(null);
    const profile = role === 'barber' ? barberId : null;
    try {
      if (!event && remove?.email) {
        await saveTeamMember(remove.email, 'none');
        setRemove(null);
        setMessage('Acceso revocado.');
      } else if (mode === 'create') {
        setCredentials(await createTeamMember(email.trim(), role as EmployeeRole, profile));
        setMode(null);
      } else {
        await saveTeamMember(email.trim(), role, profile);
        setMessage('Permiso guardado.');
        setMode(null);
      }
      setAttempt(value => value + 1);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23505') setError('Ese perfil de barbero ya está vinculado a otra cuenta.');
      else if (code === 'P0002') setError('Ese correo aún no tiene cuenta. Usa «Agregar empleado».');
      else if (code === '42501') setError('Tu cuenta no puede modificar ese acceso.');
      else setError(error instanceof Error ? error.message : 'No se pudo guardar el acceso. Revisa el correo y el rol.');
    } finally {
      setBusy(false);
    }
  }

  const members = team?.members ?? [];
  const profiles = team?.barbers ?? [];
  const profilesById = new Map(profiles.map(profile => [profile.id, profile]));
  const linkedMembers = new Map(members.flatMap(member => member.barber_id ? [[member.barber_id, member] as const] : []));
  const availableProfiles = profiles.filter(profile => {
    const linked = linkedMembers.get(profile.id);
    return !linked || (mode === 'assign' && linked.email?.toLowerCase() === email.trim().toLowerCase());
  });
  const roles = developer && mode === 'assign' ? allRoles : employeeRoles;
  const directory = [
    ...members.map(member => ({ key: `account-${member.id}`, role: member.team_role, member,
      profile: member.barber_id ? profilesById.get(member.barber_id) : undefined })),
    ...profiles.filter(profile => !linkedMembers.has(profile.id)).map(profile => ({
      key: `profile-${profile.id}`, role: 'barber' as const, member: null, profile,
    })),
  ].map(row => ({ ...row, label: row.profile?.name || row.member?.email || 'Cuenta sin correo' }));
  const search = query.trim().toLowerCase();
  const visiblePeople = directory.filter(row => (!filterRole || row.role === filterRole)
    && (row.label.toLowerCase().includes(search) || row.member?.email?.toLowerCase().includes(search)))
    .sort((a, b) => a.label.localeCompare(b.label, 'es') || a.key.localeCompare(b.key));

  return <section className="ops ops-card ops-stack">
    <div className="ops-card-heading">
      <h2>Personal del local</h2>
      <div className="ops-actions" aria-label="Administrar cuentas">
        <button type="button" className="admin-primary" disabled={busy} onClick={() => edit('create')}>
          <Plus size={17} aria-hidden="true"/> Agregar empleado</button>
        <button type="button" className="ops-button" disabled={busy} onClick={() => edit('assign')}>Asignar a cuenta existente</button>
      </div>
    </div>
    {mode && <form className="ops-confirm ops-stack" onSubmit={save} aria-labelledby="team-form-title">
      <h3 tabIndex={-1} id="team-form-title" ref={formTitle}>{mode === 'create' ? 'Nueva cuenta de empleado' : 'Asignar acceso al panel'}</h3>
      <fieldset className="ops-stack" disabled={busy}>
        <fieldset className="ops-team-roles">
          <legend>Rol</legend>
          <div className="ops-actions">{roles.map(value => <label className="ops-button" key={value}>
            <input type="radio" name="role" value={value} checked={role === value} onChange={() => { setRole(value); setBarberId(''); }}/>
            {roleLabels[value]}
          </label>)}</div>
        </fieldset>
        <div className="ops-grid">
          <label>Correo del empleado<input type="email" name="email" value={email} autoComplete="off" maxLength={254} required
            onChange={event => { setEmail(event.target.value); if (mode === 'assign') setBarberId(''); }}/></label>
          {role === 'barber' && <label>Ficha de barbero<select value={barberId} onChange={event => setBarberId(event.target.value)} required>
            <option value="" disabled>Selecciona la ficha</option>
            {availableProfiles.map(barber => <option key={barber.id} value={barber.id}>{barber.name}{barber.active ? '' : ' (inactivo)'}</option>)}
          </select></label>}
        </div>
      </fieldset>
      {role === 'barber' && team && !availableProfiles.length && <p>Crea una ficha en <a href="#barberos">Barberos</a> para vincular el acceso.</p>}
      <div className="ops-actions"><button className="admin-primary" type="submit" disabled={busy || (role === 'barber' && !barberId)}>
        {busy ? 'Guardando…' : mode === 'create' ? 'Crear y generar contraseña' : 'Guardar permiso'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => { setMode(null); setError(''); }}>Cancelar</button>
      </div>
    </form>}
    {credentials && <div className="ops-confirm ops-stack" aria-label="Credenciales generadas">
      <p role="status">Cuenta creada para {credentials.email}. Comparte la contraseña temporal por un canal privado.</p>
      <label>Contraseña temporal<input readOnly value={credentials.password} onFocus={event => event.currentTarget.select()}/></label>
      <div className="ops-actions"><button type="button" className="ops-button" onClick={() => {
        if (!navigator.clipboard) { setMessage('Selecciona la contraseña para copiarla.'); return; }
        void navigator.clipboard.writeText(credentials.password).then(() => setMessage('Contraseña copiada.'))
          .catch(() => setMessage('Selecciona la contraseña para copiarla.'));
      }}>Copiar contraseña</button>
      <button type="button" className="ops-button" onClick={() => { setCredentials(null); setMessage(''); }}>Ocultar contraseña</button></div>
    </div>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
    {loadError && <p className="ops-error" role="alert">{loadError} <button type="button" className="ops-button"
      onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
    {team && <>
      <div className="ops-grid">
        <label>Buscar por nombre o correo<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <label>Filtrar por rol<select value={filterRole} onChange={event => setFilterRole(event.target.value as PanelRole | '')}>
          <option value="">Todos los roles</option>
          {allRoles.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}
        </select></label>
      </div>
      <p role="status">{visiblePeople.length} de {directory.length} personas</p>
      {visiblePeople.length ? <ul className="ops-team" aria-label="Directorio del equipo">{visiblePeople.map(({ key, label, role, member, profile }) => {
        const status = member ? member.password_pending ? 'Cambio de contraseña pendiente' : 'Acceso habilitado' : 'Sin cuenta vinculada';
        const editable = member?.email && member.id !== currentUser && (developer || !legacyRoles.includes(role));
        return <li key={key}>
          <div><strong>{label}</strong>
            {member?.email && label !== member.email && <small>{member.email}</small>}
            <small>{roleLabels[role]} · {status}{profile && !profile.active && ' · Ficha inactiva'}</small>
          </div>
          {editable && <div className="ops-actions">
            <button type="button" className="ops-button" disabled={busy} onClick={() => edit('assign', member)}>Editar acceso</button>
            <button type="button" className="ops-button ops-danger" aria-expanded={remove?.id === member.id} disabled={busy}
              onClick={() => setRemove(remove?.id === member.id ? null : member)}>Revocar acceso</button>
          </div>}
          {member && remove?.id === member.id && <div className="ops-confirm ops-stack">
            <p>¿Revocar el acceso de {member.email}?</p>
            <div className="ops-actions"><button className="ops-button ops-danger" type="button" disabled={busy} onClick={() => void save()}>Confirmar revocación</button>
              <button className="ops-button" type="button" disabled={busy} onClick={() => setRemove(null)}>Cancelar</button></div>
          </div>}
          {!member && profile && <button type="button" className="ops-button" disabled={busy}
            onClick={() => edit('create', undefined, profile.id)}>Crear acceso</button>}
        </li>;
      })}</ul> : <p>{directory.length ? 'No hay coincidencias.' : 'Todavía no hay empleados registrados.'}</p>}
    </>}
    {!team && !loadError && <p role="status">Cargando equipo…</p>}
  </section>;
}
