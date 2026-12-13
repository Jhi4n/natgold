import { useState } from 'react';
import type { FormEvent } from 'react';
import { dashboardRange } from './adminReports';
import { periodRange } from './operations';
import type { DateRange } from './operations';

export function DateFilter({ range, onChange, disabled = false }: {
  range: DateRange; onChange: (range: DateRange) => void; disabled?: boolean;
}) {
  const [error, setError] = useState('');
  const today = periodRange('today').to;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const from = String(data.get('from'));
    const to = String(data.get('to'));
    if (from > to) { setError('La fecha de inicio debe ser igual o anterior a la fecha final.'); return; }
    setError('');
    onChange({ from, to });
  }

  return <div className="ops-filter">
    <div className="ops-actions" aria-label="Períodos rápidos">
      {([['today', 'Hoy'], ['yesterday', 'Ayer'], ['week', 'Esta semana'], ['month', 'Este mes'], ['last30', 'Últimos 30 días']] as const).map(([id, label]) => {
        const preset = dashboardRange(id);
        return <button className="ops-button" key={id} type="button" disabled={disabled}
          aria-pressed={preset.from === range.from && preset.to === range.to} onClick={() => { setError(''); onChange(preset); }}>{label}</button>;
      })}
    </div>
    <form className="ops-date-fields" onSubmit={apply} key={range.from + range.to} onChange={() => setError('')}>
      <label>Desde<input name="from" type="date" max={today} defaultValue={range.from} required disabled={disabled}/></label>
      <label>Hasta<input name="to" type="date" max={today} defaultValue={range.to} required disabled={disabled}/></label>
      <button className="ops-button" type="submit" disabled={disabled}>Consultar</button>
    </form>
    {error && <p className="ops-error" role="alert">{error}</p>}
  </div>;
}

export function Metric({ label, value }: { label: string; value: string }) {
  return <div className="ops-metric"><dt>{label}</dt><dd>{value}</dd></div>;
}
