import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarRange, ClipboardList, History, PencilLine, Plus, Search, ShieldCheck, Smartphone, Users } from 'lucide-react';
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

const metricTotals = [
  ['total', 'Visitas', Users], ['with_phone', 'Con celular', Smartphone],
  ['contact_opt_in', 'Con permiso de contacto', ShieldCheck],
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

export function ReceptionPanel({ view }: { view: 'visits' | 'metrics' }) {
  const [recent, setRecent] = useState<ReceptionVisit[] | null>(null);
  const [search, setSearch] = useState('');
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

  const query = search.trim().toLocaleLowerCase('es-EC');
  const visibleVisits = recent?.filter(visit => {
    const name = visit.name || 'Visita sin nombre';
    const service = visit.service ? serviceName(visit.service) : '';
    return `${name} ${service}`.toLocaleLowerCase('es-EC').includes(query);
  });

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
    <div className="reception-layout" hidden={view !== 'visits'}>
      <section className="reception-card" aria-labelledby="reception-form-heading">
        <div className="reception-card-head">
          <span className="reception-icon"><ClipboardList size={20} aria-hidden="true"/></span>
          <div>
            <h2 id="reception-form-heading" ref={formHeading} tabIndex={-1}>{editing ? 'Editar visita' : 'Registrar visita'}</h2>
            <p>Todos los datos son opcionales. La fecha y la hora se registran automáticamente.</p>
          </div>
        </div>
        <form key={formVersion} onSubmit={submitVisit} autoComplete="off">
          <fieldset className="reception-fields" disabled={saving}>
            <fieldset className="reception-group">
              <legend>Datos de la persona</legend>
              <div className="reception-group-fields reception-person-fields">
                <label className="reception-wide">Nombre<input name="name" maxLength={120} defaultValue={editing?.name ?? ''}/></label>
                <label>Celular<input type="tel" name="phone" maxLength={30} defaultValue={editing?.phone ?? ''}
                  onChange={event => {
                    if (editing?.contact_opt_in && normalizePhone(event.target.value) !== editing.phone
                      && consentSelect.current?.value === 'yes') consentSelect.current.value = '';
                  }}/></label>
                <label>Edad<input type="number" name="age" min={1} max={120} step={1} inputMode="numeric"
                  defaultValue={editing?.age ?? ''}/></label>
              </div>
            </fieldset>
            <fieldset className="reception-group">
              <legend>Detalles de la visita</legend>
              <div className="reception-group-fields">
                <label className="reception-wide">Servicio<select name="service" defaultValue={editing?.service ?? ''}>
                  <option value="">Sin registrar</option>
                  {editing?.service && !services.some(service => service.slug === editing.service) && <option>{editing.service}</option>}
                  {services.map(service => <option key={service.slug} value={service.slug}>{service.name}</option>)}
                </select></label>
                <Choice label="Interés principal" name="interest" choices={interests} value={editing?.interest}/>
                <Choice label="Tipo de visita" name="visit_type" choices={visitTypes} value={editing?.visit_type}/>
              </div>
            </fieldset>
            <fieldset className="reception-group">
              <legend>Origen y contacto</legend>
              <div className="reception-group-fields">
                <Choice label="Canal de llegada" name="channel" choices={channels} value={editing?.channel}/>
                <label>Campaña<input name="campaign" maxLength={120} defaultValue={editing?.campaign ?? ''}/></label>
                <label className="reception-wide">Permiso para enviar promociones
                  <select name="contact_opt_in" ref={consentSelect} aria-describedby="reception-consent-help"
                    defaultValue={editing?.contact_opt_in == null ? '' : editing.contact_opt_in ? 'yes' : 'no'}>
                    <option value="">Sin registrar</option><option value="yes">Sí autorizó</option><option value="no">No autorizó</option>
                  </select>
                  <small id="reception-consent-help">Marca «Sí autorizó» si la persona aceptó recibir promociones en el celular registrado.</small>
                </label>
              </div>
            </fieldset>
            <div className="reception-actions">
              <button type="submit" className="gold">
                {!editing && !saving && <Plus size={16} aria-hidden="true"/>}
                {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar visita'}
              </button>
              {editing && <button type="button" className="outline" onClick={() => editVisit(null)}>Cancelar</button>}
            </div>
          </fieldset>
        </form>
        <p className="reception-feedback" role={formStatus.error ? 'alert' : 'status'}>{formStatus.message}</p>
      </section>

      <section className="reception-card" aria-labelledby="reception-recent-heading">
        <div className="reception-card-head">
          <span className="reception-icon"><History size={20} aria-hidden="true"/></span>
          <h2 id="reception-recent-heading">Visitas recientes</h2>
        </div>
        {recentError && <div className="reception-status">
          <p role="status">No se pudo cargar el historial.</p>
          <button className="outline" type="button"
            onClick={() => { setRecentError(false); setRefresh(version => version + 1); }}>Actualizar historial</button>
        </div>}
        {!recent && !recentError && <p className="reception-empty" role="status">Cargando visitas…</p>}
        {recent?.length === 0 && <p className="reception-empty">Aún no hay visitas registradas.</p>}
        {!!recent?.length && <label className="reception-search">
          <Search size={17} aria-hidden="true"/>
          <input type="search" aria-label="Buscar por nombre o servicio" placeholder="Buscar por nombre o servicio"
            value={search} onChange={event => setSearch(event.target.value)}/>
        </label>}
        {!!recent?.length && visibleVisits?.length === 0 && <p className="reception-empty">No hay coincidencias.</p>}
        {!!visibleVisits?.length && <ul className="reception-visits">
          {visibleVisits.map(visit => (
            <li key={visit.id} aria-current={editing?.id === visit.id ? true : undefined}>
              <div>
                <strong>{visit.name ?? 'Visita sin nombre'}</strong>
                <small><time dateTime={visit.created_at}>{visitDateFormat.format(new Date(visit.created_at))}</time></small>
                {(visit.service || visit.visit_type) && <small className="reception-visit-detail">
                  {[visit.service ? serviceName(visit.service) : null, visit.visit_type].filter(Boolean).join(' · ')}
                </small>}
              </div>
              <button type="button" className="outline" disabled={saving}
                aria-label={`Editar ${visit.name ?? 'visita sin nombre'} · ${visitDateFormat.format(new Date(visit.created_at))}`}
                onClick={() => editVisit(visit)}><PencilLine size={15} aria-hidden="true"/>Editar</button>
            </li>
          ))}
        </ul>}
      </section>
    </div>

    <div className="reception-metrics" hidden={view !== 'metrics'}>
      <section className="reception-card reception-filters" aria-labelledby="reception-metrics-heading">
        <div className="reception-card-head">
          <span className="reception-icon"><CalendarRange size={20} aria-hidden="true"/></span>
          <div>
            <h2 id="reception-metrics-heading">Intervalo de fechas</h2>
            <p>Hora de Guayaquil</p>
          </div>
        </div>
        <form className="reception-dates" onSubmit={filterMetrics}>
          <label>Desde<input name="from" type="date" defaultValue={range.from} required/></label>
          <label>Hasta<input name="to" type="date" defaultValue={range.to} required/></label>
          <button type="submit" className="outline">Consultar</button>
        </form>
        {rangeError && <p className="reception-filter-feedback" role="alert">{rangeError}</p>}
      </section>
      {reportError && <p className="reception-empty" role="status">No se pudieron cargar las métricas. Usa «Consultar» para reintentar.</p>}
      {!report && !reportError && <p className="reception-empty" role="status">Cargando métricas…</p>}
      {report && <>
        <dl className="reception-totals">
          {metricTotals.map(([key, title, Icon]) => <div className="reception-card" key={key}>
            <dt><Icon size={17} aria-hidden="true"/>{title}</dt>
            <dd>{report[key]}</dd>
          </div>)}
        </dl>
        {report.total === 0 ? <p className="reception-empty">No hay visitas en este intervalo.</p> : <div className="reception-metric-groups">
          {metricGroups.map(([key, title]) => <div className="reception-card" key={key}>
            <h2>{title}</h2>
            {report[key].length === 0 ? <p className="reception-metric-empty">Sin datos registrados.</p> : <ul>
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
    </div>
  </div>;
}
