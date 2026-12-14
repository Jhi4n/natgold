import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createTeamMember, listTeam, saveTeamMember } from './panelSettings';
import type { Team, TeamMember } from './panelSettings';
import { roleLabels } from './panelAccess';
import type { EmployeeRole, PanelRole } from './panelAccess';

const employeeRoles: EmployeeRole[] = ['reception', 'barber', 'admin'];
const legacyRoles: PanelRole[] = ['owner', 'superadmin'];
type FormMode = 'create' | 'assign';

export function TeamSettings({ currentUser, developer, revision }: { currentUser: string; developer: boolean; revision: number }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [mode, setMode] = useState<FormMode>('create');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PanelRole>('reception');
  const [barberId, setBarberId] = useState('');
  const [remove, setRemove] = useState<TeamMember | null>(null);
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const formTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    listTeam().then(value => { if (active) setTeam(value); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [attempt, revision]);

  function edit(nextMode: FormMode, member?: TeamMember) {
    setMode(nextMode);
    setEmail(member?.email ?? '');
    setRole(member?.team_role ?? 'reception');
    setBarberId(member?.barber_id ?? '');
    setRemove(null);
    setCredentials(null);
    setMessage('');
    setError('');
    if (member) formTitle.current?.focus();
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || (!event && !remove)) return;
    setBusy(true);
    setError('');
    setMessage('');
    setCredentials(null);
    const profile = role === 'barber' ? barberId : null;
    try {
      if (!event && remove) {
        await saveTeamMember(remove.email, 'none');
        setRemove(null);
        setMessage('Acceso revocado.');
      } else if (mode === 'create') {
        setCredentials(await createTeamMember(email.trim(), role as EmployeeRole, profile));
        setEmail('');
        setBarberId('');
      } else {
        await saveTeamMember(email.trim(), role, profile);
        setMessage('Permiso guardado.');
      }
      setAttempt(value => value + 1);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === '23505') setError('Ese perfil de barbero ya está vinculado a otra cuenta.');
      else if (code === 'P0002') setError('Ese correo aún no tiene cuenta. Usa «Crear cuenta».');
      else if (code === '42501') setError('Tu cuenta no puede modificar ese acceso.');
      else setError(error instanceof Error ? error.message : 'No se pudo guardar el acceso. Revisa el rol y la ficha de barbero.');
    } finally {
      setBusy(false);
    }
  }

  const barbers = team?.barbers.filter(barber => !team.members.some(member =>
    member.barber_id === barber.id && (mode === 'create' || member.email.toLowerCase() !== email.trim().toLowerCase()))) ?? [];
  const roles = developer && mode === 'assign' ? [...employeeRoles, ...legacyRoles] : employeeRoles;
  return <section className="ops-card ops-stack">
    <h2 tabIndex={-1} ref={formTitle}>Usuarios del panel</h2>
    <div className="ops-actions" aria-label="Administrar cuentas">
      <button type="button" className="ops-button" aria-pressed={mode === 'create'} disabled={busy} onClick={() => edit('create')}>Crear cuenta</button>
      <button type="button" className="ops-button" aria-pressed={mode === 'assign'} disabled={busy} onClick={() => edit('assign')}>Asignar a cuenta existente</button>
    </div>
    <form className="ops-stack" onSubmit={save}>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Correo del empleado<input type="email" name="email" value={email} autoComplete="off" maxLength={254} required onChange={event => { setEmail(event.target.value); setBarberId(''); }}/></label>
        <label>Rol<select value={role} onChange={event => { setRole(event.target.value as PanelRole); setBarberId(''); }}>
          {roles.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></label>
        {role === 'barber' && <label>Ficha de barbero<select value={barberId} onChange={event => setBarberId(event.target.value)} required>
          <option value="" disabled>Selecciona la ficha</option>
          {barbers.map(barber => <option key={barber.id} value={barber.id}>{barber.name}{barber.active ? '' : ' (inactivo)'}</option>)}
        </select></label>}
      </fieldset>
      {role === 'barber' && team && !barbers.length && <p>Crea una ficha en <a href="#barberos">Barberos</a> o elige una cuenta con ficha disponible.</p>}
      <div><button className="admin-primary" type="submit" disabled={busy || (role === 'barber' && !barberId)}>
        {busy ? 'Guardando…' : mode === 'create' ? 'Crear y generar contraseña' : 'Guardar permiso'}</button></div>
    </form>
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
    {loadError && <p className="ops-error" role="alert">No se pudo cargar el equipo. <button type="button" className="ops-button"
      onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
    {team ? <ul className="ops-team">{team.members.map(member => {
      const editable = member.id !== currentUser && (developer || !legacyRoles.includes(member.team_role));
      const barber = team.barbers.find(item => item.id === member.barber_id);
      return <li key={member.id}>
        <div><strong>{member.email}</strong><small>{roleLabels[member.team_role]}{barber && ` · ${barber.name}`}
          {member.password_pending && ' · Cambio de contraseña pendiente'}</small></div>
        {editable && <div className="ops-actions">
          <button type="button" className="ops-button" disabled={busy} onClick={() => edit('assign', member)}>Editar acceso</button>
          <button type="button" className="ops-button ops-danger" disabled={busy} onClick={() => setRemove(member)}>Revocar acceso</button>
        </div>}
      </li>;
    })}</ul> : !loadError && <p role="status">Cargando usuarios…</p>}
    {remove && <div className="ops-confirm ops-stack">
      <p>¿Revocar el acceso de {remove.email}?</p>
      <div className="ops-actions"><button className="ops-button ops-danger" type="button" disabled={busy} onClick={() => void save()}>Confirmar revocación</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setRemove(null)}>Cancelar</button></div>
    </div>}
  </section>;
}
