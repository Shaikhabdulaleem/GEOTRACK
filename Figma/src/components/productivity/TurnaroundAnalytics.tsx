import { useMemo, useState } from 'react';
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
        const outCount = metrics.reduce((sum, row) => sum + Number(row.out_cutoff_count ?? 0), 0);
        return {
          id: client.id,
          name: client.name,
          shipments,
          outCount,
          withinHours: withinCount > 0 ? withinMinutes / withinCount / 60 : null,
          breachRate: shipments > 0 ? (outCount / shipments) * 100 : 0,
        };
      })
      .filter(row => row.shipments > 0)
      .sort((a, b) => b.shipments - a.shipments);

    const totalWithinMinutes = selected.reduce((acc, row) => acc + Number(row.within_cutoff_minutes ?? 0), 0);
    const totalWithinCount = selected.reduce((acc, row) => acc + Number(row.within_cutoff_count ?? 0), 0);
    const totalOutMinutes = selected.reduce((acc, row) => acc + Number(row.out_cutoff_minutes ?? 0), 0);
    const totalOutCount = selected.reduce((acc, row) => acc + Number(row.out_cutoff_count ?? 0), 0);
    const totalShipments = rows.reduce((acc, row) => acc + row.shipments, 0);
    const maxBreachRate = Math.max(0, ...rows.map(row => row.breachRate));

    return {
      branches,
      rows,
      totalShipments,
      withinCount: totalWithinCount,
      outCount: totalOutCount,
      withinHours: totalWithinCount > 0 ? totalWithinMinutes / totalWithinCount / 60 : null,
      outHours: totalOutCount > 0 ? totalOutMinutes / totalOutCount / 60 : null,
      breachRate: totalShipments > 0 ? (totalOutCount / totalShipments) * 100 : 0,
      maxBreachRate,
    };
  }, [workspace, fromDate, toDate, warehouseFilter, shiftFilter]);

  const th = 'text-left px-2.5 py-2 text-[11px] uppercase tracking-wide font-medium';
  const td = 'px-2.5 py-2.5 font-mono';

  return (
    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-semibold text-sm text-white">Time to LMD handover</div>
          <div className="text-xs mt-1 max-w-xl leading-relaxed" style={{ color: '#8aa0bd' }}>
            Receiving (or validation) to handover. RUH breaches after 11:00 the next day; other destinations always count as within cutoff.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      <div className="grid sm:grid-cols-3 gap-3 px-4 pt-4 border-t" style={{ borderColor: '#1e3a5a' }}>
        <div className="rounded-xl p-3.5" style={{ background: '#0f2a22', border: '1px solid #1f5141' }}>
          <div className="text-[11px] uppercase tracking-wide" style={{ color: '#6ee7b7' }}>Within cutoff</div>
          <div className="flex items-baseline gap-2.5 mt-2">
            <span className="font-mono font-medium text-xl" style={{ color: '#eafff6' }}>
              {turnaround.withinHours == null ? '—' : <>{number(turnaround.withinHours, 2)}<span className="text-sm" style={{ color: '#6ee7b7' }}>h</span></>}
            </span>
            <span className="font-mono text-[15px]" style={{ color: '#9fd9c4' }}>{number(turnaround.withinCount)}</span>
          </div>
          <div className="text-xs mt-1" style={{ color: '#9fd9c4' }}>avg time · shipments</div>
        </div>
        <div className="rounded-xl p-3.5" style={{ background: '#2a1518', border: '1px solid #5a2328' }}>
          <div className="text-[11px] uppercase tracking-wide" style={{ color: '#fca5a5' }}>Out of cutoff</div>
          <div className="flex items-baseline gap-2.5 mt-2">
            <span className="font-mono font-medium text-xl" style={{ color: '#ffecec' }}>
              {turnaround.outHours == null ? '—' : <>{number(turnaround.outHours, 2)}<span className="text-sm" style={{ color: '#fca5a5' }}>h</span></>}
            </span>
            <span className="font-mono text-[15px]" style={{ color: '#e0a3a3' }}>{number(turnaround.outCount)}</span>
          </div>
          <div className="text-xs mt-1" style={{ color: '#e0a3a3' }}>avg time · shipments</div>
        </div>
        <div className="rounded-xl p-3.5" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
          <div className="text-[11px] uppercase tracking-wide" style={{ color: '#8aa0bd' }}>Breach rate</div>
          <div className="flex items-baseline gap-2.5 mt-2">
            <span className="font-mono font-medium text-xl text-white">
              {number(turnaround.breachRate, 2)}<span className="text-sm" style={{ color: '#8aa0bd' }}>%</span>
            </span>
            <span className="font-mono text-[15px]" style={{ color: '#a9b8cc' }}>
              {number(turnaround.outCount)} / {number(turnaround.totalShipments)}
            </span>
          </div>
          <div className="text-xs mt-1" style={{ color: '#8aa0bd' }}>late · total shipments</div>
        </div>
      </div>

      <div className="p-4 overflow-x-auto">
        <table className="w-full text-[13px]" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ color: '#8aa0bd' }}>
              <th className={th} style={{ borderBottom: '1px solid #1e3a5a' }}>Client</th>
              <th className={`${th} text-right`} style={{ borderBottom: '1px solid #1e3a5a' }}>Output</th>
              <th className={`${th} text-right`} style={{ borderBottom: '1px solid #1e3a5a' }}>Within avg</th>
              <th className={`${th} text-right`} style={{ borderBottom: '1px solid #1e3a5a' }}>Breaches</th>
              <th className={th} style={{ borderBottom: '1px solid #1e3a5a', width: 140 }}>Breach rate</th>
            </tr>
          </thead>
          <tbody>
            {turnaround.rows.map(row => (
              <tr key={row.id}>
                <td className="px-2.5 py-2.5 text-white" style={{ borderBottom: '1px solid #15263c' }}>{row.name}</td>
                <td className={`${td} text-right`} style={{ borderBottom: '1px solid #15263c', color: '#cbd8ea' }}>{number(row.shipments)}</td>
                <td className={`${td} text-right`} style={{ borderBottom: '1px solid #15263c', color: '#6ee7b7' }}>
                  {row.withinHours == null ? '—' : `${number(row.withinHours, 2)}h`}
                </td>
                <td className={`${td} text-right`} style={{ borderBottom: '1px solid #15263c', color: row.outCount > 0 ? '#fca5a5' : '#5f7290' }}>
                  {number(row.outCount)}
                </td>
                <td className="px-2.5 py-2.5" style={{ borderBottom: '1px solid #15263c' }}>
                  {row.outCount > 0 ? (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-[5px] rounded-full overflow-hidden" style={{ background: '#15263c' }}>
                        <div
                          className="h-full"
                          style={{
                            width: `${turnaround.maxBreachRate > 0 ? Math.max(6, (row.breachRate / turnaround.maxBreachRate) * 100) : 0}%`,
                            background: '#ef4444',
                          }}
                        />
                      </div>
                      <span className="font-mono text-xs" style={{ color: '#e0a3a3' }}>{number(row.breachRate, 2)}%</span>
                    </div>
                  ) : (
                    <span className="font-mono text-xs" style={{ color: '#5f7290' }}>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
