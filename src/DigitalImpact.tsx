import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarRange, ChartNoAxesColumn, Store } from 'lucide-react';
import { readDigitalImpact, recordDigitalEvent } from './DigitalImpactApi';
import type { DigitalImpactReport } from './DigitalImpactApi';
import { loyaltyPath } from './LoyaltyApi';
import './DigitalImpact.css';

function clickEvent(link: HTMLAnchorElement) {
  const mark = link.dataset.digitalEvent;
  if (mark === 'ignore') return null;
  if (mark === 'whatsapp') return 'whatsapp_click';
  if (mark === 'maps') return 'maps_click';
  if (link.protocol !== 'https:') return null;
  const host = link.hostname;
  if (host === 'wa.me' || host === 'api.whatsapp.com') return 'whatsapp_click';
  if (host === 'maps.app.goo.gl' || host === 'maps.google.com' ||
      (host === 'goo.gl' && link.pathname.startsWith('/maps/')) ||
      (host === 'www.google.com' && /^\/maps(?:\/|$)/.test(link.pathname))) return 'maps_click';
  return null;
}

export function useDigitalTracking(path: string) {
  const trackedPath = useRef('');
  useEffect(() => {
    if (path === trackedPath.current) return;
    trackedPath.current = path;
    void recordDigitalEvent('page_view');
    if (path === loyaltyPath && new URLSearchParams(window.location.search).get('origen') === 'qr-espejo') {
      void recordDigitalEvent('mirror_qr');
    }
  }, [path]);

  useEffect(() => {
    function trackLink(event: MouseEvent) {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      if (event.target.closest('[data-digital-event="promotion"]')) void recordDigitalEvent('promotion_click');
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      const kind = link && clickEvent(link);
      if (kind) void recordDigitalEvent(kind);
    }
    document.addEventListener('click', trackLink);
    return () => document.removeEventListener('click', trackLink);
  }, []);
}

const dateFormat = new Intl.DateTimeFormat('en', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
});
const numberFormat = new Intl.NumberFormat('es-EC');
const currencyFormat = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

function initialRange() {
  const parts = dateFormat.formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value;
  const to = [part('year'), part('month'), part('day')].join('-');
  const ago = new Date(`${to}T00:00:00Z`);
  ago.setUTCDate(ago.getUTCDate() - 29);
  return { from: ago.toISOString().slice(0, 10), to };
}

const interactions = [
  ['page_views', 'Vistas de página'], ['whatsapp_clicks', 'Clics en WhatsApp'],
  ['maps_clicks', 'Clics en Cómo llegar'], ['mirror_qr_opens', 'Aperturas del QR de espejos'],
  ['promotion_clicks', 'Clics en promociones'],
] as const;
const outcomes = [
  ['confirmed_visits', 'Visitas físicas confirmadas'], ['web_clients', 'Clientes captados por la web'],
  ['web_visits', 'Visitas de clientes captados por la web'], ['web_revenue', 'Ingresos de clientes captados por la web'],
] as const;

export function DigitalImpact({ revision = 0 }: { revision?: number }) {
  const [period, setPeriod] = useState(initialRange);
  const [report, setReport] = useState<DigitalImpactReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [rangeError, setRangeError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    readDigitalImpact(period.from, period.to).then(value => {
      if (active) { setReport(value); setLoading(false); }
    }).catch(() => {
      if (active) { setLoadError(true); setLoading(false); }
    });
    return () => { active = false; };
  }, [period, revision]);

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = String(form.get('from') ?? '');
    const to = String(form.get('to') ?? '');
    if (!from || !to || from > to) {
      setRangeError('La fecha inicial debe ser igual o anterior a la final.');
      return;
    }
    setRangeError('');
    setLoading(true);
    setLoadError(false);
    setReport(null);
    setPeriod({ from, to });
  }

  return <div className="digital-impact">
    <div className="digital-impact-card digital-impact-filter">
      <h2><CalendarRange size={20} aria-hidden="true"/> Período de consulta</h2>
      <form onSubmit={filter}>
        <label>Desde<input type="date" name="from" defaultValue={period.from} required/></label>
        <label>Hasta<input type="date" name="to" defaultValue={period.to} required/></label>
        <button type="submit" className="outline">Consultar</button>
      </form>
      {rangeError && <p role="alert">{rangeError}</p>}
    </div>
    {loading && <p role="status">Cargando impacto digital…</p>}
    {loadError && <p role="status">No se pudo consultar el período. Pulsa «Consultar» para reintentar.</p>}
    {report && <>
      <section className="digital-impact-card" aria-labelledby="digital-interactions">
        <h2 id="digital-interactions"><ChartNoAxesColumn size={20} aria-hidden="true"/> Interacciones digitales</h2>
        <p>Conteos aproximados de la web. El QR contabiliza las aperturas del enlace etiquetado.</p>
        <dl className="digital-impact-counts">
          {interactions.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{numberFormat.format(report[key] ?? 0)}</dd></div>)}
        </dl>
      </section>
      <section className="digital-impact-card" aria-labelledby="digital-outcomes">
        <h2 id="digital-outcomes"><Store size={20} aria-hidden="true"/> Visitas y ventas registradas</h2>
        <p>La captación web se basa en el canal declarado en la ficha. Las ventas anuladas se excluyen.</p>
        <dl className="digital-impact-counts">
          {outcomes.map(([key, label]) => <div key={key}>
            <dt>{label}</dt><dd>{key === 'web_revenue' ? currencyFormat.format(report[key]) : numberFormat.format(report[key])}</dd>
          </div>)}
        </dl>
      </section>
    </>}
  </div>;
}
