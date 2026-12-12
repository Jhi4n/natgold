import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { services } from './data';
import { readReceptionMetrics, readRecentVisits, saveReceptionVisit } from './reception';
import type { ReceptionMetrics, ReceptionVisit } from './reception';
import './reception.css';

const interests = ['Cortes y estilos', 'Barba y afeitado', 'Productos de cuidado', 'Promociones', 'Sorteos', 'Otro'];
const channels = ['Instagram', 'TikTok', 'Google / Maps', 'WhatsApp', 'Recomendación', 'Pasó por el local', 'Sitio web', 'Otro'];
const visitTypes = ['Primera visita', 'Visita recurrente'];
const timezone = 'America/Guayaquil';
const dateInputFormat = new Intl.DateTimeFormat('en', {
  timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const visitDateFormat = new Intl.DateTimeFormat('es-EC', {
  timeZone: timezone, dateStyle: 'medium', timeStyle: 'short',
});

const metricGroups = [
  ['by_age', 'Edad'], ['by_service', 'Servicio'], ['by_interest', 'Interés'],
  ['by_channel', 'Canal de llegada'], ['by_campaign', 'Campaña'], ['by_visit_type', 'Tipo de visita'],
] as const;

function initialMetricsRange() {
  const parts = dateInputFormat.formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value;
  const to = [part('year'), part('month'), part('day')].join('-');
  const firstDay = new Date(`${to}T00:00:00Z`);
  firstDay.setUTCDate(firstDay.getUTCDate() - 29);
  return { from: firstDay.toISOString().slice(0, 10), to };
}

function serviceName(slug: string) {
  return services.find(service => service.slug === slug)?.name ?? slug;
}

function visitField(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim() || null;
}

function normalizePhone(phone: string | null) {
  return phone?.replace(/[\s().-]/g, '') || null;
}

function Choice({ label, name, choices, value }: {
  label: string; name: string; choices: string[]; value?: string | null;
}) {
  return <label>{label}<select name={name} defaultValue={value ?? ''}>
    <option value="">Sin registrar</option>
    {value && !choices.includes(value) && <option>{value}</option>}
    {choices.map(choice => <option key={choice}>{choice}</option>)}
  </select></label>;
}

export function ReceptionPanel() {
  const [recent, setRecent] = useState<ReceptionVisit[] | null>(null);
  const [report, setReport] = useState<ReceptionMetrics | null>(null);
  const [recentError, setRecentError] = useState(false);
  const [reportError, setReportError] = useState(false);
  const [rangeError, setRangeError] = useState('');
  const [range, setRange] = useState(initialMetricsRange);
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<ReceptionVisit | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [formStatus, setFormStatus] = useState<{ message: string; error?: boolean }>({ message: '' });
  const [saving, setSaving] = useState(false);
  const registrationId = useRef<string | null>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const consentSelect = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    let active = true;
    readRecentVisits().then(data => {
      if (active) { setRecent(data); setRecentError(false); }
    }).catch(() => { if (active) setRecentError(true); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    readReceptionMetrics(range.from, range.to).then(data => {
      if (active) { setReport(data); setReportError(false); }
    }).catch(() => { if (active) setReportError(true); });
    return () => { active = false; };
  }, [range, refresh]);

  function editVisit(visit: ReceptionVisit | null) {
    registrationId.current = null;
    setEditing(visit);
    setFormStatus({ message: '' });
    setFormVersion(version => version + 1);
    window.requestAnimationFrame(() => formHeading.current?.focus());
  }

  async function submitVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const get = (name: string) => visitField(fields, name);
    const enteredPhone = get('phone');
    const phone = normalizePhone(enteredPhone);
    const age = get('age');
    const consent = get('contact_opt_in');
    if (enteredPhone && (!phone || !/^\+?\d{7,15}$/.test(phone))) {
      setFormStatus({ message: 'Ingresa un celular de 7 a 15 dígitos.', error: true });
      return;
    }
    if (consent === 'yes' && !phone) {
      setFormStatus({ message: 'Ingresa el celular para registrar el permiso de contacto.', error: true });
      return;
    }

    const id = editing?.id ?? (registrationId.current ??= crypto.randomUUID());
    setSaving(true);
    setFormStatus({ message: '' });
    try {
      const saved = await saveReceptionVisit(id, {
        name: get('name'), phone, age: age === null ? null : Number(age),
        service: get('service'), interest: get('interest'), channel: get('channel'),
        campaign: get('campaign'), visit_type: get('visit_type'),
        contact_opt_in: consent === null ? null : consent === 'yes',
      }, editing?.updated_at ?? null);
      if (registrationId.current === id) registrationId.current = null;
      setRecent(current => {
        if (!current) return [saved];
        if (current.some(visit => visit.id === saved.id)) {
          return current.map(visit => visit.id === saved.id ? saved : visit);
        }
        return [saved, ...current].slice(0, 20);
      });
      setRefresh(version => version + 1);
      if (editing) setEditing(null);
      setFormVersion(version => version + 1);
      setFormStatus({ message: editing ? 'Cambios guardados.' : 'Visita registrada.' });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === '40001') {
        if (registrationId.current === id) {
          registrationId.current = null;
          setFormVersion(version => version + 1);
        }
        setRefresh(version => version + 1);
        setFormStatus({ message: 'La visita ya cambió. Ábrela desde el historial para revisar la versión actual.', error: true });
      } else {
        setFormStatus({ message: 'No se pudo guardar. Revisa la conexión e inténtalo de nuevo.', error: true });
      }
    } finally {
      setSaving(false);
    }
  }

  function filterMetrics(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = visitField(form, 'from');
    const to = visitField(form, 'to');
    if (!from || !to || from > to) {
      setRangeError('Elige un intervalo válido. La fecha inicial debe ser igual o anterior a la final.');
      return;
    }
    setRangeError('');
    setReport(null);
    setReportError(false);
    setRange({ from, to });
  }

  return <div className="reception-panel">
    <h2>Recepción</h2>
    <div className="reception-layout">
      <section className="reception-card" aria-labelledby="reception-form-heading">
        <h3 id="reception-form-heading" ref={formHeading} tabIndex={-1}>{editing ? 'Editar visita' : 'Registrar visita'}</h3>
        <p>Todos los datos son opcionales. La hora de la visita se registra automáticamente.</p>
        <form key={formVersion} onSubmit={submitVisit} autoComplete="off">
          <fieldset className="reception-fields" disabled={saving}>
            <label>Nombre<input name="name" maxLength={120} defaultValue={editing?.name ?? ''}/></label>
            <label>Celular<input type="tel" name="phone" maxLength={30} defaultValue={editing?.phone ?? ''}
              onChange={event => {
                if (editing?.contact_opt_in && normalizePhone(event.target.value) !== editing.phone
                  && consentSelect.current?.value === 'yes') consentSelect.current.value = '';
              }}/></label>
            <label>Edad<input type="number" name="age" min={1} max={120} step={1} defaultValue={editing?.age ?? ''}/></label>
            <label>Servicio<select name="service" defaultValue={editing?.service ?? ''}>
              <option value="">Sin registrar</option>
              {editing?.service && !services.some(service => service.slug === editing.service) && <option>{editing.service}</option>}
              {services.map(service => <option key={service.slug} value={service.slug}>{service.name}</option>)}
            </select></label>
            <Choice label="Interés principal" name="interest" choices={interests} value={editing?.interest}/>
            <Choice label="Canal de llegada" name="channel" choices={channels} value={editing?.channel}/>
            <label>Campaña<input name="campaign" maxLength={120} defaultValue={editing?.campaign ?? ''}/></label>
            <Choice label="Tipo de visita" name="visit_type" choices={visitTypes} value={editing?.visit_type}/>
            <label className="reception-wide">Permiso para enviar promociones
              <select name="contact_opt_in" ref={consentSelect} aria-describedby="reception-consent-help"
                defaultValue={editing?.contact_opt_in == null ? '' : editing.contact_opt_in ? 'yes' : 'no'}>
                <option value="">Sin registrar</option><option value="yes">Sí autorizó</option><option value="no">No autorizó</option>
              </select>
              <small id="reception-consent-help">Marca «Sí autorizó» si la persona aceptó recibir promociones en el celular registrado.</small>
            </label>
            <div className="reception-actions reception-wide">
              <button type="submit" className="gold">{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar visita'}</button>
              {editing && <button type="button" className="outline" onClick={() => editVisit(null)}>Cancelar</button>}
            </div>
          </fieldset>
        </form>
        <p className="reception-feedback" role={formStatus.error ? 'alert' : 'status'}>{formStatus.message}</p>
      </section>

      <section className="reception-card" aria-labelledby="reception-recent-heading">
        <h3 id="reception-recent-heading">Visitas recientes</h3>
        {recentError && <p role="status">No se pudo cargar el historial. <button className="outline" type="button"
          onClick={() => { setRecentError(false); setRefresh(version => version + 1); }}>Actualizar historial</button></p>}
        {!recent && !recentError && <p role="status">Cargando visitas…</p>}
        {recent?.length === 0 && <p>Aún no hay visitas registradas.</p>}
        {recent && recent.length > 0 && <ul className="reception-visits">
          {recent.map(visit => (
            <li key={visit.id}>
              <div>
                <strong>{visit.name ?? 'Visita sin nombre'}</strong>
                <small><time dateTime={visit.created_at}>{visitDateFormat.format(new Date(visit.created_at))}</time></small>
                {visit.service && <small>{serviceName(visit.service)}</small>}
              </div>
              <button type="button" className="outline" disabled={saving}
                aria-label={`Editar ${visit.name ?? 'visita sin nombre'} · ${visitDateFormat.format(new Date(visit.created_at))}`}
                onClick={() => editVisit(visit)}>Editar</button>
            </li>
          ))}
        </ul>}
      </section>
    </div>

    <section className="reception-card reception-metrics" aria-labelledby="reception-metrics-heading">
      <h3 id="reception-metrics-heading">Métricas de visitas</h3>
      <form className="reception-dates" onSubmit={filterMetrics}>
        <label>Desde<input name="from" type="date" defaultValue={range.from} required/></label>
        <label>Hasta<input name="to" type="date" defaultValue={range.to} required/></label>
        <button type="submit" className="outline">Consultar</button>
      </form>
      {rangeError && <p role="alert">{rangeError}</p>}
      {reportError && <p role="status">No se pudieron cargar las métricas. Usa «Consultar» para reintentar.</p>}
      {!report && !reportError && <p role="status">Cargando métricas…</p>}
      {report && <>
        <dl className="reception-totals">
          <div><dt>Visitas</dt><dd>{report.total}</dd></div>
          <div><dt>Con celular</dt><dd>{report.with_phone}</dd></div>
          <div><dt>Con permiso de contacto</dt><dd>{report.contact_opt_in}</dd></div>
        </dl>
        {report.total === 0 ? <p>No hay visitas en este intervalo.</p> : <div className="reception-metric-groups">
          {metricGroups.map(([key, title]) => <div key={key}>
            <h4>{title}</h4>
            {report[key].length === 0 ? <p>Sin datos registrados.</p> : <ul>
              {report[key].map(({ label, count }) => <li key={label}>
                <span>{key === 'by_service' ? serviceName(label) : label}</span><strong>{count}</strong>
                <span className="reception-metric-track" aria-hidden="true">
                  <span style={{ width: `${100 * count / report.total}%` }}/>
                </span>
              </li>)}
            </ul>}
          </div>)}
        </div>}
      </>}
    </section>
  </div>;
}
