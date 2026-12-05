import { useState, useMemo } from 'react';
import type { MailroomWorkspace } from '../../services/productivity.service';

const panelStyle = { background: '#0d1b2e', border: '1px solid #1e3a5a' };
const fieldStyle = { background: '#081424', border: '1px solid #1e3a5a', color: '#f0f6ff' };

function number(value: number, digits = 0): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export interface TurnaroundAnalyticsProps {
  workspace: MailroomWorkspace;
  fromDate?: string;
  toDate?: string;
}

export default function TurnaroundAnalytics({ workspace, fromDate, toDate }: TurnaroundAnalyticsProps) {
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [shiftFilter, setShiftFilter] = useState<'all' | 'day' | 'night'>('all');
  const [cutoffView, setCutoffView] = useState<'within' | 'out'>('within');

  const turnaround = useMemo(() => {
    const scopedMetrics = workspace.turnaroundMetrics.filter(row => {
      if (fromDate && row.work_date < fromDate) return false;
      if (toDate && row.work_date > toDate) return false;
      return true;
    });
    const branches = [...new Set(scopedMetrics.map(row => row.warehouse_code))].sort();
    const selected = scopedMetrics.filter(row => {
      if (warehouseFilter !== 'all' && row.warehouse_code !== warehouseFilter) return false;
      if (shiftFilter !== 'all' && row.shift_type !== shiftFilter) return false;
      return true;
    });
    const rows = workspace.clients
      .filter(client => client.status === 'active')
      .map(client => {
        const metrics = selected.filter(row => row.client_id === client.id);
        const shipments = metrics.reduce((sum, row) => sum + Number(row.shipment_count), 0);
        const withinMinutes = metrics.reduce((sum, row) => sum + Number(row.within_cutoff_minutes ?? 0), 0);
        const withinCount = metrics.reduce((sum, row) => sum + Number(row.within_cutoff_count ?? 0), 0);
        const outMinutes = metrics.reduce((sum, row) => sum + Number(row.out_cutoff_minutes ?? 0), 0);
        const outCount = metrics.reduce((sum, row) => sum + Number(row.out_cutoff_count ?? 0), 0);
        return {
          id: client.id,
          name: client.name,
          shipments,
          withinCount,
          outCount,
          withinHours: withinCount > 0 ? withinMinutes / withinCount / 60 : null,
          outHours: outCount > 0 ? outMinutes / outCount / 60 : null,
        };
      })
      .filter(row => row.shipments > 0);

    const totalWithinMinutes = selected.reduce((acc, row) => acc + Number(row.within_cutoff_minutes ?? 0), 0);
    const totalWithinCount = selected.reduce((acc, row) => acc + Number(row.within_cutoff_count ?? 0), 0);
    const totalOutMinutes = selected.reduce((acc, row) => acc + Number(row.out_cutoff_minutes ?? 0), 0);
    const totalOutCount = selected.reduce((acc, row) => acc + Number(row.out_cutoff_count ?? 0), 0);
    const totalShipments = rows.reduce((acc, row) => acc + row.shipments, 0);

    return {
      branches,
      rows,
      totalShipments,
      withinCount: totalWithinCount,
      outCount: totalOutCount,
      withinHours: totalWithinCount > 0 ? totalWithinMinutes / totalWithinCount / 60 : null,
      outHours: totalOutCount > 0 ? totalOutMinutes / totalOutCount / 60 : null,
    };
  }, [workspace, fromDate, toDate, warehouseFilter, shiftFilter]);

  return (
    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-sm text-white">Average time to LMD handover</div>
          <div className="text-xs mt-1" style={{ color: '#64748b' }}>
            Barq/ELM: Receiving to LMD handover. Validation clients: Validation to LMD handover.
            RUH cutoff is 11:00 the next day; other destinations always count as within cutoff.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #1e3a5a' }}>
            {(['within', 'out'] as const).map(view => (
              <button
                key={view}
                type="button"
                onClick={() => setCutoffView(view)}
                className="px-3 py-2 text-xs"
                style={cutoffView === view
                  ? { background: '#1d4ed8', color: '#f0f6ff' }
                  : { background: '#081424', color: '#64748b' }}
              >
                {view === 'within' ? 'Within cutoff' : 'Out of cutoff'}
              </button>
            ))}
          </div>
          <select
            aria-label="Shift filter"
            value={shiftFilter}
            onChange={event => setShiftFilter(event.target.value as 'all' | 'day' | 'night')}
            className="px-3 py-2 rounded-lg text-xs"
            style={fieldStyle}
          >
            <option value="all">All shifts</option>
            <option value="day">Day shift</option>
            <option value="night">Night shift</option>
          </select>
          <select
            aria-label="Destination branch filter"
            value={warehouseFilter}
            onChange={event => setWarehouseFilter(event.target.value)}
            className="px-3 py-2 rounded-lg text-xs"
            style={fieldStyle}
          >
            <option value="all">All destination branches</option>
            {turnaround.branches.map(branch => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 px-4 pt-4 border-t" style={{ borderColor: '#1e3a5a' }}>
        <div className="rounded-lg p-3" style={{ background: '#122338', border: cutoffView === 'within' ? '1px solid #1d4ed8' : '1px solid transparent' }}>
          <div className="text-[10px] uppercase" style={{ color: '#64748b' }}>Within cutoff · overall</div>
          <div className="font-mono font-bold text-xl mt-1 text-white">
            {turnaround.withinHours == null ? '—' : `${number(turnaround.withinHours, 2)}h`}
          </div>
          <div className="text-xs mt-1" style={{ color: '#64748b' }}>
            {number(turnaround.withinCount)} within / {number(turnaround.totalShipments)} output
          </div>
        </div>
        <div className="rounded-lg p-3" style={{ background: '#122338', border: cutoffView === 'out' ? '1px solid #1d4ed8' : '1px solid transparent' }}>
          <div className="text-[10px] uppercase" style={{ color: '#64748b' }}>Out of cutoff · overall</div>
          <div className="font-mono font-bold text-xl mt-1 text-white">
            {turnaround.outHours == null ? '—' : `${number(turnaround.outHours, 2)}h`}
          </div>
          <div className="text-xs mt-1" style={{ color: '#64748b' }}>
            {number(turnaround.outCount)} out of cutoff / {number(turnaround.totalShipments)} output
          </div>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 p-4">
        {turnaround.rows.map(row => {
          const hours = cutoffView === 'within' ? row.withinHours : row.outHours;
          const count = cutoffView === 'within' ? row.withinCount : row.outCount;
          return (
            <div key={row.id} className="rounded-lg p-3" style={{ background: '#122338' }}>
              <div className="text-xs font-medium text-white">{row.name}</div>
              <div className="font-mono font-bold text-lg mt-1" style={{ color: '#93c5fd' }}>
                {hours == null ? '—' : `${number(hours, 2)}h`}
              </div>
              <div className="text-xs" style={{ color: '#64748b' }}>
                {number(count)} {cutoffView === 'within' ? 'within' : 'out of cutoff'} / {number(row.shipments)} output
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
