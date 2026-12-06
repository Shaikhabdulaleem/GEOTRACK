import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TrendingUp, TrendingDown, Minus, RefreshCw, Loader2, AlertCircle, Save, Settings, PackageCheck, Users, Clock, Plus, CalendarDays, ClipboardList, Copy, CheckCircle2, Upload, Calculator, ShieldAlert, Layers, ArrowRight, ArrowLeftRight, Info, Trash2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Legend } from 'recharts';
import { useAuth } from '../auth/AuthContext';
import { addDays, buildMailroomDayPreview, buildMailroomOperationalModel, calculateProductivityScenario, dateRange, getApprovedOvertimeMinutes, getClientProductivityProfiles, getEffectiveApprovedOvertimeMinutes, getEmployeeOtRate, isEmployeeActiveOnDate, productivityService, startOfSundayWeek, type ClientProductivityProfile, type MailroomDailyClientInput, type MailroomDailyDspInput, type MailroomDailyInput, type MailroomWorkspace } from '../services/productivity.service';
import { isSupabaseConfigured } from '../lib/supabase';
import { logger } from '../lib/logger';
import { aggregateAymakanReturnsByClient, aggregateAymakanSnapshot, aggregateAymakanTurnaroundMetrics, buildShiftTimeWindows, firstCompleteAymakanMonthDate, getAymakanImportGroup, getAymakanReceivingDates, groupAymakanImportDaysByMonth, isJntProvider, parseAymakanFile, type AymakanImportGroup, type AymakanImportResult } from '../lib/aymakan-import';
import type { MailroomDailyEntryStatus } from '../types/database';
import TurnaroundAnalytics from '../components/productivity/TurnaroundAnalytics';
import ShiftEmployeePerformance from '../components/productivity/ShiftEmployeePerformance';
import DspAllocationTable, { dspCellKey } from '../components/productivity/DspAllocationTable';
import ProductivityCalculatorCard from '../components/productivity/ProductivityCalculatorCard';
import AymakanImportModal from '../components/productivity/AymakanImportModal';
import FcProductivity from '../components/productivity/FcProductivity';

type ModuleTab = 'dashboard' | 'entry' | 'calculator' | 'employee' | 'setup';
type DashboardPeriod = 'day' | 'week' | 'month';

const panelStyle = { background: '#0d1b2e', border: '1px solid #1e3a5a' };
const fieldStyle = { background: '#081424', border: '1px solid #1e3a5a', color: '#f0f6ff' };

function riyadhToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function monthEnd(month: string): string {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value, 0));
  return `${year}-${String(value).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function shortDay(value: string): string {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function readableDate(value: string, includeYear = true): string {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

function computeTooltipPosition(element: HTMLElement | null): { left: number; top: number } | null {
  const rect = element?.getBoundingClientRect();
  if (!rect) return null;
  const width = Math.min(380, window.innerWidth - 24);
  const maxHeight = Math.min(360, window.innerHeight - 24);
  const below = rect.bottom + 8;
  return {
    left: Math.min(Math.max(12, rect.left), window.innerWidth - width - 12),
    top: below + maxHeight <= window.innerHeight - 12 ? below : Math.max(12, rect.top - maxHeight - 8),
  };
}

function HoverInfoPortal({
  tooltipId,
  position,
  children,
}: {
  tooltipId: string;
  position: { left: number; top: number } | null;
  children: React.ReactNode;
}) {
  if (!position) return null;
  return createPortal(
    <div
      id={tooltipId}
      role="tooltip"
      className="fixed z-[100] max-h-[min(360px,calc(100vh-24px))] w-[min(380px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-blue-400/40 bg-[#081424] p-3.5 text-left shadow-2xl"
      style={{ left: position.left, top: position.top }}
    >
      {children}
    </div>,
    document.body,
  );
}

function TransferDateCredit({ transferId, laborDate, workloadDates }: { transferId: string; laborDate: string; workloadDates: string[] }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const tooltipId = `transfer-date-credit-${transferId}`;
  const firstWorkloadDate = workloadDates[0];

  const showTooltip = () => setPosition(computeTooltipPosition(triggerRef.current));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-describedby={position ? tooltipId : undefined}
        onMouseEnter={showTooltip}
        onMouseLeave={() => setPosition(null)}
        onFocus={showTooltip}
        onBlur={() => setPosition(null)}
        className="group min-w-[230px] rounded-lg px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-blue-500/10 focus-visible:ring-2 focus-visible:ring-blue-400/70"
      >
        <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
          <CalendarDays size={12} className="shrink-0 text-blue-400" />
          <span>Labor worked <strong className="font-semibold text-white">{shortDay(laborDate)}</strong></span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 pl-[18px] text-[10px] text-slate-400">
          {workloadDates.length === 1 && firstWorkloadDate
            ? <>Credited to workload from <strong className="font-semibold text-emerald-300">{shortDay(firstWorkloadDate)}</strong></>
            : <>Credited to <strong className="font-semibold text-emerald-300">{workloadDates.length} workload dates</strong></>}
          <Info size={11} className="shrink-0 text-blue-300 opacity-70 group-hover:opacity-100" />
        </span>
      </button>

      <HoverInfoPortal tooltipId={tooltipId} position={position}>
        <div className="flex items-start gap-2.5">
          <CalendarDays size={15} className="mt-0.5 shrink-0 text-blue-400" />
          <div>
            <div className="text-xs font-semibold text-white">Labor and workload date allocation</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              This employee worked the transferred hours on <strong className="text-white">{readableDate(laborDate)}</strong>.
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300">Shipment workload credited</div>
          {workloadDates.length > 0 ? (
            <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
              {workloadDates.map(date => <li key={date}>• {readableDate(date)}</li>)}
            </ul>
          ) : (
            <div className="mt-1.5 text-[11px] text-slate-400">No workload date was assigned.</div>
          )}
        </div>
        <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400">
          Labor or overtime completed on the following day remains credited to the original shipment workload date.
        </p>
      </HoverInfoPortal>
    </>
  );
}

function DayLaborCreditSummary({
  operationalDate,
  laborDates,
}: {
  operationalDate: string;
  laborDates: { date: string; allocationPercent: number; outputUnits: number }[];
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const tooltipId = `day-labor-credit-${operationalDate}`;

  if (laborDates.length === 0) return null;

  const isSingleSameDay = laborDates.length === 1 && laborDates[0].date === operationalDate;
  const summaryLabel = isSingleSameDay
    ? 'Same-day labor'
    : laborDates.length === 1
      ? `Labor from ${shortDay(laborDates[0].date)}`
      : `Labor from ${laborDates.length} dates`;

  const showTooltip = () => setPosition(computeTooltipPosition(triggerRef.current));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-describedby={position ? tooltipId : undefined}
        onMouseEnter={showTooltip}
        onMouseLeave={() => setPosition(null)}
        onFocus={showTooltip}
        onBlur={() => setPosition(null)}
        className="group mt-1 inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-800/50 px-1.5 py-0.5 text-[10px] font-normal text-slate-300 outline-none transition-colors hover:border-blue-400/50 hover:bg-blue-500/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400/70"
      >
        <span>{summaryLabel}</span>
        <Info size={10} className="shrink-0 text-blue-300 opacity-75 group-hover:opacity-100" />
      </button>

      <HoverInfoPortal tooltipId={tooltipId} position={position}>
        <div className="flex items-start gap-2.5">
          <CalendarDays size={15} className="mt-0.5 shrink-0 text-blue-400" />
          <div>
            <div className="text-xs font-semibold text-white">Labor credited to this day&apos;s workload</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Shipments received on <strong className="text-white">{readableDate(operationalDate)}</strong> were processed using labor from the following {laborDates.length === 1 ? 'date' : 'dates'}:
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-300">Credited labor breakdown</div>
          <ul className="mt-1.5 space-y-1.5 text-[11px] text-slate-200">
            {laborDates.map(item => (
              <li key={item.date} className="leading-snug">
                <span className="font-medium text-white">{readableDate(item.date)}</span>
                <span className="text-slate-300">
                  {' '}— {item.allocationPercent}% of that day&apos;s labor
                  {item.outputUnits > 0 ? ` (${number(item.outputUnits)} units)` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400">
          When shipments from this operational date are completed on later days, the labor and overtime worked on those days are credited back here.
        </p>
      </HoverInfoPortal>
    </>
  );
}

function number(value: number, digits = 0): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function MetricCard({ label, value, detail, color = '#f0f6ff' }: { label: string; value: string; detail?: string; color?: string }) {
  return <div className="rounded-xl p-4" style={panelStyle}><div className="text-[11px] uppercase tracking-wider" style={{ color: '#4b6a8a' }}>{label}</div><div className="text-2xl font-bold font-mono mt-1" style={{ color }}>{value}</div>{detail && <div className="text-xs mt-1" style={{ color: '#64748b' }}>{detail}</div>}</div>;
}

function OperationsDashboard({
  workspace,
  fromDate,
  toDate,
  today,
  onOpenCalculator,
}: {
  workspace: MailroomWorkspace;
  fromDate: string;
  toDate: string;
  today: string;
  onOpenCalculator?: (volume?: number) => void;
}) {
  const model = useMemo(() => buildMailroomOperationalModel(workspace, fromDate, toDate, today), [workspace, fromDate, toDate, today]);
  const dspBreakdown = useMemo(() => {
    const activePartners = workspace.dspPartners.filter(partner => partner.status === 'active');
    const activePartnerIds = new Set(activePartners.map(partner => partner.id));
    const entryIds = new Set(workspace.dailyEntries
      .filter(entry => entry.status === 'finalized' && entry.work_date >= fromDate && entry.work_date <= toDate)
      .map(entry => entry.id));
    const rows = workspace.clients.filter(client => client.status === 'active').map(client => {
      const byPartner = Object.fromEntries(activePartners.map(partner => [partner.id, 0])) as Record<string, number>;
      workspace.dspAllocations.forEach(allocation => {
        if (entryIds.has(allocation.daily_entry_id) && allocation.client_id === client.id && activePartnerIds.has(allocation.partner_id)) {
          byPartner[allocation.partner_id] = (byPartner[allocation.partner_id] ?? 0) + allocation.allocated_units;
        }
      });
      return { id: client.id, name: client.name, byPartner, total: Object.values(byPartner).reduce((sum, value) => sum + value, 0) };
    });
    return { partners: activePartners, rows };
  }, [workspace, fromDate, toDate]);
  const chartData = model.days.map(day => ({ date: shortDay(day.date), received: day.received, processed: day.processed, required: Number(day.requiredFte.toFixed(2)), available: day.scheduledDlp }));
  const utilization = model.totalRegularCapacityHours > 0 ? model.totalRequiredHours / model.totalRegularCapacityHours * 100 : 0;
  return <div className="space-y-4">
    {model.draftDates.length > 0 && <div className="p-3 rounded-lg text-xs" style={{ background: 'rgba(245,158,11,.08)', border: '1px solid rgba(245,158,11,.25)', color: '#fbbf24' }}>{model.draftDates.length} draft day{model.draftDates.length === 1 ? '' : 's'} excluded from official totals: {model.draftDates.join(', ')}</div>}
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      <MetricCard label="Received" value={number(model.totalReceived)} color="#3b82f6" />
      <MetricCard
        label="Regular Hours Capacity"
        value={`${number(model.totalRegularUnitsCapacity)} units`}
        detail={`Can do with regular hours (${model.totalReceived > 0 ? Math.round((model.totalRegularUnitsCapacity / model.totalReceived) * 100) : 100}% of received) · ${number(model.totalRegularCapacityHours, 1)}h labor`}
        color="#3b82f6"
      />
      <MetricCard
        label="Unmet Volume (Needs OT)"
        value={`${number(model.totalShortageUnits)} units`}
        detail={model.totalShortageUnits > 0 ? `${number(model.overtimeRecommendedHours, 1)}h overtime required to clear` : 'Fully covered within regular hours'}
        color={model.totalShortageUnits > 0 ? '#f59e0b' : '#10b981'}
      />
      <MetricCard label="Processed / Handover" value={number(model.totalProcessed)} color="#10b981" />
      <MetricCard label="Labor Hours Needed" value={`${number(model.totalRequiredHours, 1)}h`} color="#f59e0b" />
      <MetricCard label="Employees Required" value={number(model.averageRequiredFte, 1)} detail={`Peak ${number(model.peakRequiredFte, 1)}`} color="#f59e0b" />
      <MetricCard
        label="OT Required"
        value={`${number(model.overtimeRecommendedHours, 1)}h`}
        detail={`Est: SAR ${number(model.overtimeRecommendedCost, 2)}${model.uncoveredHours ? ` · ${number(model.uncoveredHours, 1)}h uncovered` : ''}`}
        color={model.uncoveredHours ? '#ef4444' : '#8b5cf6'}
      />
      <MetricCard
        label="OT Required / Person"
        value={`${number(model.averageOtRequiredPerPerson, 1)}h / person`}
        detail={`Across ${model.scheduledDlpCount || model.eligibleDlpCount || (model.ownDlp + model.threePlDlp)} DLP employees · ${number(model.overtimeRecommendedHours, 1)}h total`}
        color={model.averageOtRequiredPerPerson > (workspace.settings.max_overtime_hours_per_day || 3) ? '#ef4444' : '#8b5cf6'}
      />
      <MetricCard
        label="Actual OT (Done)"
        value={`${number(model.actualOvertimeHours, 1)}h`}
        detail={`Approved cost: SAR ${number(model.actualOvertimeCost, 2)}`}
        color="#10b981"
      />
      <MetricCard
        label="Approved OT Cost"
        value={`SAR ${number(model.actualOvertimeCost, 2)}`}
        detail={
          (workspace.settings.overtime_hourly_cost_own || workspace.settings.overtime_hourly_cost_3pl || workspace.settings.overtime_hourly_cost) > 0
            ? `Own: SAR ${number(workspace.settings.overtime_hourly_cost_own || workspace.settings.overtime_hourly_cost, 2)}/h · 3PL: SAR ${number(workspace.settings.overtime_hourly_cost_3pl || workspace.settings.overtime_hourly_cost, 2)}/h`
            : 'Set OT hourly cost in Setup'
        }
        color="#f59e0b"
      />
      <MetricCard label="OT Cost Saved" value={`SAR ${number(model.overtimeCostSaved, 2)}`} detail="Unused recommended OT" color="#10b981" />
      <MetricCard label="Additional 3PL" value={number(model.peakAdditional3pl)} detail="After available OT" color={model.peakAdditional3pl ? '#ef4444' : '#10b981'} />
      <MetricCard
        label="Cost per Shipment"
        value={model.totalProcessed > 0 ? `${model.currencyCode} ${number(model.costPerShipment, 2)}` : 'n.a.'}
        detail={`Salaries ${model.currencyCode} ${number(model.totalSalaryCost, 2)} · OT ${model.currencyCode} ${number(model.actualOvertimeCost, 2)} · Consumables ${model.currencyCode} ${number(model.totalConsumablesCost, 2)}`}
        color="#38bdf8"
      />
    </div>

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b" style={{ borderColor: '#1e3a5a' }}>
        <div>
          <div className="font-semibold text-sm text-white">Cost per Shipment breakdown</div>
          <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>
            Includes pro-rated department salaries, approved OT cost, and consumables across {number(model.totalProcessed)} processed shipments.
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider" style={{ color: '#64748b' }}>Total operating cost</div>
          <div className="font-mono font-bold text-sm text-white">
            {model.currencyCode} {number(model.totalOperatingCost, 2)}
            {model.totalProcessed > 0 && (
              <span className="ml-2 text-xs" style={{ color: '#38bdf8' }}>
                ({model.currencyCode} {number(model.costPerShipment, 2)} / shipment)
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x" style={{ borderColor: '#1e3a5a' }}>
        <div className="p-4 space-y-2">
          {[
            ['Salaries (pro-rated)', model.totalSalaryCost, model.salaryPerShipment, '#3b82f6'],
            ['Approved OT', model.actualOvertimeCost, model.otPerShipment, '#f59e0b'],
            ['Consumables', model.totalConsumablesCost, model.consumablesPerShipment, '#10b981'],
          ].map(([label, total, perShip, color]) => (
            <div key={String(label)} className="flex items-center justify-between p-2.5 rounded-lg" style={{ background: '#122338' }}>
              <span className="text-xs font-medium" style={{ color: '#cbd5e1' }}>{label}</span>
              <div className="text-right font-mono">
                <div className="text-xs font-bold" style={{ color: String(color) }}>{model.currencyCode} {number(Number(total), 2)}</div>
                <div className="text-[10px]" style={{ color: '#64748b' }}>
                  {model.totalProcessed > 0 ? `${model.currencyCode} ${number(Number(perShip), 3)} / shipment` : '—'}
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="p-4">
          <div className="text-xs font-semibold text-white mb-2">Consumables detail</div>
          {model.consumablesBreakdown.length === 0 ? (
            <div className="text-xs py-4 text-center" style={{ color: '#64748b' }}>
              No active consumables configured. Add them in Setup.
            </div>
          ) : (
            <div className="space-y-1.5">
              {model.consumablesBreakdown.map(item => (
                <div key={item.id} className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded" style={{ background: '#122338' }}>
                  <div>
                    <span className="text-slate-200">{item.name}</span>
                    <span className="ml-2 text-[10px] font-mono" style={{ color: '#64748b' }}>
                      {number(item.quantity)} × {number(item.unitCost, 3)}
                    </span>
                  </div>
                  <span className="font-mono font-semibold text-emerald-300">
                    {model.currencyCode} {number(item.totalCost, 2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {model.clientCosts.length > 0 && (
        <div className="border-t overflow-x-auto" style={{ borderColor: '#1e3a5a' }}>
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: '#122338', color: '#64748b' }}>
                <th className="text-left px-3 py-2">Client</th>
                <th className="text-right px-3 py-2">Processed</th>
                <th className="text-left px-3 py-2">Assigned Bag</th>
                <th className="text-right px-3 py-2">Consumables</th>
                <th className="text-right px-3 py-2">Labor (Sal + OT)</th>
                <th className="text-right px-3 py-2">Total Cost</th>
                <th className="text-right px-3 py-2">Cost / Shipment</th>
              </tr>
            </thead>
            <tbody>
              {model.clientCosts.map(c => (
                <tr key={c.clientId} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2 font-medium text-white">{c.clientName}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-300">{number(c.processed)}</td>
                  <td className="px-3 py-2 text-slate-300">
                    {c.bagName ? (
                      <span>{c.bagName} <span className="font-mono text-[10px]" style={{ color: '#64748b' }}>({number(c.bagUnitCost, 3)})</span></span>
                    ) : (
                      <span style={{ color: '#64748b' }}>No bag</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-emerald-300">
                    {model.currencyCode} {number(c.consumablesCost, 2)}
                    {c.processed > 0 && (
                      <div className="text-[10px]" style={{ color: '#64748b' }}>
                        {number(c.consumablesPerShipment, 3)} / sh
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-blue-300">{model.currencyCode} {number(c.allocatedLaborCost, 2)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-white">{model.currencyCode} {number(c.totalCost, 2)}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold" style={{ color: '#38bdf8' }}>
                    {c.processed > 0 ? `${model.currencyCode} ${number(c.costPerShipment, 2)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 font-semibold" style={{ borderColor: '#3b82f6', background: '#122338' }}>
                <td className="px-3 py-2 text-white">Overall</td>
                <td className="px-3 py-2 text-right font-mono text-white">{number(model.totalProcessed)}</td>
                <td className="px-3 py-2 text-[10px]" style={{ color: '#64748b' }}>All clients</td>
                <td className="px-3 py-2 text-right font-mono text-emerald-300">{model.currencyCode} {number(model.totalConsumablesCost, 2)}</td>
                <td className="px-3 py-2 text-right font-mono text-blue-300">{model.currencyCode} {number(model.totalSalaryCost + model.actualOvertimeCost, 2)}</td>
                <td className="px-3 py-2 text-right font-mono text-white">{model.currencyCode} {number(model.totalOperatingCost, 2)}</td>
                <td className="px-3 py-2 text-right font-mono text-sky-300">
                  {model.totalProcessed > 0 ? `${model.currencyCode} ${number(model.costPerShipment, 2)}` : 'n.a.'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>

    <TurnaroundAnalytics workspace={workspace} fromDate={fromDate} toDate={toDate} />

    <div className="grid xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 rounded-xl p-4" style={panelStyle}>
        <div className="flex items-center justify-between mb-3"><div className="font-semibold text-sm text-white">Daily shipment flow</div><div className="text-xs" style={{ color: '#4b6a8a' }}>{fromDate} to {toDate}</div></div>
        <ResponsiveContainer width="100%" height={250}><LineChart data={chartData}><CartesianGrid strokeDasharray="3 3" stroke="#1e3a5a" /><XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} /><YAxis tick={{ fill: '#64748b', fontSize: 10 }} /><Tooltip contentStyle={{ background: '#122338', border: '1px solid #1e3a5a', borderRadius: 8 }} /><Legend /><Line type="monotone" dataKey="received" name="Received" stroke="#3b82f6" strokeWidth={2} /><Line type="monotone" dataKey="processed" name="Processed" stroke="#10b981" strokeWidth={2} /></LineChart></ResponsiveContainer>
      </div>
      <div className="rounded-xl p-4" style={panelStyle}>
        <div className="font-semibold text-sm text-white mb-3">Mailroom workforce</div>
        <div className="space-y-3">
          {[
            ['Own DLP', model.ownDlp, '#3b82f6'],
            ['3PL DLP', model.threePlDlp, '#8b5cf6'],
            ['Managers / Non-DLP', model.nonDlp, '#64748b'],
            ['Regular capacity (volume)', `${number(model.totalRegularUnitsCapacity)} units (${model.totalReceived > 0 ? Math.round((model.totalRegularUnitsCapacity / model.totalReceived) * 100) : 100}%)`, '#3b82f6'],
            ['OT required per person', `${number(model.averageOtRequiredPerPerson, 1)}h / person`, model.averageOtRequiredPerPerson > 0 ? '#8b5cf6' : '#10b981'],
            ['Workload utilization', `${number(utilization, 0)}%`, utilization > 100 ? '#ef4444' : '#10b981'],
            [model.shortageHours > 0 ? 'Capacity shortage' : 'Surplus capacity', `${number(model.shortageHours > 0 ? model.shortageHours : model.surplusHours, 1)}h`, model.shortageHours > 0 ? '#ef4444' : '#10b981']
          ].map(([label, value, color]) => <div key={String(label)} className="flex justify-between items-center p-3 rounded-lg" style={{ background: '#122338' }}><span className="text-xs" style={{ color: '#94a3b8' }}>{label}</span><span className="font-mono font-bold" style={{ color: String(color) }}>{value}</span></div>)}
        </div>
      </div>
    </div>

    <div className="grid xl:grid-cols-2 gap-4">
      <div className="rounded-xl overflow-hidden" style={panelStyle}><div className="px-4 py-3 font-semibold text-sm text-white">Client flow and ending backlog</div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr style={{ background: '#122338', color: '#64748b' }}>{['Client', 'Received', 'Processed', 'Returns', 'Unprocessed backlog'].map(h => <th key={h} className="text-right first:text-left px-3 py-2">{h}</th>)}</tr></thead><tbody>{model.clients.map(client => <tr key={client.id} className="border-t" style={{ borderColor: '#1e3a5a' }}><td className="px-3 py-2 font-medium text-white">{client.name}</td>{[client.received, client.processed, client.returns, client.unprocessedBacklog].map((v, i) => <td key={i} className="px-3 py-2 text-right font-mono" style={{ color: i === 3 && v > 0 ? '#f59e0b' : '#94a3b8' }}>{number(v)}</td>)}</tr>)}</tbody></table></div><div className="grid grid-cols-3 gap-2 p-3 border-t" style={{ borderColor: '#1e3a5a' }}><div className="text-xs" style={{ color: '#64748b' }}>Returns received <strong className="block text-white font-mono">{number(model.totalReturnsReceived)}</strong></div><div className="text-xs" style={{ color: '#64748b' }}>Returns processed <strong className="block text-white font-mono">{number(model.totalReturnsProcessed)}</strong></div><div className="text-xs" style={{ color: '#64748b' }}>DSP allocated <strong className="block text-white font-mono">{number(model.totalDspAllocated)}</strong></div></div></div>
      <div className="rounded-xl overflow-hidden" style={panelStyle}><div className="px-4 py-3 font-semibold text-sm text-white">Activity staffing requirement</div><div className="max-h-[390px] overflow-auto"><table className="w-full text-xs"><thead className="sticky top-0"><tr style={{ background: '#122338', color: '#64748b' }}>{['Activity', 'Volume', 'Rate/hour', 'Hours', 'Avg employees', 'Peak employees'].map(h => <th key={h} className="text-right first:text-left px-3 py-2">{h}</th>)}</tr></thead><tbody>{model.activities.map(activity => <tr key={activity.id} className="border-t" style={{ borderColor: '#1e3a5a' }}><td className="px-3 py-2 text-white">{activity.name}</td><td className="px-3 py-2 text-right font-mono">{number(activity.volume)}</td><td className="px-3 py-2 text-right font-mono">{number(activity.rate)}</td><td className="px-3 py-2 text-right font-mono">{number(activity.laborHours, 1)}</td><td className="px-3 py-2 text-right font-mono" style={{ color: '#f59e0b' }}>{number(activity.averageEmployees, 1)}</td><td className="px-3 py-2 text-right font-mono" style={{ color: '#f59e0b' }}>{number(activity.peakEmployees, 1)}</td></tr>)}<tr className="border-t-2 font-semibold" style={{ borderColor: '#3b82f6' }}><td className="px-3 py-2 text-white">DLP workload requirement</td><td colSpan={2}></td><td className="px-3 py-2 text-right font-mono text-white">{number(model.totalRequiredHours, 1)}</td><td className="px-3 py-2 text-right font-mono text-white">{number(model.averageRequiredFte, 1)}</td><td className="px-3 py-2 text-right font-mono text-white">{number(model.peakRequiredFte, 1)}</td></tr><tr><td className="px-3 py-2" style={{ color: '#94a3b8' }}>Planned absence reserve ({number(workspace.settings.planned_absence_percent)}%)</td><td colSpan={3}></td><td className="px-3 py-2 text-right font-mono">{number(model.absenceReserveFte, 1)}</td><td></td></tr><tr className="font-semibold" style={{ background: '#122338' }}><td className="px-3 py-2 text-white">Total planned staff requirement</td><td colSpan={3}></td><td className="px-3 py-2 text-right font-mono text-white">{number(model.totalPlannedFte, 1)}</td><td></td></tr></tbody></table></div></div>
    </div>

    <DspAllocationTable mode="summary" partners={dspBreakdown.partners} rows={dspBreakdown.rows} />

    {model.transferredLabor && model.transferredLabor.length > 0 && (
      <div className="rounded-xl overflow-hidden" style={panelStyle}>
        <div className="px-4 py-3 flex items-center justify-between border-b" style={{ borderColor: '#1e3a5a' }}>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-blue-500/20 text-blue-400">
              <ArrowLeftRight size={14} />
            </span>
            <div>
              <div className="font-semibold text-sm text-white">Cross-Department Transferred Workforce</div>
              <div className="text-xs text-slate-400">
                Transferred support workforce (e.g. from FC) credited to Mailroom labor capacity & output
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-400">
              Transferred Support: <strong className="text-emerald-400 font-mono">{model.totalTransferredInHours}h</strong> ({model.totalTransferredInCount} workers)
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: '#122338', color: '#64748b' }}>
                <th className="text-left px-3.5 py-2">Employee</th>
                <th className="text-left px-3.5 py-2">Home Dept</th>
                <th className="text-left px-3.5 py-2">Assigned To</th>
                <th className="text-center px-3.5 py-2">Impact on Mailroom</th>
                <th className="text-left px-3.5 py-2">
                  <span className="block text-slate-300">Labor timing &amp; workload credit</span>
                  <span className="block text-[9px] font-normal text-slate-500">Hover a date summary for the full breakdown</span>
                </th>
                <th className="text-right px-3.5 py-2">Regular Hrs</th>
                <th className="text-right px-3.5 py-2">Overtime Hrs</th>
                <th className="text-right px-3.5 py-2">Total Hours</th>
                <th className="text-center px-3.5 py-2">Status</th>
                <th className="text-left px-3.5 py-2">Reason</th>
              </tr>
            </thead>
            <tbody>
              {model.transferredLabor.map(item => (
                <tr key={item.id} className="border-t border-[#1e3a5a]">
                  <td className="px-3.5 py-2 font-medium text-white">{item.employeeName} ({item.employeeCode})</td>
                  <td className="px-3.5 py-2 text-blue-300 font-semibold">{item.fromDepartmentName}</td>
                  <td className="px-3.5 py-2 text-emerald-300 font-semibold">{item.toDepartmentName}</td>
                  <td className="px-3.5 py-2 text-center">
                    {item.transferRole === 'incoming' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        +{item.regularHours}h Capacity Added
                      </span>
                    ) : item.transferRole === 'outgoing' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        -{item.regularHours}h Outgoing Support
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] text-slate-400 bg-slate-800">
                        Other Transfer
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1 font-sans text-slate-300">
                    <TransferDateCredit transferId={item.id} laborDate={item.date} workloadDates={item.creditedWorkDates} />
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono text-white">{item.regularHours}h</td>
                  <td className="px-3.5 py-2 text-right font-mono text-amber-300">{item.overtimeHours > 0 ? `+${item.overtimeHours}h OT` : '—'}</td>
                  <td className="px-3.5 py-2 text-right font-mono font-bold text-emerald-400">{item.totalHours}h</td>
                  <td className="px-3.5 py-2 text-center font-mono">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      {item.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3.5 py-2 text-slate-400">{item.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )}

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: '#1e3a5a' }}>
        <div>
          <div className="font-semibold text-sm text-white">Overtime tracking — Required vs Done (Approved)</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {model.totalTransferredInHours > 0 && (
            <div className="px-3 py-1.5 rounded-lg flex items-center gap-1.5 bg-blue-500/15 border border-blue-400/30 text-blue-300 shadow-sm">
              <ArrowLeftRight size={13} className="text-emerald-400" />
              <span className="text-slate-300">Transferred Support: </span>
              <strong className="font-mono text-emerald-300">+{number(model.totalTransferredInHours, 1)}h</strong>
              <span className="text-[10px] font-mono text-blue-200">({model.totalTransferredInCount} {model.totalTransferredInCount === 1 ? 'worker' : 'workers'})</span>
            </div>
          )}
          <div className="px-3 py-1.5 rounded-lg group relative cursor-help" style={{ background: '#122338', border: '1px solid #1e3a5a' }} title={`Own: ${model.ownDlp} · 3PL: ${model.threePlDlp}`}>
            <span style={{ color: '#94a3b8' }}>Active DLP: </span>
            <strong className="font-mono text-white">{model.totalActivePeriodDlpEmployees ?? model.eligibleDlpCount} employees</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#4b6a8a' }}>(period active)</span>
            <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-30 whitespace-nowrap">
              <div className="px-2.5 py-1.5 rounded-lg shadow-xl text-[11px] font-sans font-medium text-white flex items-center gap-2 border" style={{ background: '#0b1623', borderColor: '#3b82f6' }}>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                  <span>Own: <strong className="font-mono text-blue-300">{model.ownDlp}</strong></span>
                </span>
                <span style={{ color: '#475569' }}>·</span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                  <span>3PL: <strong className="font-mono text-amber-300">{model.threePlDlp}</strong></span>
                </span>
              </div>
              <div className="w-2 h-1 border-x-4 border-t-4 border-x-transparent" style={{ borderTopColor: '#3b82f6' }}></div>
            </div>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Regular Capacity: </span>
            <strong className="font-mono text-white">{number(model.totalRegularUnitsCapacity)} units</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#93c5fd' }}>({number(model.totalRegularCapacityHours, 1)}h)</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT Required: </span>
            <strong className="font-mono text-white">{number(model.overtimeRecommendedHours, 1)}h</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#c4b5fd' }}>(SAR {number(model.overtimeRecommendedCost, 2)})</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT / Person: </span>
            <strong className="font-mono" style={{ color: model.averageOtRequiredPerPerson > 0 ? '#c4b5fd' : '#10b981' }}>{number(model.averageOtRequiredPerPerson, 1)}h</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT Done (Approved): </span>
            <strong className="font-mono" style={{ color: '#10b981' }}>{number(model.actualOvertimeHours, 1)}h</strong>
            <span className="text-[10px] font-mono ml-1 font-semibold" style={{ color: '#6ee7b7' }}>({model.totalApprovedOtEmployees ?? 0} {model.totalApprovedOtEmployees === 1 ? 'employee' : 'employees'})</span>
            {model.totalTransferredOtHours > 0 && (
              <span className="text-[10px] font-mono text-amber-300 ml-1.5">
                (+{number(model.totalTransferredOtHours, 1)}h transfer OT)
              </span>
            )}
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Total Approved Cost: </span>
            <strong className="font-mono" style={{ color: '#f59e0b' }}>SAR {number(model.actualOvertimeCost, 2)}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg font-mono text-[11px] font-bold" style={{
            background: model.actualOvertimeHours >= model.overtimeRecommendedHours ? 'rgba(16,185,129,0.1)' : 'rgba(245,158,11,0.1)',
            color: model.actualOvertimeHours >= model.overtimeRecommendedHours ? '#10b981' : '#f59e0b',
            border: `1px solid ${model.actualOvertimeHours >= model.overtimeRecommendedHours ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.25)'}`,
          }}>
            {model.actualOvertimeHours >= model.overtimeRecommendedHours
              ? `+${number(model.actualOvertimeHours - model.overtimeRecommendedHours, 1)}h covered`
              : `${number(model.actualOvertimeHours - model.overtimeRecommendedHours, 1)}h shortage`}
          </div>
        </div>
      </div>

      {/* Cross-Department Impact Callout */}
      <div className="px-4 py-2.5 border-b flex items-start sm:items-center gap-2.5 text-xs" style={{ background: 'rgba(30, 58, 90, 0.3)', borderColor: '#1e3a5a' }}>
        <Info size={14} className="text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
        <div className="text-slate-300 leading-relaxed">
          <strong className="text-white">How Transferred Workforce Impacts Productivity:</strong> Transferred-in employees (e.g. from FC) automatically expand Mailroom regular hours capacity ({number(model.totalTransferredInHours, 1)}h credited), directly reducing required overtime. Any cross-department overtime worked is tracked under OT Done.
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              <th className="text-left px-3 py-2">Date</th>
              <th className="text-center px-3 py-2">Status</th>
              <th className="text-center px-3 py-2">Employees</th>
              <th className="text-right px-3 py-2">Received</th>
              <th className="text-right px-3 py-2">Regular Capacity</th>
              <th className="text-right px-3 py-2">Workload Demand</th>
              <th className="text-right px-3 py-2">OT Required</th>
              <th className="text-right px-3 py-2">OT / Person</th>
              <th className="text-right px-3 py-2">Req. Cost</th>
              <th className="text-right px-3 py-2">OT Done (Approved)</th>
              <th className="text-right px-3 py-2">Done Cost</th>
              <th className="text-right px-3 py-2">Variance</th>
              <th className="text-center px-3 py-2">Fulfillment</th>
            </tr>
          </thead>
          <tbody>
            {model.days.map(day => {
              const displayOtHours = Math.round(day.actualOvertimeHours * 10) / 10;
              const displayReqOtHours = Math.round(day.overtimeRecommendedHours * 10) / 10;
              const hasActualOt = displayOtHours > 0;
              const hasReqOt = displayReqOtHours > 0;
              const variance = day.actualOvertimeHours - day.overtimeRecommendedHours;
              const fulfillmentPercent = hasReqOt
                ? Math.min(100, Math.round((day.actualOvertimeHours / day.overtimeRecommendedHours) * 100))
                : (hasActualOt ? 100 : null);
              return (
                <tr key={day.date} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2 text-white font-medium whitespace-nowrap">
                    <div className="flex items-center justify-between gap-2">
                      <span>{shortDay(day.date)}</span>
                      {onOpenCalculator && day.received > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenCalculator(day.received)}
                          className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-blue-400"
                          title={`Calculate labor & OT for ${day.date} (${number(day.received)} units)`}
                        >
                          <Calculator size={12} />
                        </button>
                      )}
                    </div>
                    <DayLaborCreditSummary operationalDate={day.date} laborDates={day.laborDates} />
                  </td>
                  <td className="px-3 py-2 text-center uppercase text-[10px] font-semibold" style={{ color: day.status === 'finalized' ? '#10b981' : day.status === 'draft' ? '#f59e0b' : '#64748b' }}>
                    {day.status}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <div
                      className="group relative inline-flex flex-col items-center justify-center cursor-help px-2 py-0.5 rounded text-[11px] font-mono transition-colors"
                      style={{ background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)', color: '#93c5fd' }}
                      title={`Active DLP: ${day.activeDlpCount} employees (Own: ${day.activeOwnCount} · 3PL: ${day.activeThreePlCount})`}
                    >
                      <span className="font-medium">{day.activeDlpCount} {day.activeDlpCount === 1 ? 'employee' : 'employees'}</span>
                      {day.transferredInCount > 0 && (
                        <span className="text-[10px] font-semibold text-emerald-400 font-mono">
                          +{day.transferredInCount} transfer
                        </span>
                      )}
                      <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-30 whitespace-nowrap">
                        <div className="px-2.5 py-1.5 rounded-lg shadow-xl text-[11px] font-sans font-medium text-white flex flex-col gap-1 border" style={{ background: '#0b1623', borderColor: '#3b82f6' }}>
                          <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                              <span>Own: <strong className="font-mono text-blue-300">{day.activeOwnCount}</strong></span>
                            </span>
                            <span style={{ color: '#475569' }}>·</span>
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                              <span>3PL: <strong className="font-mono text-amber-300">{day.activeThreePlCount}</strong></span>
                            </span>
                          </div>
                          {day.transferredInCount > 0 && (
                            <div className="pt-1 border-t border-slate-700/60 flex flex-col gap-0.5">
                              <span className="flex items-center gap-1 text-emerald-300 font-semibold text-[11px]">
                                <ArrowLeftRight size={11} />
                                <span>Transferred Support: +{day.transferredInCount} ({day.transferredInRegHours}h regular{day.transferredInOtHours > 0 ? `, +${day.transferredInOtHours}h OT` : ''})</span>
                              </span>
                              {day.transferredWorkers?.map((w, idx) => (
                                <span key={idx} className="text-[10px] text-slate-300 pl-2">
                                  • {w.employeeName} ({w.fromDepartmentName}): {w.regularHours}h regular{w.overtimeHours > 0 ? ` + ${w.overtimeHours}h OT` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="w-2 h-1 border-x-4 border-t-4 border-x-transparent" style={{ borderTopColor: '#3b82f6' }}></div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-white font-medium">
                    {number(day.received)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: '#93c5fd' }}>
                    {number(day.regularUnitsCapacity)}
                    <div className="text-[10px]" style={{ color: '#64748b' }}>
                      {number(day.regularCapacityHours, 1)}h ({day.received > 0 ? Math.round((day.regularUnitsCapacity / day.received) * 100) : 100}%)
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: '#93c5fd' }}>{number(day.requiredHours, 1)}h</td>
                  <td className="px-3 py-2 text-right font-mono font-medium" style={{ color: day.overtimeRecommendedHours > 0 ? '#8b5cf6' : '#64748b' }}>
                    {number(day.overtimeRecommendedHours, 1)}h
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold" style={{ color: day.otRequiredPerPerson > 0 ? '#c4b5fd' : '#64748b' }}>
                    {number(day.otRequiredPerPerson, 1)}h
                    <div className="text-[10px]" style={{ color: '#64748b' }}>{day.eligibleDlpCount || day.scheduledDlp} DLP</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[11px]" style={{ color: day.overtimeRecommendedCost > 0 ? '#c4b5fd' : '#64748b' }}>
                    {day.overtimeRecommendedCost > 0 ? `SAR ${number(day.overtimeRecommendedCost, 2)}` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold" style={{ color: hasActualOt ? '#10b981' : '#64748b' }}>
                    {number(day.actualOvertimeHours, 1)}h
                    {hasActualOt && (
                      <div className="text-[10px] font-normal" style={{ color: '#6ee7b7' }}>
                        {day.actualOtEmployeesCount} {day.actualOtEmployeesCount === 1 ? 'employee' : 'employees'}
                      </div>
                    )}
                    {day.transferredInOtHours > 0 && (
                      <div className="text-[10px] text-amber-300 font-mono font-normal">
                        +{number(day.transferredInOtHours, 1)}h transfer OT
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold" style={{ color: hasActualOt && day.actualOvertimeCost > 0 ? '#f59e0b' : '#64748b' }}>
                    {hasActualOt && day.actualOvertimeCost > 0 ? `SAR ${number(day.actualOvertimeCost, 2)}` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[11px]" style={{ color: variance >= 0 ? '#10b981' : '#f59e0b' }}>
                    {hasReqOt || hasActualOt
                      ? `${variance >= 0 ? '+' : ''}${number(variance, 1)}h`
                      : '—'}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {fulfillmentPercent == null ? (
                      <span className="text-[10px]" style={{ color: '#64748b' }}>No OT required</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold font-mono" style={{
                        background: fulfillmentPercent >= 100 ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
                        color: fulfillmentPercent >= 100 ? '#6ee7b7' : '#fcd34d',
                        border: `1px solid ${fulfillmentPercent >= 100 ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.25)'}`,
                      }}>
                        {fulfillmentPercent}%
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 font-semibold" style={{ borderColor: '#3b82f6', background: '#122338' }}>
              <td colSpan={2} className="px-3 py-2.5 text-white">Period Totals</td>
              <td className="px-3 py-2.5 text-center">
                <div
                  className="group relative inline-flex flex-col items-center justify-center cursor-help px-2 py-0.5 rounded text-[11px] font-mono transition-colors"
                  style={{ background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.35)', color: '#93c5fd' }}
                  title={`Active DLP: ${model.totalActivePeriodDlpEmployees ?? (model.ownDlp + model.threePlDlp)} employees (Own: ${model.ownDlp} · 3PL: ${model.threePlDlp})`}
                >
                  <span className="font-medium">{model.totalActivePeriodDlpEmployees ?? (model.ownDlp + model.threePlDlp)} employees</span>
                  {model.totalTransferredInCount > 0 && (
                    <span className="text-[10px] text-emerald-400 font-mono font-normal">
                      +{model.totalTransferredInCount} transferred
                    </span>
                  )}
                  <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-30 whitespace-nowrap">
                    <div className="px-2.5 py-1.5 rounded-lg shadow-xl text-[11px] font-sans font-medium text-white flex items-center gap-2 border" style={{ background: '#0b1623', borderColor: '#3b82f6' }}>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                        <span>Own: <strong className="font-mono text-blue-300">{model.ownDlp}</strong></span>
                      </span>
                      <span style={{ color: '#475569' }}>·</span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                        <span>3PL: <strong className="font-mono text-amber-300">{model.threePlDlp}</strong></span>
                      </span>
                    </div>
                    <div className="w-2 h-1 border-x-4 border-t-4 border-x-transparent" style={{ borderTopColor: '#3b82f6' }}></div>
                  </div>
                </div>
              </td>
              <td className="px-3 py-2.5 text-right font-mono text-white">{number(model.totalReceived)}</td>
              <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#93c5fd' }}>
                {number(model.totalRegularUnitsCapacity)}
                <div className="text-[10px]" style={{ color: '#64748b' }}>({number(model.totalRegularCapacityHours, 1)}h)</div>
              </td>
              <td className="px-3 py-2.5 text-right font-mono text-white">{number(model.totalRequiredHours, 1)}h</td>
              <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#8b5cf6' }}>{number(model.overtimeRecommendedHours, 1)}h</td>
              <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#c4b5fd' }}>{number(model.averageOtRequiredPerPerson, 1)}h</td>
              <td className="px-3 py-2.5 text-right font-mono text-[11px]" style={{ color: '#c4b5fd' }}>SAR {number(model.overtimeRecommendedCost, 2)}</td>
              <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#10b981' }}>
                {number(model.actualOvertimeHours, 1)}h
                <div className="text-[10px] font-normal" style={{ color: '#6ee7b7' }}>
                  {model.totalApprovedOtEmployees ?? 0} {model.totalApprovedOtEmployees === 1 ? 'employee' : 'employees'}
                </div>
                {model.totalTransferredOtHours > 0 && (
                  <div className="text-[10px] text-amber-300 font-mono font-normal">
                    +{number(model.totalTransferredOtHours, 1)}h transfer OT
                  </div>
                )}
              </td>
              <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#f59e0b' }}>SAR {number(model.actualOvertimeCost, 2)}</td>
              <td className="px-3 py-2.5 text-right font-mono text-[11px]" style={{ color: model.actualOvertimeHours >= model.overtimeRecommendedHours ? '#10b981' : '#f59e0b' }}>
                {`${model.actualOvertimeHours >= model.overtimeRecommendedHours ? '+' : ''}${number(model.actualOvertimeHours - model.overtimeRecommendedHours, 1)}h`}
              </td>
              <td className="px-3 py-2.5 text-center text-[10px]" style={{ color: '#93c5fd' }}>
                {model.overtimeRecommendedHours > 0
                  ? `${Math.round((model.actualOvertimeHours / model.overtimeRecommendedHours) * 100)}% overall fulfillment`
                  : '—'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>

    {model.approvedOvertimeByEmployee.length > 0 && (
      <div className="rounded-xl overflow-hidden" style={panelStyle}>
        <div className="px-4 py-3 flex justify-between items-center border-b" style={{ borderColor: '#1e3a5a' }}>
          <div>
            <div className="font-semibold text-sm text-white">Approved overtime by employee — period breakdown</div>
            <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>Mailroom workforce who completed approved overtime in this period.</div>
          </div>
          <div className="text-xs font-mono" style={{ color: '#10b981' }}>
            {model.approvedOvertimeByEmployee.length} employee{model.approvedOvertimeByEmployee.length === 1 ? '' : 's'}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: '#122338', color: '#64748b' }}>
                <th className="text-left px-3 py-2">Employee</th>
                <th className="text-left px-3 py-2">Classification</th>
                <th className="text-right px-3 py-2">OT Days</th>
                <th className="text-right px-3 py-2">Approved Hours</th>
                <th className="text-right px-3 py-2">Hourly Cost</th>
                <th className="text-right px-3 py-2">Total OT Cost</th>
              </tr>
            </thead>
            <tbody>
              {model.approvedOvertimeByEmployee.map(emp => (
                <tr key={emp.employeeId} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2.5 text-white font-medium">
                    {emp.employeeName}
                    <div className="text-[10px]" style={{ color: '#64748b' }}>{emp.employeeCode}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="uppercase text-[10px] font-semibold px-2 py-0.5 rounded" style={{
                      background: emp.laborClass === 'dlp' ? 'rgba(37,99,235,0.12)' : 'rgba(100,116,139,0.12)',
                      color: emp.laborClass === 'dlp' ? '#93c5fd' : '#94a3b8',
                      border: `1px solid ${emp.laborClass === 'dlp' ? 'rgba(37,99,235,0.25)' : 'rgba(100,116,139,0.25)'}`,
                    }}>
                      {emp.laborClass.toUpperCase()} · {emp.employmentSource.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#93c5fd' }}>{emp.daysCount}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#10b981' }}>{number(emp.approvedHours, 1)}h</td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#94a3b8' }}>SAR {number(emp.hourlyCost, 2)}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#f59e0b' }}>SAR {number(emp.totalCost, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )}

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: '#1e3a5a' }}>
        <div>
          <div className="font-semibold text-sm text-white">Suggested overtime allocation & capacity per person using existing Mailroom DLP</div>
          <div className="text-xs mt-1" style={{ color: '#64748b' }}>
            Workforce capacity achievable with regular hours vs overtime required per person to complete received volume ({number(model.totalReceived)} units).
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Regular Capacity: </span>
            <strong className="font-mono text-white">{number(model.totalRegularUnitsCapacity)} units</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#93c5fd' }}>
              ({model.totalReceived > 0 ? Math.round((model.totalRegularUnitsCapacity / model.totalReceived) * 100) : 100}%)
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Unmet (Needs OT): </span>
            <strong className="font-mono" style={{ color: model.totalShortageUnits > 0 ? '#f59e0b' : '#10b981' }}>
              {number(model.totalShortageUnits)} units
            </strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT Req. / Person: </span>
            <strong className="font-mono" style={{ color: model.averageOtRequiredPerPerson > 0 ? '#c4b5fd' : '#10b981' }}>
              {number(model.averageOtRequiredPerPerson, 1)}h / person
            </strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#94a3b8' }}>
              (Total {number(model.overtimeRecommendedHours, 1)}h)
            </span>
          </div>
          {onOpenCalculator && (
            <button
              type="button"
              onClick={() => onOpenCalculator(model.totalReceived)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-blue-600 transition-colors"
              style={{ background: '#2563eb', color: '#fff' }}
              title="Open this workload in the Productivity Calculator"
            >
              <Calculator size={13} />
              Simulate in Calculator
            </button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              <th className="text-left px-3 py-2">Employee</th>
              <th className="text-left px-3 py-2">Classification</th>
              <th className="text-right px-3 py-2">Regular Hours</th>
              <th className="text-right px-3 py-2">Regular Capacity (Units)</th>
              <th className="text-right px-3 py-2">Required OT</th>
              <th className="text-right px-3 py-2">Total Shift Hours</th>
              <th className="text-right px-3 py-2">Max Daily OT Limit</th>
              <th className="text-right px-3 py-2">Est. OT Cost</th>
              <th className="text-center px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {model.overtimeAllocations.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-4 text-center text-xs" style={{ color: '#64748b' }}>
                  No scheduled Mailroom DLP employees found for this period.
                </td>
              </tr>
            ) : (
              model.overtimeAllocations.map(item => (
                <tr key={item.employeeId} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2.5 text-white font-medium">
                    {item.employeeName}
                    <div className="text-[10px]" style={{ color: '#64748b' }}>{item.employeeCode}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="uppercase text-[10px] font-semibold px-2 py-0.5 rounded" style={{
                      background: item.laborClass === 'dlp' ? 'rgba(37,99,235,0.12)' : 'rgba(100,116,139,0.12)',
                      color: item.laborClass === 'dlp' ? '#93c5fd' : '#94a3b8',
                      border: `1px solid ${item.laborClass === 'dlp' ? 'rgba(37,99,235,0.25)' : 'rgba(100,116,139,0.25)'}`,
                    }}>
                      {item.laborClass?.toUpperCase() ?? 'DLP'} · {item.employmentSource?.toUpperCase() ?? 'OWN'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#93c5fd' }}>
                    {number(item.regularHours ?? 0, 1)}h
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#10b981' }}>
                    {number(item.regularUnitsCapacity ?? 0)} units
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: item.hours > 0 ? '#c4b5fd' : '#64748b' }}>
                    {number(item.hours, 1)}h
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-white">
                    {number(item.totalShiftHours ?? (item.regularHours ?? 0) + item.hours, 1)}h
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#94a3b8' }}>
                    {number(item.maxOtHours ?? 0, 1)}h
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: (item.totalCost ?? 0) > 0 ? '#f59e0b' : '#64748b' }}>
                    {(item.totalCost ?? 0) > 0 ? `SAR ${number(item.totalCost ?? 0, 2)}` : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold font-mono" style={{
                      background: item.status === 'ineligible' ? 'rgba(239,68,68,0.12)' : item.status === 'capped' ? 'rgba(245,158,11,0.12)' : item.hours > 0 ? 'rgba(139,92,246,0.12)' : 'rgba(16,185,129,0.12)',
                      color: item.status === 'ineligible' ? '#fca5a5' : item.status === 'capped' ? '#fcd34d' : item.hours > 0 ? '#c4b5fd' : '#6ee7b7',
                      border: `1px solid ${item.status === 'ineligible' ? 'rgba(239,68,68,0.25)' : item.status === 'capped' ? 'rgba(245,158,11,0.25)' : item.hours > 0 ? 'rgba(139,92,246,0.25)' : 'rgba(16,185,129,0.25)'}`,
                    }}>
                      {item.status === 'ineligible' ? 'Ineligible' : item.status === 'capped' ? 'At Max Cap' : item.hours > 0 ? 'Within Cap' : 'Regular Only'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

function ProductivityCalculator({
  workspace,
  initialVolume,
  onOpenDashboard,
}: {
  workspace: MailroomWorkspace;
  initialVolume?: number | null;
  onOpenDashboard?: () => void;
}) {
  return (
    <ProductivityCalculatorCard
      workspace={workspace}
      initialVolume={initialVolume}
      onOpenDashboard={onOpenDashboard}
    />
  );
}

function DailyEntry({ workspace, today, workDate, setWorkDate, saving, onSave, onSaveMonths, onLoadRange }: { workspace: MailroomWorkspace; today: string; workDate: string; setWorkDate: (value: string) => void; saving: boolean; onSave: (input: MailroomDailyInput) => Promise<void>; onSaveMonths: (batches: Array<Parameters<typeof productivityService.saveMailroomMonth>[1]>) => Promise<void>; onLoadRange: (fromDate: string, toDate: string) => Promise<MailroomWorkspace | null> }) {
  const activeClients = workspace.clients.filter(client => client.status === 'active');
  const activePartners = workspace.dspPartners.filter(partner => partner.status === 'active');
  const isJntPartner = (value: string) => isJntProvider(value);
  const jntPartner = activePartners.find(partner => isJntPartner(partner.code) || isJntPartner(partner.name));
  const [clientValues, setClientValues] = useState<Record<string, MailroomDailyClientInput>>({});
  const [dspValues, setDspValues] = useState<Record<string, number>>({});
  const [consumableValues, setConsumableValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [importSummaries, setImportSummaries] = useState<Partial<Record<AymakanImportGroup, AymakanImportResult>>>({});
  const [pendingImportDays, setPendingImportDays] = useState<Partial<Record<AymakanImportGroup, MailroomDailyInput[]>>>({});
  const pendingImportDaysRef = useRef(pendingImportDays);
  pendingImportDaysRef.current = pendingImportDays;
  const [importError, setImportError] = useState<string | null>(null);
  const existingEntry = workspace.dailyEntries.find(entry => entry.work_date === workDate);
  const importSummary = useMemo<AymakanImportResult | null>(() => {
    const summaries = Object.values(importSummaries);
    if (summaries.length === 0) return null;
    const importedClients = new Map(summaries.flatMap(summary => summary.clients.map(client => [client.client_id, client] as const)));
    return {
      workDate,
      uniqueShipments: summaries.reduce((sum, summary) => sum + summary.uniqueShipments, 0),
      duplicateShipments: summaries.reduce((sum, summary) => sum + summary.duplicateShipments, 0),
      ignoredShipments: summaries.reduce((sum, summary) => sum + summary.ignoredShipments, 0),
      unmatchedCustomers: [...new Set(summaries.flatMap(summary => summary.unmatchedCustomers))].sort(),
      clients: activeClients.flatMap(client => importedClients.has(client.id) ? [importedClients.get(client.id)!] : []),
    };
  }, [activeClients, importSummaries, workDate]);

  useEffect(() => {
    const stagedValidationDay = pendingImportDaysRef.current.validation?.find(day => day.workDate === workDate);
    const stagedReceivingDay = pendingImportDaysRef.current.receiving?.find(day => day.workDate === workDate);

    const nextClients: Record<string, MailroomDailyClientInput> = {};
    activeClients.forEach(client => {
      const clientGroup = client.processing_mode === 'validation_gated' ? 'validation' : 'receiving';
      const stagedClient = clientGroup === 'validation'
        ? stagedValidationDay?.clients.find(item => item.client_id === client.id)
        : clientGroup === 'receiving'
          ? stagedReceivingDay?.clients.find(item => item.client_id === client.id)
          : undefined;

      const row = workspace.shipments.find(item => item.client_id === client.id && item.work_date === workDate);
      nextClients[client.id] = stagedClient ?? {
        client_id: client.id,
        received_units: row?.received_units ?? 0,
        processed_units: row?.processed_units ?? 0,
        backlog_released_units: row?.backlog_released_units ?? row?.processed_units ?? 0,
        batch_closed_units: row?.batch_closed_units ?? 0,
        return_units: row?.returns_received ?? 0,
      };
    });
    const entry = workspace.dailyEntries.find(item => item.work_date === workDate);
    const nextDsp: Record<string, number> = {};
    activeClients.forEach(client => activePartners.forEach(partner => {
      const key = dspCellKey(client.id, partner.id);
      const clientGroup = getAymakanImportGroup(client.code) ?? getAymakanImportGroup(client.name);
      const stagedDsp = clientGroup === 'validation'
        ? stagedValidationDay?.dspAllocations.find(item => item.client_id === client.id && item.partner_id === partner.id)
        : clientGroup === 'receiving'
          ? stagedReceivingDay?.dspAllocations.find(item => item.client_id === client.id && item.partner_id === partner.id)
          : undefined;

      nextDsp[key] = stagedDsp != null
        ? stagedDsp.allocated_units
        : (entry ? (workspace.dspAllocations.find(item => item.daily_entry_id === entry.id && item.client_id === client.id && item.partner_id === partner.id)?.allocated_units ?? 0) : 0);
    }));
    setClientValues(nextClients);
    setDspValues(nextDsp);
    const nextConsumables: Record<string, string> = {};
    (workspace.consumables ?? []).filter(c => c.status === 'active').forEach(item => {
      const existing = (workspace.dailyConsumables ?? []).find(dc =>
        (entry ? dc.daily_entry_id === entry.id : dc.work_date === workDate) && dc.consumable_id === item.id,
      );
      nextConsumables[item.id] = existing ? String(existing.quantity) : '';
    });
    setConsumableValues(nextConsumables);
    setNotes(entry?.notes ?? '');
    setImportSummaries({});
    setImportError(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workDate, workspace]);

  const setClientNumber = (clientId: string, field: 'received_units' | 'processed_units', raw: string) => {
    const value = Math.max(0, Math.floor(Number(raw) || 0));
    setClientValues(current => {
      const previous = current[clientId] ?? { client_id: clientId, received_units: 0, processed_units: 0 };
      const followsProcessed = (previous.backlog_released_units ?? previous.processed_units) === previous.processed_units
        && (previous.batch_closed_units ?? 0) === 0;
      return {
        ...current,
        [clientId]: {
          ...previous,
          [field]: value,
          ...(field === 'processed_units' && followsProcessed ? { backlog_released_units: value } : {}),
        },
      };
    });
  };
  const setClientReturn = (clientId: string, raw: string) => {
    const value = Math.max(0, Math.floor(Number(raw) || 0));
    setClientValues(current => ({
      ...current,
      [clientId]: {
        ...(current[clientId] ?? { client_id: clientId, received_units: 0, processed_units: 0 }),
        return_units: value,
      },
    }));
  };
  const historicalClientBacklog = (clientId: string) => {
    const client = activeClients.find(item => item.id === clientId);
    return (client?.opening_unprocessed_units ?? 0) + workspace.shipments
      .filter(row => row.client_id === clientId && row.work_date < workDate)
      .reduce((sum, row) => sum + row.received_units - row.backlog_released_units - row.batch_closed_units, 0);
  };
  const historicalReturnsBacklog = workspace.settings.opening_return_backlog + workspace.dailyEntries
    .filter(entry => entry.work_date < workDate)
    .reduce((sum, entry) => sum + entry.returns_received - entry.returns_processed, 0);
  const clientRows = activeClients.map(client => clientValues[client.id] ?? { client_id: client.id, received_units: 0, processed_units: 0 });
  const returnsReceived = clientRows.reduce((sum, row) => sum + (row.return_units ?? 0), 0);
  const returnsProcessed = returnsReceived;
  const processedTotal = clientRows.reduce((sum, row) => sum + row.processed_units, 0);
  const dspTotal = Object.values(dspValues).reduce((sum, value) => sum + value, 0);
  const dspRemaining = processedTotal - dspTotal;
  const clientDspTotals = Object.fromEntries(activeClients.map(client => [client.id, activePartners.reduce((sum, partner) => sum + (dspValues[dspCellKey(client.id, partner.id)] ?? 0), 0)])) as Record<string, number>;
  const overAllocatedDspClients = activeClients.filter(client => (clientDspTotals[client.id] ?? 0) > (clientValues[client.id]?.processed_units ?? 0));
  const invalidClients = activeClients.filter(client => {
    const row = clientValues[client.id];
    const backlogReduction = (row?.backlog_released_units ?? row?.processed_units ?? 0) + (row?.batch_closed_units ?? 0);
    return row && backlogReduction > historicalClientBacklog(client.id) + row.received_units;
  });
  const invalidReturns = returnsProcessed > historicalReturnsBacklog + returnsReceived;
  const preview = useMemo(() => buildMailroomDayPreview(workspace, workDate, clientRows, returnsReceived, dspTotal, today), [workspace, workDate, clientRows, returnsReceived, dspTotal, today]);
  const weekDates = dateRange(startOfSundayWeek(workDate), addDays(startOfSundayWeek(workDate), 6));
  const pendingImportDayCount = new Set(Object.values(pendingImportDays).flatMap(days => days?.map(day => day.workDate) ?? [])).size;

  const employeeOvertimeRows = useMemo(() => {
    return workspace.employees
      .filter(employee => isEmployeeActiveOnDate(employee, workDate))
      .map(employee => {
        const setting = workspace.employeeSettings.find(s => s.employee_id === employee.id);
        const schedule = workspace.schedules[employee.id]?.find(s => s.work_date === workDate);
        const attendance = workspace.attendance.filter(a => a.employee_id === employee.id && a.attendance_date === workDate);
        const nowMs = Date.now();
        const workedHours = attendance.reduce((sum, a) => {
          if (a.worked_minutes && a.worked_minutes > 0) return sum + a.worked_minutes / 60;
          if (a.check_in_at && !a.check_out_at) {
            return sum + Math.max(0, (nowMs - new Date(a.check_in_at).getTime()) / 3600000);
          }
          return sum;
        }, 0);
        const hasCheckedIn = attendance.some(
          a => Boolean(a.check_in_at) || a.status === 'present' || a.status === 'late',
        );
        const isCurrentlyWorking = attendance.some(a => Boolean(a.check_in_at) && !a.check_out_at);
        const { effectiveMinutes, approvedMinutes, requestedMinutes, status } = getEffectiveApprovedOvertimeMinutes(
          employee.id,
          workDate,
          workspace.attendance,
          workspace.overtimeRecords ?? []
        );
        const approvedHours = approvedMinutes / 60;
        const requestedHours = requestedMinutes / 60;
        const otHours = effectiveMinutes / 60;
        const hourlyRate = getEmployeeOtRate(setting, workspace.settings);
        const approvedCost = otHours * hourlyRate;
        const maxOt = setting?.max_overtime_hours_override ?? workspace.settings.max_overtime_hours_per_day;

        return {
          id: employee.id,
          name: employee.full_name,
          code: employee.employee_code,
          jobTitle: employee.job_title ?? '—',
          laborClass: setting?.labor_class ?? 'dlp',
          employmentSource: setting?.employment_source ?? 'own',
          overtimeEligible: setting?.overtime_eligible ?? true,
          maxOt,
          scheduleState: schedule?.state ?? 'unassigned',
          shiftName: schedule?.shift_name ?? (schedule?.state === 'working' ? 'Working' : schedule?.state ?? '—'),
          workedHours,
          hasCheckedIn,
          isCurrentlyWorking,
          requestedHours,
          approvedHours,
          otHours,
          status: status === 'none' && otHours > 0 ? 'pending' : status,
          hourlyRate,
          approvedCost,
        };
      })
      .sort((a, b) => b.otHours - a.otHours || a.name.localeCompare(b.name));
  }, [workspace, workDate]);

  const totalApprovedOtHours = employeeOvertimeRows.reduce((sum, r) => sum + r.otHours, 0);
  const totalApprovedOtCost = employeeOvertimeRows.reduce((sum, r) => sum + r.approvedCost, 0);
  const totalWorkedHours = employeeOvertimeRows.reduce((sum, r) => sum + r.workedHours, 0);
  const otVariance = totalApprovedOtHours - preview.overtimeHours;

  const copyPreviousDay = () => {
    const previous = addDays(workDate, -1);
    const next: Record<string, MailroomDailyClientInput> = {};
    activeClients.forEach(client => {
      const row = workspace.shipments.find(item => item.client_id === client.id && item.work_date === previous);
      next[client.id] = {
        client_id: client.id,
        received_units: row?.received_units ?? 0,
        processed_units: row?.processed_units ?? 0,
        backlog_released_units: row?.backlog_released_units ?? row?.processed_units ?? 0,
        batch_closed_units: row?.batch_closed_units ?? 0,
        return_units: row?.returns_received ?? 0,
      };
    });
    setClientValues(next);
    const prevEntry = workspace.dailyEntries.find(item => item.work_date === previous);
    const nextDsp: Record<string, number> = {};
    activeClients.forEach(client => activePartners.forEach(partner => {
      const key = dspCellKey(client.id, partner.id);
      nextDsp[key] = prevEntry
        ? (workspace.dspAllocations.find(item => item.daily_entry_id === prevEntry.id && item.client_id === client.id && item.partner_id === partner.id)?.allocated_units ?? 0)
        : 0;
    }));
    setDspValues(nextDsp);
  };
  const importAymakanSnapshot = async (files: File[], group: AymakanImportGroup) => {
    setImportError(null);
    try {
      const snapshots = await Promise.all(files.map(async file => parseAymakanFile(await file.text(), file.name)));
      const snapshot = {
        source: 'aymakan-portal' as const,
        work_date: workDate,
        shipments: snapshots.flatMap(item => item.shipments),
      };
      const groupClientIds = new Set(
        activeClients
          .filter(client => (group === 'validation' ? client.processing_mode === 'validation_gated' : client.processing_mode === 'immediate'))
          .map(client => client.id),
      );
      if (!snapshot.shipments.some(shipment => getAymakanImportGroup(shipment.customer, activeClients) === group)) {
        throw new Error(group === 'receiving'
          ? 'This export has no immediate-processing client shipments.'
          : 'This export has no validation-gated client shipments.');
      }
      const groupSnapshot = { ...snapshot, shipments: snapshot.shipments.filter(shipment => getAymakanImportGroup(shipment.customer, activeClients) === group) };
      const result = aggregateAymakanSnapshot(groupSnapshot, activeClients, workDate);
      const scopedResult = { ...result, clients: result.clients.filter(client => groupClientIds.has(client.client_id)) };
      // Clients actually present in the uploaded file. A receiving import rebuilds
      // every immediate client per date, so without this a Barq-only export would
      // zero out ELM/ELM Express (and vice versa). Only touch clients in the file;
      // preserve everyone else's existing values.
      const fileClientIds = new Set(
        aggregateAymakanSnapshot(groupSnapshot, activeClients).clients
          .filter(client => client.received_units + client.processed_units + client.batch_closed_units + client.backlog_released_units + client.return_units > 0)
          .map(client => client.client_id),
      );
      let stagedDays: MailroomDailyInput[] = [];
      if (group === 'validation') {
        const observedDates = groupSnapshot.shipments
          .flatMap(shipment => [shipment.receiving_date, shipment.validation_date, shipment.updated_date])
          .filter((date): date is string => Boolean(date))
          .sort();
        const firstObservedDate = observedDates[0];
        const lastObservedDate = observedDates.at(-1);
        if (!firstObservedDate || !lastObservedDate) throw new Error('This validation export has no Receiving or Validation dates.');
        const firstImportDate = firstCompleteAymakanMonthDate(firstObservedDate);
        if (firstImportDate > lastObservedDate) throw new Error('This validation export does not contain one complete calendar month.');
        const lastImportDate = workDate.slice(0, 7) === lastObservedDate.slice(0, 7) && workDate > lastObservedDate ? workDate : lastObservedDate;
        const importDates = dateRange(firstImportDate, lastImportDate);
        const importWorkspace = await onLoadRange(firstImportDate, lastImportDate);
        if (!importWorkspace) throw new Error('Mailroom productivity is not initialized for this organization.');
        const importResults = importDates.map(date => aggregateAymakanSnapshot(groupSnapshot, activeClients, date, firstImportDate));
        const importJntTotal = importResults.reduce((sum, day) => sum + day.clients.reduce((daySum, client) => daySum + (groupClientIds.has(client.client_id) ? client.jnt_units : 0), 0), 0);
        if (importJntTotal > 0 && !jntPartner) throw new Error('Add an active JNT DSP partner in Setup before importing this monthly export.');

        const importInputs = importDates.map((date, index) => {
          const dayResult = importResults[index];
          const validationByClient = new Map(dayResult.clients.filter(client => groupClientIds.has(client.client_id)).map(client => [client.client_id, client]));
          const entry = importWorkspace.dailyEntries.find(item => item.work_date === date);
          const existingNote = entry?.notes?.trim() ?? '';
          const auditNote = `Aymakan validation monthly import ${date.slice(0, 7)}`;
          const returnsByClient = aggregateAymakanReturnsByClient(groupSnapshot, activeClients, date);
          const shiftWindows = buildShiftTimeWindows(importWorkspace.shifts ?? []);
          const turnaroundMetrics = aggregateAymakanTurnaroundMetrics(groupSnapshot, activeClients, date, shiftWindows);
          const importedClientIds = new Set(validationByClient.keys());
          const clients = activeClients.map(client => {
            const imported = validationByClient.get(client.id);
            const pendingReceivingDay = pendingImportDays.receiving?.find(item => item.workDate === date);
            const pendingReceivingClient = pendingReceivingDay?.clients.find(item => item.client_id === client.id);
            const existing = importWorkspace.shipments.find(item => item.client_id === client.id && item.work_date === date);
            return imported
              ? {
                  client_id: client.id,
                  received_units: imported.received_units,
                  processed_units: imported.processed_units,
                  backlog_released_units: imported.backlog_released_units,
                  batch_closed_units: imported.batch_closed_units,
                  return_units: imported.return_units ?? returnsByClient.get(client.id) ?? 0,
                }
              : {
                  client_id: client.id,
                  received_units: pendingReceivingClient?.received_units ?? existing?.received_units ?? 0,
                  processed_units: pendingReceivingClient?.processed_units ?? existing?.processed_units ?? 0,
                  backlog_released_units: pendingReceivingClient?.backlog_released_units ?? existing?.backlog_released_units ?? existing?.processed_units ?? 0,
                  batch_closed_units: pendingReceivingClient?.batch_closed_units ?? existing?.batch_closed_units ?? 0,
                  return_units: pendingReceivingClient?.return_units ?? existing?.returns_received ?? 0,
                };
          });
          const totalReturns = clients.reduce((sum, client) => sum + (client.return_units ?? 0), 0);
          return {
            workDate: date,
            status: entry?.status ?? 'draft',
            clients,
            returnsReceived: totalReturns,
            returnsProcessed: totalReturns,
            dspAllocations: activeClients.flatMap(client => activePartners.map(partner => {
              const imported = validationByClient.get(client.id);
              const pendingReceivingDay = pendingImportDays.receiving?.find(item => item.workDate === date);
              const pendingDsp = pendingReceivingDay?.dspAllocations.find(item => item.client_id === client.id && item.partner_id === partner.id);
              const existing = entry ? importWorkspace.dspAllocations.find(item => item.daily_entry_id === entry.id && item.client_id === client.id && item.partner_id === partner.id) : undefined;
              return {
                client_id: client.id,
                partner_id: partner.id,
                allocated_units: imported
                  ? (partner.id === jntPartner?.id ? imported.jnt_units : 0)
                  : (pendingDsp?.allocated_units ?? existing?.allocated_units ?? 0),
              };
            })),
            notes: existingNote.includes(auditNote) ? existingNote : `${existingNote ? `${existingNote}\n` : ''}${auditNote}`,
            turnaroundMetrics: [
              ...[...importedClientIds].map(client_id => ({ client_id, warehouse_code: '__RESET__', total_minutes: 0, shipment_count: 0 })),
              ...turnaroundMetrics,
            ],
          };
        });
        stagedDays = importInputs;
      } else {
        const receivingDates = getAymakanReceivingDates(groupSnapshot, 'receiving', activeClients);
        const firstReceivingDate = receivingDates[0];
        const lastReceivingDate = receivingDates.at(-1);
        if (!firstReceivingDate || !lastReceivingDate) throw new Error('This receiving export has no Receiving dates.');
        const importWorkspace = await onLoadRange(firstReceivingDate, lastReceivingDate);
        if (!importWorkspace) throw new Error('Mailroom productivity is not initialized for this organization.');
        const receivingResults = receivingDates.map(date => aggregateAymakanSnapshot(groupSnapshot, activeClients, date));
        const receivingJntTotal = receivingResults.reduce((sum, day) => sum + day.clients.reduce((daySum, client) => daySum + (groupClientIds.has(client.client_id) ? client.jnt_units : 0), 0), 0);
        if (receivingJntTotal > 0 && !jntPartner) throw new Error('Add an active JNT DSP partner in Setup before importing this receiving export.');

        stagedDays = receivingDates.map((date, index) => {
          const receivingByClient = new Map(receivingResults[index].clients.filter(client => groupClientIds.has(client.client_id)).map(client => [client.client_id, client]));
          const entry = importWorkspace.dailyEntries.find(item => item.work_date === date);
          const existingNote = entry?.notes?.trim() ?? '';
          const auditNote = `Aymakan Barq/ELM receiving import ${date}`;
          const shiftWindows = buildShiftTimeWindows(importWorkspace.shifts ?? []);
          const turnaroundMetrics = aggregateAymakanTurnaroundMetrics(groupSnapshot, activeClients, date, shiftWindows);
          const returnsByClient = aggregateAymakanReturnsByClient(groupSnapshot, activeClients, date);
          const importedClientIds = new Set(receivingByClient.keys());
          const clients = activeClients.map(client => {
            const imported = receivingByClient.get(client.id);
            const pendingValidationDay = pendingImportDays.validation?.find(item => item.workDate === date);
            const pendingValidationClient = pendingValidationDay?.clients.find(item => item.client_id === client.id);
            const existing = importWorkspace.shipments.find(item => item.client_id === client.id && item.work_date === date);
            return imported && fileClientIds.has(client.id)
              ? {
                  client_id: client.id,
                  received_units: imported.received_units,
                  processed_units: imported.processed_units,
                  backlog_released_units: imported.backlog_released_units,
                  batch_closed_units: imported.batch_closed_units,
                  return_units: imported.return_units ?? returnsByClient.get(client.id) ?? 0,
                }
              : {
                  client_id: client.id,
                  received_units: pendingValidationClient?.received_units ?? existing?.received_units ?? 0,
                  processed_units: pendingValidationClient?.processed_units ?? existing?.processed_units ?? 0,
                  backlog_released_units: pendingValidationClient?.backlog_released_units ?? existing?.backlog_released_units ?? existing?.processed_units ?? 0,
                  batch_closed_units: pendingValidationClient?.batch_closed_units ?? existing?.batch_closed_units ?? 0,
                  return_units: pendingValidationClient?.return_units ?? existing?.returns_received ?? 0,
                };
          });
          const totalReturns = clients.reduce((sum, client) => sum + (client.return_units ?? 0), 0);
          return {
            workDate: date,
            status: entry?.status ?? 'draft',
            clients,
            returnsReceived: totalReturns,
            returnsProcessed: totalReturns,
            dspAllocations: activeClients.flatMap(client => activePartners.map(partner => {
              const imported = receivingByClient.get(client.id);
              const pendingValidationDay = pendingImportDays.validation?.find(item => item.workDate === date);
              const pendingDsp = pendingValidationDay?.dspAllocations.find(item => item.client_id === client.id && item.partner_id === partner.id);
              const existing = entry ? importWorkspace.dspAllocations.find(item => item.daily_entry_id === entry.id && item.client_id === client.id && item.partner_id === partner.id) : undefined;
              return {
                client_id: client.id,
                partner_id: partner.id,
                allocated_units: imported
                  ? (partner.id === jntPartner?.id ? imported.jnt_units : 0)
                  : (pendingDsp?.allocated_units ?? existing?.allocated_units ?? 0),
              };
            })),
            notes: existingNote.includes(auditNote) ? existingNote : `${existingNote ? `${existingNote}\n` : ''}${auditNote}`,
            turnaroundMetrics: [
              ...[...importedClientIds].map(client_id => ({ client_id, warehouse_code: '__RESET__', total_minutes: 0, shipment_count: 0 })),
              ...turnaroundMetrics,
            ],
          };
        });
      }
      const jntTotal = scopedResult.clients.reduce((sum, client) => sum + client.jnt_units, 0);
      if (jntTotal > 0 && !jntPartner) throw new Error('Add an active JNT DSP partner in Setup before importing this snapshot.');

      setPendingImportDays(current => ({ ...current, [group]: stagedDays }));

      const returnsByClientForWorkDate = aggregateAymakanReturnsByClient(groupSnapshot, activeClients, workDate);
      setClientValues(current => {
        const next = { ...current };
        scopedResult.clients.forEach(client => {
          if (!fileClientIds.has(client.client_id)) return;
          const previous = current[client.client_id];
          next[client.client_id] = {
            client_id: client.client_id,
            received_units: client.received_units,
            processed_units: client.processed_units,
            backlog_released_units: client.backlog_released_units,
            batch_closed_units: client.batch_closed_units,
            return_units: client.return_units ?? returnsByClientForWorkDate.get(client.client_id) ?? previous?.return_units ?? 0,
          };
        });
        return next;
      });
      setDspValues(current => {
        const next = { ...current };
        scopedResult.clients.filter(client => fileClientIds.has(client.client_id)).forEach(client => activePartners.forEach(partner => { next[dspCellKey(client.client_id, partner.id)] = 0; }));
        if (jntPartner) scopedResult.clients.filter(client => fileClientIds.has(client.client_id)).forEach(client => { next[dspCellKey(client.client_id, jntPartner.id)] = client.jnt_units; });
        return next;
      });
      const groupLabel = group === 'receiving' ? 'Barq/ELM receiving-date' : 'Urpay/Neoleap/Al Mawarid monthly validation';
      setNotes(current => `${current ? `${current}\n` : ''}Aymakan ${groupLabel} import ${scopedResult.workDate}: ${scopedResult.uniqueShipments} relevant shipments; ${scopedResult.duplicateShipments} duplicate rows excluded.`);
      setImportSummaries(current => ({ ...current, [group]: scopedResult }));
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Unable to import the Aymakan shipping export.');
    }
  };
  const saveImportedData = async () => {
    setImportError(null);
    try {
      const mergedByDate = new Map<string, MailroomDailyInput>();
      (['validation', 'receiving'] as AymakanImportGroup[]).forEach(group => {
        const groupClientIds = new Set(activeClients
          .filter(client => (group === 'validation' ? client.processing_mode === 'validation_gated' : client.processing_mode === 'immediate'))
          .map(client => client.id));
        (pendingImportDays[group] ?? []).forEach(day => {
          const current = mergedByDate.get(day.workDate);
          if (!current) {
            const dayReturns = day.clients.reduce((sum, client) => sum + (client.return_units ?? 0), 0);
            mergedByDate.set(day.workDate, {
              ...day,
              status: 'finalized',
              returnsReceived: dayReturns,
              returnsProcessed: dayReturns,
            });
            return;
          }
          const incomingClients = new Map(day.clients.filter(client => groupClientIds.has(client.client_id)).map(client => [client.client_id, client]));
          const incomingDsp = new Map(day.dspAllocations.filter(row => groupClientIds.has(row.client_id)).map(row => [dspCellKey(row.client_id, row.partner_id), row]));
          const incomingTurnaround = (day.turnaroundMetrics ?? []).filter(row => groupClientIds.has(row.client_id));
          const noteLines = [...new Set(`${current.notes}\n${day.notes}`.split('\n').map(line => line.trim()).filter(Boolean))];
          const mergedClients = current.clients.map(client => incomingClients.get(client.client_id) ?? client);
          const mergedReturns = mergedClients.reduce((sum, client) => sum + (client.return_units ?? 0), 0);
          mergedByDate.set(day.workDate, {
            ...current,
            status: 'finalized',
            clients: mergedClients,
            returnsReceived: mergedReturns,
            returnsProcessed: mergedReturns,
            dspAllocations: [...new Map([
              ...current.dspAllocations.map(row => [dspCellKey(row.client_id, row.partner_id), row] as const),
              ...incomingDsp.entries(),
            ]).values()],
            turnaroundMetrics: [
              ...(current.turnaroundMetrics ?? []).filter(row => !groupClientIds.has(row.client_id)),
              ...incomingTurnaround,
            ],
            notes: noteLines.join('\n'),
          });
        });
      });
      const days = [...mergedByDate.values()].sort((left, right) => left.workDate.localeCompare(right.workDate));
      if (days.length === 0) throw new Error('Upload an Aymakan export before saving.');
      if (jntPartner) {
        const importedGroupClientIds = new Set<string>();
        const expectedJnt = (['validation', 'receiving'] as AymakanImportGroup[]).reduce((total, group) => {
          const groupClientIds = new Set(activeClients
            .filter(client => getAymakanImportGroup(client.code) === group || getAymakanImportGroup(client.name) === group)
            .map(client => client.id));
          if ((pendingImportDays[group] ?? []).length > 0) groupClientIds.forEach(clientId => importedGroupClientIds.add(clientId));
          return total + (pendingImportDays[group] ?? []).reduce((dayTotal, day) => dayTotal + day.dspAllocations
            .filter(row => row.partner_id === jntPartner.id && groupClientIds.has(row.client_id))
            .reduce((sum, row) => sum + row.allocated_units, 0), 0);
        }, 0);
        const mergedJnt = days.reduce((total, day) => total + day.dspAllocations
          .filter(row => row.partner_id === jntPartner.id && importedGroupClientIds.has(row.client_id))
          .reduce((sum, row) => sum + row.allocated_units, 0), 0);
        if (mergedJnt !== expectedJnt) throw new Error(`J&T allocation merge failed: expected ${expectedJnt.toLocaleString()}, prepared ${mergedJnt.toLocaleString()}.`);
      }
      await onSaveMonths(groupAymakanImportDaysByMonth(days));
      setPendingImportDays({});
      setImportSummaries({});
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Unable to save the imported Aymakan data.');
    }
  };
  const activeConsumables = (workspace.consumables ?? []).filter(item => item.status === 'active');
  const autoBagQtyByConsumableId = useMemo(() => {
    const map = new Map<string, number>();
    activeClients.forEach(client => {
      if (!client.default_consumable_id) return;
      const processed = clientValues[client.id]?.processed_units ?? 0;
      if (processed > 0) {
        map.set(client.default_consumable_id, (map.get(client.default_consumable_id) ?? 0) + processed);
      }
    });
    return map;
  }, [activeClients, clientValues]);
  const submit = (status: MailroomDailyEntryStatus) => onSave({
    workDate,
    status,
    clients: clientRows,
    returnsReceived,
    returnsProcessed,
    dspAllocations: activeClients.flatMap(client => activePartners.map(partner => ({ client_id: client.id, partner_id: partner.id, allocated_units: dspValues[dspCellKey(client.id, partner.id)] ?? 0 }))),
    notes,
    consumables: activeConsumables.flatMap(item => {
      const raw = consumableValues[item.id]?.trim() ?? '';
      if (raw === '') {
        return [];
      }
      return [{ consumable_id: item.id, quantity: Math.max(0, Number(raw) || 0) }];
    }),
  });
  const cannotFinalize = invalidClients.length > 0 || invalidReturns || overAllocatedDspClients.length > 0;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="font-semibold text-white">Daily Mailroom entry</div>
        <div className="text-xs mt-1" style={{ color: '#64748b' }}>Upload daily or overall exports, then save and finalize every imported date with one click.</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Mailroom entry date" type="date" value={workDate} onChange={e => setWorkDate(e.target.value)} className="px-3 py-2 rounded-lg text-xs" style={fieldStyle} />
        <button type="button" onClick={copyPreviousDay} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs" style={{ ...fieldStyle, color: '#94a3b8' }}><Copy size={13} />Copy previous day</button>
      </div>
    </div>
    <AymakanImportModal
      saving={saving}
      importError={importError}
      importSummary={importSummary}
      pendingImportDayCount={pendingImportDayCount}
      onImportFiles={(files, group) => void importAymakanSnapshot(files, group)}
      onSaveImportedData={saveImportedData}
    />
    <div className="grid grid-cols-7 gap-1">{weekDates.map(date => { const status = workspace.dailyEntries.find(entry => entry.work_date === date)?.status ?? 'missing'; return <button key={date} type="button" onClick={() => setWorkDate(date)} className="p-2 rounded-lg text-center" style={{ background: date === workDate ? '#1d4ed8' : '#0d1b2e', border: '1px solid #1e3a5a' }}><div className="text-[10px]" style={{ color: date === workDate ? '#fff' : '#64748b' }}>{shortDay(date)}</div><div className="text-[9px] mt-1 uppercase" style={{ color: status === 'finalized' ? '#10b981' : status === 'draft' ? '#f59e0b' : '#475569' }}>{status}</div></button>; })}</div>

    <div className="grid xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 rounded-xl overflow-hidden" style={panelStyle}><div className="px-4 py-3 flex justify-between"><div className="font-semibold text-sm text-white">Client shipment flow</div>{existingEntry && <span className="text-[10px] uppercase font-bold" style={{ color: existingEntry.status === 'finalized' ? '#10b981' : '#f59e0b' }}>{existingEntry.status}</span>}</div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr style={{ background: '#122338', color: '#64748b' }}>{['Client', 'Opening / previous backlog', 'Received', 'Available', 'Processed / handover', 'Ending backlog'].map(header => <th key={header} className="text-right first:text-left px-3 py-2">{header}</th>)}</tr></thead><tbody>{activeClients.map(client => { const row = clientValues[client.id] ?? { client_id: client.id, received_units: 0, processed_units: 0 }; const opening = historicalClientBacklog(client.id); const available = opening + row.received_units; const backlogReduction = (row.backlog_released_units ?? row.processed_units) + (row.batch_closed_units ?? 0); const ending = available - backlogReduction; return <tr key={client.id} className="border-t" style={{ borderColor: '#1e3a5a' }}><td className="px-3 py-3 text-white font-medium">{client.name}</td><td className="px-3 py-3 text-right font-mono">{number(opening)}</td><td className="px-3 py-2 text-right"><input aria-label={`${client.name} received ${workDate}`} type="number" min="0" value={row.received_units} onChange={event => setClientNumber(client.id, 'received_units', event.target.value)} className="w-24 px-2 py-2 rounded text-right font-mono" style={fieldStyle} /></td><td className="px-3 py-3 text-right font-mono" style={{ color: '#93c5fd' }}>{number(available)}</td><td className="px-3 py-2 text-right"><input aria-label={`${client.name} processed ${workDate}`} type="number" min="0" value={row.processed_units} onChange={event => setClientNumber(client.id, 'processed_units', event.target.value)} className="w-24 px-2 py-2 rounded text-right font-mono" style={{ ...fieldStyle, borderColor: ending < 0 ? '#ef4444' : '#1e3a5a' }} /></td><td className="px-3 py-3 text-right font-mono" style={{ color: ending < 0 ? '#ef4444' : ending > 0 ? '#f59e0b' : '#10b981' }}>{number(ending)}</td></tr>; })}</tbody></table></div></div>
      <div className="space-y-4">
        <div className="rounded-xl overflow-hidden" style={panelStyle}><div className="px-4 py-3"><div className="font-semibold text-sm text-white">Client-wise returns</div><div className="text-xs mt-1" style={{ color: '#64748b' }}>MR-On hold by Updated At. Received and processed are recorded equally for each client.</div></div><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr style={{ background: '#122338', color: '#64748b' }}><th className="text-left px-3 py-2">Client</th><th className="text-right px-3 py-2">Returns received</th><th className="text-right px-3 py-2">Returns processed</th></tr></thead><tbody>{activeClients.map(client => { const value = clientValues[client.id]?.return_units ?? 0; return <tr key={client.id} className="border-t" style={{ borderColor: '#1e3a5a' }}><td className="px-3 py-2 text-white font-medium">{client.name}</td><td className="px-3 py-2 text-right"><input aria-label={`${client.name} returns received`} type="number" min="0" value={value} onChange={event => setClientReturn(client.id, event.target.value)} className="w-24 px-2 py-1 rounded text-right font-mono" style={fieldStyle} /></td><td className="px-3 py-2 text-right font-mono" style={{ color: '#10b981' }}>{number(value)}</td></tr>; })}</tbody><tfoot><tr className="border-t" style={{ borderColor: '#3b82f6' }}><td className="px-3 py-2 text-white font-semibold">Total</td><td className="px-3 py-2 text-right font-mono font-semibold text-white">{number(returnsReceived)}</td><td className="px-3 py-2 text-right font-mono font-semibold text-white">{number(returnsProcessed)}</td></tr></tfoot></table></div><div className="px-4 py-3 text-xs border-t" style={{ borderColor: '#1e3a5a', color: '#64748b' }}>Available return backlog: <span className="font-mono text-white">{number(historicalReturnsBacklog + returnsReceived)}</span></div></div>
        <div className="rounded-xl p-4" style={panelStyle}><div className="font-semibold text-sm text-white mb-3">Daily control totals</div><div className="space-y-2">{[['Received', clientRows.reduce((sum, row) => sum + row.received_units, 0)], ['Processed', processedTotal], ['JNT / DSP allocated', dspTotal], ['Non-DSP processed', dspRemaining]].map(([label, value]) => <div key={String(label)} className="flex justify-between p-2 rounded text-xs" style={{ background: '#122338', color: '#94a3b8' }}><span>{label}</span><strong className="font-mono text-white">{number(Number(value))}</strong></div>)}</div>{overAllocatedDspClients.length > 0 && <div className="text-xs mt-3" style={{ color: '#ef4444' }}>DSP allocation cannot exceed processed volume.</div>}</div>
      </div>
    </div>

    <DspAllocationTable
      mode="entry"
      activeClients={activeClients}
      activePartners={activePartners}
      clientValues={clientValues}
      dspValues={dspValues}
      onDspValueChange={(clientId, partnerId, val) =>
        setDspValues(current => ({ ...current, [dspCellKey(clientId, partnerId)]: val }))
      }
      overAllocatedClients={overAllocatedDspClients}
    />

    {activeConsumables.length > 0 && (
      <div className="rounded-xl overflow-hidden" style={panelStyle}>
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b" style={{ borderColor: '#1e3a5a' }}>
          <div>
            <div className="font-semibold text-sm text-white">Daily consumables usage</div>
            <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>
              Enter daily quantities for courier bags; per-shipment items (e.g. Zebra label roll) default to processed shipments ({number(processedTotal)}).
            </div>
          </div>
          <div className="text-xs font-mono font-bold text-emerald-300">
            Est. Consumables: {workspace.payrollSettings?.currency_code ?? 'SAR'}{' '}
            {number(
              activeConsumables.reduce((sum, item) => {
                const raw = consumableValues[item.id]?.trim() ?? '';
                const defaultQty = item.billing_basis === 'per_shipment'
                  ? processedTotal
                  : (autoBagQtyByConsumableId.get(item.id) ?? 0);
                const qty = raw !== ''
                  ? Math.max(0, Number(raw) || 0)
                  : defaultQty;
                return sum + qty * Number(item.unit_cost);
              }, 0),
              2,
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: '#122338', color: '#64748b' }}>
                <th className="text-left px-3 py-2">Consumable</th>
                <th className="text-right px-3 py-2">Cost / unit</th>
                <th className="text-left px-3 py-2">Basis</th>
                <th className="text-right px-3 py-2">Quantity used</th>
                <th className="text-right px-3 py-2">Total cost</th>
              </tr>
            </thead>
            <tbody>
              {activeConsumables.map(item => {
                const raw = consumableValues[item.id] ?? '';
                const defaultQty = item.billing_basis === 'per_shipment'
                  ? processedTotal
                  : (autoBagQtyByConsumableId.get(item.id) ?? 0);
                const qty = raw.trim() !== ''
                  ? Math.max(0, Number(raw) || 0)
                  : defaultQty;
                const total = qty * Number(item.unit_cost);
                return (
                  <tr key={item.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                    <td className="px-3 py-2 text-white font-medium">{item.name}</td>
                    <td className="px-3 py-2 text-right font-mono" style={{ color: '#94a3b8' }}>{number(Number(item.unit_cost), 3)}</td>
                    <td className="px-3 py-2" style={{ color: '#64748b' }}>
                      {item.billing_basis === 'per_shipment' ? 'Auto per shipment' : (defaultQty > 0 ? 'Auto from client bag' : 'Manual / none')}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder={String(defaultQty)}
                        value={raw}
                        onChange={e => setConsumableValues(current => ({ ...current, [item.id]: e.target.value }))}
                        className="w-28 px-2 py-1 rounded text-right font-mono"
                        style={fieldStyle}
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-300">
                      {workspace.payrollSettings?.currency_code ?? 'SAR'} {number(total, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    )}

    {(invalidClients.length > 0 || invalidReturns) && <div className="p-3 rounded-lg text-xs" style={{ background: 'rgba(239,68,68,.08)', border: '1px solid rgba(239,68,68,.25)', color: '#fca5a5' }}>{invalidClients.length > 0 ? `Processed volume exceeds available backlog for ${invalidClients.map(client => client.name).join(', ')}.` : 'Returns processed exceeds the available return backlog.'}</div>}
    {overAllocatedDspClients.length > 0 && activePartners.length > 0 && <div className="p-3 rounded-lg text-xs" style={{ background: 'rgba(239,68,68,.08)', border: '1px solid rgba(239,68,68,.25)', color: '#fca5a5' }}>Reduce DSP allocation for: {overAllocatedDspClients.map(client => client.name).join(', ')}. Allocation cannot exceed processed volume.</div>}

    <div className="rounded-xl overflow-hidden" style={panelStyle}><div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"><div><div className="font-semibold text-sm text-white">Live staffing impact</div><div className="text-xs" style={{ color: '#64748b' }}>Calculated before saving from the values above.</div></div><div className="flex flex-wrap gap-4 text-right"><div><div className="text-[10px]" style={{ color: '#64748b' }}>RECEIVED</div><div className="font-mono font-bold text-white">{number(preview.totalReceived)}</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>REGULAR CAPACITY</div><div className="font-mono font-bold" style={{ color: '#93c5fd' }}>{number(preview.regularUnitsCapacity)}</div><div className="text-[10px] font-mono" style={{ color: '#64748b' }}>{number(preview.regularCapacityHours, 1)}h regular</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>UNMET (NEEDS OT)</div><div className="font-mono font-bold" style={{ color: preview.shortageUnits > 0 ? '#f59e0b' : '#10b981' }}>{number(preview.shortageUnits)}</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>HOURS NEEDED</div><div className="font-mono font-bold text-white">{number(preview.requiredHours, 1)}h</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>EMPLOYEES</div><div className="font-mono font-bold" style={{ color: '#f59e0b' }}>{number(preview.requiredEmployees, 1)}</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>OT REQUIRED</div><div className="font-mono font-bold" style={{ color: '#8b5cf6' }}>{number(preview.overtimeHours, 1)}h</div><div className="text-[10px] font-mono" style={{ color: '#c4b5fd' }}>SAR {number(preview.overtimeCost, 2)}</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>OT / PERSON</div><div className="font-mono font-bold" style={{ color: preview.otRequiredPerPerson > 0 ? '#c4b5fd' : '#10b981' }}>{number(preview.otRequiredPerPerson, 1)}h</div><div className="text-[10px] font-mono" style={{ color: '#64748b' }}>{preview.eligibleDlp || preview.scheduledDlp} DLP</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>OT DONE (APPROVED)</div><div className="font-mono font-bold" style={{ color: totalApprovedOtHours >= preview.overtimeHours ? '#10b981' : '#f59e0b' }}>{number(totalApprovedOtHours, 1)}h</div><div className="text-[10px] font-mono" style={{ color: '#10b981' }}>SAR {number(totalApprovedOtCost, 2)}</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>APPROVED OT COST</div><div className="font-mono font-bold" style={{ color: '#f59e0b' }}>SAR {number(totalApprovedOtCost, 2)}</div><div className="text-[10px] font-mono" style={{ color: '#94a3b8' }}>{number(totalApprovedOtHours, 1)}h × rate</div></div><div><div className="text-[10px]" style={{ color: '#64748b' }}>EXTRA 3PL</div><div className="font-mono font-bold" style={{ color: preview.additionalEmployees ? '#ef4444' : '#10b981' }}>{preview.additionalEmployees}</div></div></div></div><div className="max-h-72 overflow-auto"><table className="w-full text-xs"><thead><tr style={{ background: '#122338', color: '#64748b' }}>{['Activity', 'Volume', 'Rate/hour', 'Hours', 'Employees required'].map(header => <th key={header} className="text-right first:text-left px-3 py-2">{header}</th>)}</tr></thead><tbody>{preview.activities.map(activity => <tr key={activity.id} className="border-t" style={{ borderColor: '#1e3a5a' }}><td className="px-3 py-2 text-white">{activity.name}</td><td className="px-3 py-2 text-right font-mono">{number(activity.volume)}</td><td className="px-3 py-2 text-right font-mono">{number(activity.rate)}</td><td className="px-3 py-2 text-right font-mono">{number(activity.laborHours, 1)}</td><td className="px-3 py-2 text-right font-mono" style={{ color: '#f59e0b' }}>{number(activity.averageEmployees, 1)}</td></tr>)}</tbody></table></div></div>

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b" style={{ borderColor: '#1e3a5a' }}>
        <div>
          <div className="font-semibold text-sm text-white">Approved employee overtime — {workDate}</div>
          <div className="text-xs mt-1" style={{ color: '#64748b' }}>Overtime hours and calculated cost (Hours × OT Rate/h) for the Mailroom workforce.</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Regular Capacity: </span>
            <strong className="font-mono text-white">{number(preview.regularUnitsCapacity)} units</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#93c5fd' }}>({number(preview.regularCapacityHours, 1)}h)</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT Required: </span>
            <strong className="font-mono text-white">{number(preview.overtimeHours, 1)}h</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#c4b5fd' }}>(SAR {number(preview.overtimeCost, 2)})</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT / Person: </span>
            <strong className="font-mono" style={{ color: preview.otRequiredPerPerson > 0 ? '#c4b5fd' : '#10b981' }}>{number(preview.otRequiredPerPerson, 1)}h</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>OT Done (Approved): </span>
            <strong className="font-mono" style={{ color: '#10b981' }}>{number(totalApprovedOtHours, 1)}h</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg" style={{ background: '#122338', border: '1px solid #1e3a5a' }}>
            <span style={{ color: '#94a3b8' }}>Total OT Cost: </span>
            <strong className="font-mono" style={{ color: '#f59e0b' }}>SAR {number(totalApprovedOtCost, 2)}</strong>
            <span className="text-[10px] font-mono ml-1" style={{ color: '#94a3b8' }}>({number(totalApprovedOtHours, 1)}h × rate)</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg font-mono text-[11px] font-bold" style={{
            background: otVariance >= 0 ? 'rgba(16,185,129,0.1)' : 'rgba(245,158,11,0.1)',
            color: otVariance >= 0 ? '#10b981' : '#f59e0b',
            border: `1px solid ${otVariance >= 0 ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.25)'}`,
          }}>
            {otVariance >= 0 ? `+${number(otVariance, 1)}h covered` : `${number(otVariance, 1)}h shortage`}
          </div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              <th className="text-left px-3 py-2">Employee</th>
              <th className="text-left px-3 py-2">Classification</th>
              <th className="text-left px-3 py-2">Shift / Schedule</th>
              <th className="text-right px-3 py-2">Worked</th>
              <th className="text-right px-3 py-2">OT Hours</th>
              <th className="text-center px-3 py-2">Status</th>
              <th className="text-right px-3 py-2">OT Rate</th>
              <th className="text-right px-3 py-2">Approved Cost</th>
            </tr>
          </thead>
          <tbody>
            {employeeOvertimeRows.length === 0 ? (
              <tr><td colSpan={8} className="p-4 text-center text-xs" style={{ color: '#64748b' }}>No employees registered in the Mailroom department.</td></tr>
            ) : (
              employeeOvertimeRows.map(row => (
                <tr key={row.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-white">{row.name}</div>
                    <div className="text-[10px]" style={{ color: '#64748b' }}>{row.code} · {row.jobTitle}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="uppercase text-[10px] font-semibold px-2 py-0.5 rounded" style={{
                      background: row.laborClass === 'dlp' ? 'rgba(37,99,235,0.12)' : 'rgba(100,116,139,0.12)',
                      color: row.laborClass === 'dlp' ? '#93c5fd' : '#94a3b8',
                      border: `1px solid ${row.laborClass === 'dlp' ? 'rgba(37,99,235,0.25)' : 'rgba(100,116,139,0.25)'}`,
                    }}>
                      {row.laborClass.toUpperCase()} · {row.employmentSource.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="text-slate-300">{row.shiftName}</span>
                    {!row.overtimeEligible && <span className="ml-1.5 text-[9px] text-rose-400 font-semibold">(No OT)</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: row.isCurrentlyWorking || row.hasCheckedIn ? '#10b981' : row.workedHours > 0 ? '#93c5fd' : (row.scheduleState === 'working' ? '#f59e0b' : '#64748b') }}>
                    {row.workedHours > 0
                      ? `${number(row.workedHours, 1)}h${row.isCurrentlyWorking ? ' (In)' : ''}`
                      : row.hasCheckedIn
                        ? 'Present'
                        : (row.scheduleState === 'working' ? '0h (Absent)' : '—')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {row.status === 'rejected' ? (
                      <span className="text-rose-400 font-mono text-[11px] line-through" title="Rejected by manager">
                        {number(row.requestedHours, 1)}h
                      </span>
                    ) : row.otHours > 0 ? (
                      <span className={`font-bold ${row.status === 'approved' ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {number(row.otHours, 1)}h
                      </span>
                    ) : (
                      <span style={{ color: '#64748b' }}>—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {row.status === 'approved' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold" style={{ background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.25)' }}>Approved</span>
                    ) : row.status === 'pending' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold" style={{ background: 'rgba(245,158,11,0.12)', color: '#fcd34d', border: '1px solid rgba(245,158,11,0.25)' }}>Recorded / Pending</span>
                    ) : row.status === 'rejected' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold" style={{ background: 'rgba(239,68,68,0.12)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.25)' }}>Rejected</span>
                    ) : (
                      <span style={{ color: '#475569' }}>—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#94a3b8' }}>
                    SAR {number(row.hourlyRate, 2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-medium" style={{ color: row.approvedCost > 0 ? '#f59e0b' : '#64748b' }}>
                    {row.approvedCost > 0 ? (
                      <div>
                        <div>SAR {number(row.approvedCost, 2)}</div>
                        <div className="text-[10px]" style={{ color: '#94a3b8' }}>{number(row.otHours, 1)}h × SAR {number(row.hourlyRate, 2)}</div>
                      </div>
                    ) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {employeeOvertimeRows.length > 0 && (
            <tfoot>
              <tr className="border-t-2" style={{ borderColor: '#3b82f6', background: '#122338' }}>
                <td colSpan={3} className="px-3 py-2.5 font-semibold text-white">Daily Workforce Overtime Totals</td>
                <td className="px-3 py-2.5 text-right font-mono font-semibold text-white">{number(totalWorkedHours, 1)}h</td>
                <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#10b981' }}>{number(totalApprovedOtHours, 1)}h</td>
                <td className="px-3 py-2.5 text-center text-[10px]" style={{ color: '#94a3b8' }}>{employeeOvertimeRows.filter(r => r.approvedHours > 0).length} with approved OT</td>
                <td className="px-3 py-2.5 text-right font-mono text-slate-400">—</td>
                <td className="px-3 py-2.5 text-right font-mono font-bold" style={{ color: '#f59e0b' }}>SAR {number(totalApprovedOtCost, 2)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>

    <div className="rounded-xl p-4 flex flex-wrap items-end justify-between gap-3" style={panelStyle}><label className="flex-1 min-w-64 text-xs" style={{ color: '#94a3b8' }}>Daily notes<textarea value={notes} onChange={event => setNotes(event.target.value)} rows={2} className="mt-1 w-full px-3 py-2 rounded-lg resize-none" style={fieldStyle} /></label><div className="flex gap-2"><button type="button" onClick={() => void submit('draft')} disabled={saving || invalidClients.length > 0 || invalidReturns} className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-40" style={{ background: '#334155', color: '#fff' }}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}Save draft</button><button type="button" onClick={() => void submit('finalized')} disabled={saving || cannotFinalize} className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-40" style={{ background: '#2563eb', color: '#fff' }}><CheckCircle2 size={14} />Finalize day</button></div></div>
  </div>;
}

function SetupPanel({ workspace, refresh }: { workspace: MailroomWorkspace; refresh: () => Promise<unknown> }) {
  const [saving, setSaving] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({
    name: '',
    code: '',
    mode: 'validation_gated' as 'immediate' | 'validation_gated',
    template: workspace.clients[1]?.id ?? workspace.clients[0]?.id ?? '',
  });
  const [newPartner, setNewPartner] = useState({ name: '', code: '' });
  const [newConsumable, setNewConsumable] = useState<{ name: string; unitCost: string; billingBasis: 'manual_qty' | 'per_shipment' }>({
    name: '',
    unitCost: '',
    billingBasis: 'manual_qty',
  });
  const [selectedClientId, setSelectedClientId] = useState<string>(workspace.clients[0]?.id ?? '');

  // Controlled/synced form drafts so refreshes or clamped saves immediately reflect in inputs.
  const [policyDrafts, setPolicyDrafts] = useState<Record<string, string>>({});
  const [backlogDrafts, setBacklogDrafts] = useState<Record<string, string>>({});
  const [activityRateDrafts, setActivityRateDrafts] = useState<Record<string, string>>({});
  const [empOtDrafts, setEmpOtDrafts] = useState<Record<string, string>>({});
  const [partnerNameDrafts, setPartnerNameDrafts] = useState<Record<string, string>>({});
  const [consumableDrafts, setConsumableDrafts] = useState<Record<string, { name: string; unitCost: string }>>({});

  useEffect(() => {
    setPolicyDrafts({
      standard_hours_per_day: String(workspace.settings.standard_hours_per_day),
      planned_absence_percent: String(workspace.settings.planned_absence_percent),
      max_overtime_hours_per_day: String(workspace.settings.max_overtime_hours_per_day),
      overtime_hourly_cost_own: String(workspace.settings.overtime_hourly_cost_own || workspace.settings.overtime_hourly_cost),
      overtime_hourly_cost_3pl: String(workspace.settings.overtime_hourly_cost_3pl || workspace.settings.overtime_hourly_cost),
      opening_return_backlog: String(workspace.settings.opening_return_backlog),
    });
    setBacklogDrafts(Object.fromEntries(workspace.clients.map(c => [c.id, String(c.opening_unprocessed_units)])));
    setActivityRateDrafts(Object.fromEntries(workspace.activities.map(a => [a.id, String(a.units_per_labor_hour)])));
    setEmpOtDrafts(Object.fromEntries(workspace.employeeSettings.map(s => [s.id, s.overtime_hourly_cost != null ? String(s.overtime_hourly_cost) : ''])));
    setPartnerNameDrafts(Object.fromEntries(workspace.dspPartners.map(p => [p.id, p.name])));
    setConsumableDrafts(
      Object.fromEntries(
        (workspace.consumables ?? []).map(c => [c.id, { name: c.name, unitCost: String(c.unit_cost) }]),
      ),
    );
    setNewClient(current => ({
      ...current,
      template: current.template && workspace.clients.some(c => c.id === current.template)
        ? current.template
        : (workspace.clients[1]?.id ?? workspace.clients[0]?.id ?? ''),
    }));
    setSelectedClientId(current => (current && workspace.clients.some(c => c.id === current) ? current : (workspace.clients[0]?.id ?? '')));
  }, [workspace]);

  const runSetupChange = async (operation: () => Promise<void>, fallback: string, okMessage?: string) => {
    setSaving(true);
    setSetupError(null);
    setSetupNotice(null);
    try {
      await operation();
      if (okMessage) setSetupNotice(okMessage);
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : fallback);
    } finally {
      setSaving(false);
    }
  };

  const savePolicy = async (field: string, value: number) => runSetupChange(async () => {
    const limits: Record<string, [number, number]> = {
      standard_hours_per_day: [0.25, 24],
      planned_absence_percent: [0, 99],
      max_overtime_hours_per_day: [0, 12],
      overtime_hourly_cost: [0, 10000],
      overtime_hourly_cost_own: [0, 10000],
      overtime_hourly_cost_3pl: [0, 10000],
      opening_return_backlog: [0, Number.MAX_SAFE_INTEGER],
    };
    const [minimum, maximum] = limits[field] ?? [0, Number.MAX_SAFE_INTEGER];
    const validValue = Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : minimum;
    setPolicyDrafts(current => ({ ...current, [field]: String(validValue) }));
    if (typeof window !== 'undefined') {
      if (field === 'overtime_hourly_cost_own') {
        localStorage.setItem(`mailroom_ot_rate_own_${workspace.settings.organization_id}`, String(validValue));
        workspace.settings.overtime_hourly_cost_own = validValue;
      }
      if (field === 'overtime_hourly_cost_3pl') {
        localStorage.setItem(`mailroom_ot_rate_3pl_${workspace.settings.organization_id}`, String(validValue));
        workspace.settings.overtime_hourly_cost_3pl = validValue;
      }
    }
    const updates: Record<string, number> = { [field]: validValue };
    if (field === 'overtime_hourly_cost_own') {
      updates.overtime_hourly_cost = validValue;
    }
    await productivityService.updateMailroomSettings(workspace.settings.id, updates);
    await refresh();
  }, 'Unable to update the Mailroom planning policy.');

  const createClient = async () => {
    if (!newClient.name.trim() || !newClient.code.trim()) return;
    await runSetupChange(async () => {
      const created = await productivityService.createMailroomClient({
        organizationId: workspace.settings.organization_id,
        branchId: workspace.settings.branch_id,
        code: newClient.code,
        name: newClient.name,
        processingMode: newClient.mode,
        templateClientId: newClient.template || undefined,
      });
      setNewClient(current => ({ ...current, name: '', code: '' }));
      setSelectedClientId(created.id);
      await refresh();
    }, 'Unable to add the Mailroom client.', `Client "${newClient.name.trim()}" added.`);
  };

  const createPartner = async () => {
    if (!newPartner.name.trim() || !newPartner.code.trim()) return;
    await runSetupChange(async () => {
      await productivityService.createDspPartner({
        organizationId: workspace.settings.organization_id,
        branchId: workspace.settings.branch_id,
        code: newPartner.code,
        name: newPartner.name,
      });
      setNewPartner({ name: '', code: '' });
      await refresh();
    }, 'Unable to add the DSP partner.', `DSP partner "${newPartner.name.trim()}" added.`);
  };

  const reinitializeMailroom = async () => {
    await runSetupChange(async () => {
      await productivityService.initializeMailroom(workspace.settings.organization_id);
      await refresh();
    }, 'Unable to re-run Mailroom initialization.', 'Mailroom defaults and unclassified employees were synchronized.');
  };

  const selectedClient = workspace.clients.find(client => client.id === selectedClientId) ?? workspace.clients[0] ?? null;
  const clientMappingActivities = workspace.activities.filter(activity => activity.volume_source === 'client_mapping');
  const activeEmployees = workspace.employees.filter(employee => employee.employment_status === 'active');
  const hasUnclassifiedEmployees = activeEmployees.some(
    employee => !workspace.employeeSettings.some(item => item.employee_id === employee.id),
  );
  const hasActiveJntPartner = workspace.dspPartners.some(
    partner => partner.status === 'active' && (isJntProvider(partner.code) || isJntProvider(partner.name)),
  );

  return <div className="space-y-4">
    {setupError && <div className="flex items-center gap-2 p-3 rounded-lg text-xs" style={{ background: 'rgba(239,68,68,.08)', border: '1px solid rgba(239,68,68,.25)', color: '#fca5a5' }}><AlertCircle size={13} />{setupError}</div>}
    {setupNotice && <div className="p-3 rounded-lg text-xs" style={{ background: 'rgba(16,185,129,.08)', border: '1px solid rgba(16,185,129,.2)', color: '#6ee7b7' }}>{setupNotice}</div>}
    {saving && <div className="text-xs flex items-center gap-2" style={{ color: '#93c5fd' }}><Loader2 size={12} className="animate-spin" />Saving setup changes…</div>}

    <div className="grid lg:grid-cols-3 gap-4">
      <div className="rounded-xl p-4" style={panelStyle}>
        <div className="font-semibold text-sm text-white mb-3">Planning policy</div>
        <div className="space-y-3">{[
          ['Standard productive hours/day', 'standard_hours_per_day', 0.25, 24],
          ['Planned absence %', 'planned_absence_percent', 0, 99],
          ['Maximum OT hours/day', 'max_overtime_hours_per_day', 0, 12],
          ['Own OT rate (SAR/h)', 'overtime_hourly_cost_own', 0, 10000],
          ['3PL OT rate (SAR/h)', 'overtime_hourly_cost_3pl', 0, 10000],
        ].map(([label, field, minimum, maximum]) => (
          <label key={String(field)} className="block text-xs" style={{ color: '#94a3b8' }}>
            {label}
            <input
              type="number"
              min={Number(minimum)}
              max={Number(maximum)}
              step="0.5"
              value={policyDrafts[String(field)] ?? ''}
              onChange={e => setPolicyDrafts(current => ({ ...current, [String(field)]: e.target.value }))}
              onBlur={e => void savePolicy(String(field), Number(e.target.value))}
              className="mt-1 w-full px-3 py-2 rounded-lg font-mono"
              style={fieldStyle}
            />
          </label>
        ))}</div>
      </div>

      <div className="lg:col-span-2 rounded-xl p-4" style={panelStyle}>
        <div className="font-semibold text-sm text-white mb-3">Add Mailroom client or bank</div>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={newClient.name} onChange={e => setNewClient(current => ({ ...current, name: e.target.value }))} placeholder="Client name" className="px-3 py-2 rounded-lg text-sm" style={fieldStyle} />
          <input value={newClient.code} onChange={e => setNewClient(current => ({ ...current, code: e.target.value }))} placeholder="Client code" className="px-3 py-2 rounded-lg text-sm" style={fieldStyle} />
          <select value={newClient.mode} onChange={e => setNewClient(current => ({ ...current, mode: e.target.value as 'immediate' | 'validation_gated' }))} className="px-3 py-2 rounded-lg text-sm" style={fieldStyle}>
            <option value="validation_gated">Validation-gated</option>
            <option value="immediate">Immediate processing</option>
          </select>
          <select value={newClient.template} onChange={e => setNewClient(current => ({ ...current, template: e.target.value }))} className="px-3 py-2 rounded-lg text-sm" style={fieldStyle}>
            <option value="">No workflow template</option>
            {workspace.clients.map(client => <option key={client.id} value={client.id}>Copy {client.name} workflow</option>)}
          </select>
        </div>
        <button
          type="button"
          onClick={() => void createClient()}
          disabled={saving || !newClient.name.trim() || !newClient.code.trim()}
          className="mt-3 flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-40"
          style={{ background: '#2563eb', color: '#fff' }}
        >
          <Plus size={14} />Add client
        </button>

        <div className="mt-4 space-y-2">
          {workspace.clients.map(client => (
            <div key={client.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg" style={{ background: '#122338', border: selectedClient?.id === client.id ? '1px solid #3b82f6' : '1px solid transparent' }}>
              <div>
                <div className="text-xs font-medium text-white">{client.name}</div>
                <div className="text-[10px]" style={{ color: '#64748b' }}>{client.code}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`${client.name} default bag`}
                  disabled={saving}
                  value={client.default_consumable_id ?? ''}
                  onChange={e => void runSetupChange(async () => {
                    await productivityService.updateMailroomClient(client.id, { default_consumable_id: e.target.value || null });
                    await refresh();
                  }, `Unable to update ${client.name}'s bag selection.`)}
                  className="px-2 py-1 rounded text-[11px]"
                  style={fieldStyle}
                >
                  <option value="">No bag (labels only)</option>
                  {(workspace.consumables ?? [])
                    .filter(c => c.status === 'active' && c.billing_basis === 'manual_qty')
                    .map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({number(Number(c.unit_cost), 3)})
                      </option>
                    ))}
                </select>
                <select
                  disabled={saving}
                  value={client.processing_mode}
                  onChange={e => void runSetupChange(async () => {
                    await productivityService.updateMailroomClient(client.id, { processing_mode: e.target.value as 'immediate' | 'validation_gated' });
                    await refresh();
                  }, `Unable to update ${client.name}'s processing mode.`)}
                  className="px-2 py-1 rounded text-[11px]"
                  style={fieldStyle}
                >
                  <option value="validation_gated">Validation-gated</option>
                  <option value="immediate">Immediate</option>
                </select>
                <button
                  type="button"
                  onClick={() => setSelectedClientId(client.id)}
                  className="px-2 py-1 rounded text-[11px] font-medium"
                  style={{ background: selectedClient?.id === client.id ? '#2563eb' : '#0d1b2e', color: '#e2e8f0', border: '1px solid #1e3a5a' }}
                >
                  Workflow
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void runSetupChange(async () => {
                    await productivityService.updateMailroomClient(client.id, { status: client.status === 'active' ? 'inactive' : 'active' });
                    await refresh();
                  }, `Unable to update ${client.name}.`)}
                  className="text-[10px] uppercase font-semibold px-2 py-1 rounded disabled:opacity-40"
                  style={{ color: client.status === 'active' ? '#10b981' : '#64748b', background: '#0d1b2e' }}
                >
                  {client.status}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  title={`Delete ${client.name}`}
                  aria-label={`Delete ${client.name}`}
                  onClick={() => {
                    const hasHistory = workspace.shipments.some(s => s.client_id === client.id)
                      || workspace.dspAllocations.some(a => a.client_id === client.id);
                    if (hasHistory) {
                      setSetupError(`Cannot delete ${client.name} because it has recorded shipments or DSP allocations. Set it to inactive instead.`);
                      return;
                    }
                    if (!window.confirm(`Delete Mailroom client "${client.name}" (${client.code})?`)) return;
                    void runSetupChange(async () => {
                      await productivityService.deleteMailroomClient(client.id);
                      await refresh();
                    }, `Unable to delete ${client.name}.`, `Client "${client.name}" deleted.`);
                  }}
                  className="p-1.5 rounded text-slate-400 hover:text-red-400 disabled:opacity-40"
                  style={{ background: '#0d1b2e' }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>

    {selectedClient && (
      <div className="rounded-xl overflow-hidden" style={panelStyle}>
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b" style={{ borderColor: '#1e3a5a' }}>
          <div>
            <div className="font-semibold text-sm text-white">Client workflow mapping — {selectedClient.name}</div>
            <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>
              Select which activities apply to {selectedClient.name}, their volume driver, and workload multiplier.
            </div>
          </div>
          <select
            value={selectedClient.id}
            onChange={e => setSelectedClientId(e.target.value)}
            className="px-3 py-1.5 rounded-lg text-xs"
            style={fieldStyle}
          >
            {workspace.clients.map(client => <option key={client.id} value={client.id}>{client.name} ({client.code})</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: '#122338', color: '#64748b' }}>
                <th className="text-left px-3 py-2">Enabled</th>
                <th className="text-left px-3 py-2">Activity</th>
                <th className="text-left px-3 py-2">Volume driver</th>
                <th className="text-right px-3 py-2">Multiplier</th>
              </tr>
            </thead>
            <tbody>
              {clientMappingActivities.map(activity => {
                const mapping = workspace.mappings.find(m => m.client_id === selectedClient.id && m.activity_id === activity.id);
                return (
                  <tr key={activity.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        disabled={saving}
                        checked={Boolean(mapping)}
                        onChange={e => void runSetupChange(async () => {
                          if (e.target.checked) {
                            await productivityService.upsertMailroomClientActivity({
                              organizationId: workspace.settings.organization_id,
                              branchId: workspace.settings.branch_id,
                              clientId: selectedClient.id,
                              activityId: activity.id,
                              volumeDriver: selectedClient.processing_mode === 'immediate' ? 'received' : 'processed',
                              workloadMultiplier: 1,
                            });
                          } else if (mapping) {
                            await productivityService.deleteMailroomClientActivity(mapping.id);
                          }
                          await refresh();
                        }, `Unable to update ${activity.name} mapping for ${selectedClient.name}.`)}
                      />
                    </td>
                    <td className="px-3 py-2 text-white">{activity.name}</td>
                    <td className="px-3 py-2">
                      <select
                        disabled={saving || !mapping}
                        value={mapping?.volume_driver ?? 'processed'}
                        onChange={e => void runSetupChange(async () => {
                          await productivityService.upsertMailroomClientActivity({
                            organizationId: workspace.settings.organization_id,
                            branchId: workspace.settings.branch_id,
                            clientId: selectedClient.id,
                            activityId: activity.id,
                            volumeDriver: e.target.value as 'received' | 'validated' | 'processed',
                            workloadMultiplier: mapping?.workload_multiplier ?? 1,
                          });
                          await refresh();
                        }, `Unable to update volume driver for ${activity.name}.`)}
                        className="px-2 py-1 rounded disabled:opacity-40"
                        style={fieldStyle}
                      >
                        <option value="received">Received</option>
                        <option value="processed">Processed</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        key={`${selectedClient.id}:${activity.id}:${mapping?.workload_multiplier ?? 'none'}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        disabled={saving || !mapping}
                        defaultValue={mapping?.workload_multiplier ?? 1}
                        onBlur={e => {
                          if (!mapping) return;
                          const mult = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                          if (mult === mapping.workload_multiplier) return;
                          void runSetupChange(async () => {
                            await productivityService.upsertMailroomClientActivity({
                              organizationId: workspace.settings.organization_id,
                              branchId: workspace.settings.branch_id,
                              clientId: selectedClient.id,
                              activityId: activity.id,
                              volumeDriver: mapping.volume_driver,
                              workloadMultiplier: mult,
                            });
                            await refresh();
                          }, `Unable to update multiplier for ${activity.name}.`);
                        }}
                        className="w-24 px-2 py-1 rounded text-right font-mono disabled:opacity-40"
                        style={fieldStyle}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    )}

    <div className="grid xl:grid-cols-2 gap-4">
      <div className="rounded-xl p-4" style={panelStyle}>
        <div className="font-semibold text-sm text-white mb-3">Opening backlog</div>
        <div className="text-xs mb-3" style={{ color: '#64748b' }}>Use these values when processing shipments received before the first day recorded in this module.</div>
        <div className="grid sm:grid-cols-2 gap-3">
          {workspace.clients.filter(client => client.status === 'active').map(client => (
            <label key={client.id} className="text-xs" style={{ color: '#94a3b8' }}>
              {client.name}
              <input
                type="number"
                min="0"
                value={backlogDrafts[client.id] ?? String(client.opening_unprocessed_units)}
                onChange={event => setBacklogDrafts(current => ({ ...current, [client.id]: event.target.value }))}
                onBlur={event => void runSetupChange(async () => {
                  const val = Math.max(0, Math.floor(Number(event.target.value) || 0));
                  setBacklogDrafts(current => ({ ...current, [client.id]: String(val) }));
                  await productivityService.updateMailroomClient(client.id, { opening_unprocessed_units: val });
                  await refresh();
                }, `Unable to update ${client.name}'s opening backlog.`)}
                className="mt-1 w-full px-3 py-2 rounded font-mono"
                style={fieldStyle}
              />
            </label>
          ))}
          <label className="text-xs" style={{ color: '#94a3b8' }}>
            Returns backlog
            <input
              type="number"
              min="0"
              value={policyDrafts.opening_return_backlog ?? String(workspace.settings.opening_return_backlog)}
              onChange={event => setPolicyDrafts(current => ({ ...current, opening_return_backlog: event.target.value }))}
              onBlur={event => void savePolicy('opening_return_backlog', Math.max(0, Math.floor(Number(event.target.value) || 0)))}
              className="mt-1 w-full px-3 py-2 rounded font-mono"
              style={fieldStyle}
            />
          </label>
        </div>
      </div>

      <div className="rounded-xl p-4" style={panelStyle}>
        <div className="font-semibold text-sm text-white mb-1">DSP partners</div>
        {!hasActiveJntPartner && (
          <div className="text-[11px] mb-3 px-2.5 py-1.5 rounded" style={{ background: 'rgba(245,158,11,.08)', border: '1px solid rgba(245,158,11,.25)', color: '#fbbf24' }}>
            No active JNT partner detected. Add or activate a JNT partner (e.g. code J_AND_T) to import Aymakan JNT volumes.
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 mt-2">
          <input value={newPartner.name} onChange={event => setNewPartner(current => ({ ...current, name: event.target.value }))} placeholder="Partner name" className="px-3 py-2 rounded-lg text-sm" style={fieldStyle} />
          <input value={newPartner.code} onChange={event => setNewPartner(current => ({ ...current, code: event.target.value }))} placeholder="Partner code" className="px-3 py-2 rounded-lg text-sm" style={fieldStyle} />
        </div>
        <button type="button" onClick={() => void createPartner()} disabled={saving || !newPartner.name.trim() || !newPartner.code.trim()} className="mt-3 flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-40" style={{ background: '#2563eb', color: '#fff' }}>
          <Plus size={14} />Add DSP partner
        </button>
        <div className="mt-4 space-y-2">
          {workspace.dspPartners.map(partner => (
            <div key={partner.id} className="flex items-center justify-between gap-2 p-2 rounded-lg" style={{ background: '#122338' }}>
              <div className="flex-1 min-w-0">
                <input
                  value={partnerNameDrafts[partner.id] ?? partner.name}
                  onChange={e => setPartnerNameDrafts(current => ({ ...current, [partner.id]: e.target.value }))}
                  onBlur={e => {
                    const nextName = e.target.value.trim();
                    if (!nextName || nextName === partner.name) {
                      setPartnerNameDrafts(current => ({ ...current, [partner.id]: partner.name }));
                      return;
                    }
                    void runSetupChange(async () => {
                      await productivityService.updateDspPartner(partner.id, { name: nextName });
                      await refresh();
                    }, `Unable to rename ${partner.name}.`);
                  }}
                  className="text-xs text-white bg-transparent border border-transparent focus:border-[#1e3a5a] rounded px-1.5 py-0.5 w-full"
                />
                <div className="text-[10px] px-1.5" style={{ color: '#64748b' }}>{partner.code}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void runSetupChange(async () => {
                    await productivityService.updateDspPartner(partner.id, { status: partner.status === 'active' ? 'inactive' : 'active' });
                    await refresh();
                  }, `Unable to update ${partner.name}.`)}
                  className="text-[10px] uppercase font-semibold px-2 py-1 rounded disabled:opacity-40"
                  style={{ color: partner.status === 'active' ? '#10b981' : '#64748b', background: '#0d1b2e' }}
                >
                  {partner.status}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  title={`Delete ${partner.name}`}
                  aria-label={`Delete ${partner.name}`}
                  onClick={() => {
                    const hasAllocations = workspace.dspAllocations.some(a => a.partner_id === partner.id);
                    if (hasAllocations) {
                      setSetupError(`Cannot delete ${partner.name} because it has historical DSP allocations. Set it to inactive instead.`);
                      return;
                    }
                    if (!window.confirm(`Delete DSP partner "${partner.name}" (${partner.code})?`)) return;
                    void runSetupChange(async () => {
                      await productivityService.deleteDspPartner(partner.id);
                      await refresh();
                    }, `Unable to delete ${partner.name}.`, `DSP partner "${partner.name}" deleted.`);
                  }}
                  className="p-1.5 rounded text-slate-400 hover:text-red-400 disabled:opacity-40"
                  style={{ background: '#0d1b2e' }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 font-semibold text-sm text-white">Activity productivity rates</div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              <th className="text-left px-3 py-2">Activity</th>
              <th className="text-right px-3 py-2">Shipments / labor-hour</th>
              <th className="text-center px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {workspace.activities.map(activity => (
              <tr key={activity.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                <td className="px-3 py-2 text-white">{activity.name}</td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min="0.01"
                    value={activityRateDrafts[activity.id] ?? String(activity.units_per_labor_hour)}
                    onChange={event => setActivityRateDrafts(current => ({ ...current, [activity.id]: event.target.value }))}
                    onBlur={event => void runSetupChange(async () => {
                      const rate = Number(event.target.value);
                      if (!Number.isFinite(rate) || rate <= 0) {
                        setActivityRateDrafts(current => ({ ...current, [activity.id]: String(activity.units_per_labor_hour) }));
                        throw new Error('Productivity rate must be greater than zero.');
                      }
                      await productivityService.updateMailroomActivity(activity.id, { units_per_labor_hour: rate });
                      await refresh();
                    }, `Unable to update ${activity.name}.`)}
                    className="w-28 px-2 py-1 rounded text-right font-mono"
                    style={fieldStyle}
                  />
                </td>
                <td className="px-3 py-2 text-center">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void runSetupChange(async () => {
                      await productivityService.updateMailroomActivity(activity.id, { status: activity.status === 'active' ? 'inactive' : 'active' });
                      await refresh();
                    }, `Unable to update ${activity.name}.`)}
                    className="text-[10px] uppercase font-semibold px-2 py-1 rounded disabled:opacity-40"
                    style={{ color: activity.status === 'active' ? '#10b981' : '#64748b', background: '#122338' }}
                  >
                    {activity.status}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-sm text-white">Mailroom labor classification &amp; OT rates</div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void reinitializeMailroom()}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
          style={{
            background: hasUnclassifiedEmployees ? '#2563eb' : '#122338',
            color: '#fff',
            border: '1px solid #1e3a5a',
          }}
        >
          {hasUnclassifiedEmployees ? 'Re-run initialization (sync new employees)' : 'Sync Mailroom defaults'}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              {['Employee', 'Job title', 'Labor class', 'Source', 'OT eligible', 'OT rate (SAR/h)'].map(h => <th key={h} className="text-left px-3 py-2">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {activeEmployees.length === 0 ? (
              <tr className="border-t" style={{ borderColor: '#1e3a5a' }}>
                <td colSpan={6} className="px-3 py-4 text-center" style={{ color: '#64748b' }}>
                  No active Mailroom employees found.
                </td>
              </tr>
            ) : activeEmployees.map(employee => {
              const setting = workspace.employeeSettings.find(item => item.employee_id === employee.id);
              const directDefault = /labou?r|worker|operation assistant/i.test(employee.job_title ?? '');
              const laborClass = setting?.labor_class ?? (directDefault ? 'dlp' : 'non_dlp');
              const employmentSource = setting?.employment_source ?? (/^3PL/i.test(employee.employee_code ?? '') ? '3pl' : 'own');
              const overtimeEligible = setting?.overtime_eligible ?? directDefault;
              const draftKey = setting?.id ?? employee.id;
              const defaultRate = employmentSource === '3pl'
                ? (workspace.settings.overtime_hourly_cost_3pl || workspace.settings.overtime_hourly_cost)
                : (workspace.settings.overtime_hourly_cost_own || workspace.settings.overtime_hourly_cost);
              const update = async (changes: Record<string, unknown>) => runSetupChange(async () => {
                if (setting) {
                  if ('overtime_hourly_cost' in changes && typeof window !== 'undefined') {
                    localStorage.setItem(`mailroom_emp_ot_${setting.id}`, String(changes.overtime_hourly_cost ?? ''));
                    setting.overtime_hourly_cost = changes.overtime_hourly_cost as number | null;
                  }
                  await productivityService.updateMailroomEmployee(setting.id, changes);
                } else {
                  await productivityService.upsertMailroomEmployeeSetting(
                    workspace.settings.organization_id,
                    workspace.settings.branch_id,
                    employee,
                    changes,
                  );
                }
                await refresh();
              }, `Unable to update ${employee.full_name}'s labor classification.`);
              return (
                <tr key={employee.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                  <td className="px-3 py-2 text-white">
                    {employee.full_name}
                    <div style={{ color: '#64748b' }}>{employee.employee_code}</div>
                  </td>
                  <td className="px-3 py-2" style={{ color: '#94a3b8' }}>{employee.job_title ?? '—'}</td>
                  <td className="px-3 py-2">
                    <select disabled={saving} value={laborClass} onChange={e => void update({ labor_class: e.target.value })} style={fieldStyle} className="px-2 py-1 rounded disabled:opacity-40">
                      <option value="dlp">DLP</option>
                      <option value="non_dlp">Non-DLP</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select disabled={saving} value={employmentSource} onChange={e => void update({ employment_source: e.target.value })} style={fieldStyle} className="px-2 py-1 rounded disabled:opacity-40">
                      <option value="own">Own</option>
                      <option value="3pl">3PL</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input disabled={saving} type="checkbox" checked={overtimeEligible} onChange={e => void update({ overtime_eligible: e.target.checked })} />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      disabled={saving}
                      type="number"
                      min="0"
                      step="1"
                      placeholder={`Default (${defaultRate})`}
                      value={empOtDrafts[draftKey] ?? ''}
                      onChange={e => setEmpOtDrafts(current => ({ ...current, [draftKey]: e.target.value }))}
                      onBlur={e => void update({ overtime_hourly_cost: e.target.value.trim() === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
                      style={fieldStyle}
                      className="w-28 px-2 py-1 rounded text-right font-mono disabled:opacity-40"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>

    <div className="rounded-xl overflow-hidden" style={panelStyle}>
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b" style={{ borderColor: '#1e3a5a' }}>
        <div>
          <div className="font-semibold text-sm text-white">Consumables &amp; Cost / unit</div>
          <div className="text-xs mt-0.5" style={{ color: '#64748b' }}>
            Configure packaging and label costs included in Cost per Shipment (Salaries + OT + Consumables).
          </div>
        </div>
        {(workspace.consumables ?? []).length === 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void runSetupChange(async () => {
              await productivityService.seedDefaultMailroomConsumables(workspace.settings.organization_id);
              await refresh();
            }, 'Unable to load default consumables.', 'Default consumables loaded.')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
            style={{ background: '#2563eb', color: '#fff' }}
          >
            Load default consumables
          </button>
        )}
      </div>

      <div className="p-4 border-b flex flex-wrap items-end gap-3" style={{ borderColor: '#1e3a5a' }}>
        <label className="flex-1 min-w-48 text-xs" style={{ color: '#94a3b8' }}>
          Consumable
          <input
            value={newConsumable.name}
            onChange={e => setNewConsumable(current => ({ ...current, name: e.target.value }))}
            placeholder="e.g. Courier bag – small"
            className="mt-1 w-full px-3 py-2 rounded-lg text-xs"
            style={fieldStyle}
          />
        </label>
        <label className="w-32 text-xs" style={{ color: '#94a3b8' }}>
          Cost / unit ({workspace.payrollSettings?.currency_code ?? 'SAR'})
          <input
            type="number"
            min="0"
            step="0.001"
            value={newConsumable.unitCost}
            onChange={e => setNewConsumable(current => ({ ...current, unitCost: e.target.value }))}
            placeholder="0.050"
            className="mt-1 w-full px-3 py-2 rounded-lg text-xs font-mono text-right"
            style={fieldStyle}
          />
        </label>
        <label className="w-40 text-xs" style={{ color: '#94a3b8' }}>
          Billing basis
          <select
            value={newConsumable.billingBasis}
            onChange={e => setNewConsumable(current => ({ ...current, billingBasis: e.target.value as 'manual_qty' | 'per_shipment' }))}
            className="mt-1 w-full px-3 py-2 rounded-lg text-xs"
            style={fieldStyle}
          >
            <option value="manual_qty">Daily quantity</option>
            <option value="per_shipment">Per shipment (auto)</option>
          </select>
        </label>
        <button
          type="button"
          disabled={saving || !newConsumable.name.trim()}
          onClick={() => void runSetupChange(async () => {
            await productivityService.createMailroomConsumable({
              organizationId: workspace.settings.organization_id,
              branchId: workspace.settings.branch_id,
              name: newConsumable.name,
              unitCost: Math.max(0, Number(newConsumable.unitCost) || 0),
              billingBasis: newConsumable.billingBasis,
            });
            setNewConsumable({ name: '', unitCost: '', billingBasis: 'manual_qty' });
            await refresh();
          }, 'Unable to add consumable.', `Consumable "${newConsumable.name.trim()}" added.`)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-40"
          style={{ background: '#2563eb', color: '#fff' }}
        >
          <Plus size={14} />Add consumable
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: '#122338', color: '#64748b' }}>
              <th className="text-left px-3 py-2">Consumable</th>
              <th className="text-right px-3 py-2">Cost / unit ({workspace.payrollSettings?.currency_code ?? 'SAR'})</th>
              <th className="text-left px-3 py-2">Billing basis</th>
              <th className="text-center px-3 py-2">Status</th>
              <th className="text-right px-3 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(workspace.consumables ?? []).length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-xs" style={{ color: '#64748b' }}>
                  No consumables configured yet. Click &ldquo;Load default consumables&rdquo; or add one above.
                </td>
              </tr>
            ) : (
              (workspace.consumables ?? []).map(item => {
                const draft = consumableDrafts[item.id] ?? { name: item.name, unitCost: String(item.unit_cost) };
                return (
                  <tr key={item.id} className="border-t" style={{ borderColor: '#1e3a5a' }}>
                    <td className="px-3 py-2">
                      <input
                        disabled={saving}
                        value={draft.name}
                        onChange={e => setConsumableDrafts(current => ({
                          ...current,
                          [item.id]: { ...draft, name: e.target.value },
                        }))}
                        onBlur={e => {
                          const trimmed = e.target.value.trim();
                          if (!trimmed || trimmed === item.name) {
                            setConsumableDrafts(current => ({ ...current, [item.id]: { ...draft, name: item.name } }));
                            return;
                          }
                          void runSetupChange(async () => {
                            await productivityService.updateMailroomConsumable(item.id, { name: trimmed });
                            await refresh();
                          }, `Unable to update ${item.name}.`);
                        }}
                        className="w-full min-w-52 px-2 py-1 rounded text-white"
                        style={fieldStyle}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        disabled={saving}
                        type="number"
                        min="0"
                        step="0.001"
                        value={draft.unitCost}
                        onChange={e => setConsumableDrafts(current => ({
                          ...current,
                          [item.id]: { ...draft, unitCost: e.target.value },
                        }))}
                        onBlur={e => {
                          const parsed = Math.max(0, Number(e.target.value) || 0);
                          if (parsed === Number(item.unit_cost)) return;
                          void runSetupChange(async () => {
                            await productivityService.updateMailroomConsumable(item.id, { unit_cost: parsed });
                            await refresh();
                          }, `Unable to update unit cost for ${item.name}.`);
                        }}
                        className="w-28 px-2 py-1 rounded text-right font-mono"
                        style={fieldStyle}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <select
                        disabled={saving}
                        value={item.billing_basis}
                        onChange={e => void runSetupChange(async () => {
                          await productivityService.updateMailroomConsumable(item.id, {
                            billing_basis: e.target.value as 'manual_qty' | 'per_shipment',
                          });
                          await refresh();
                        }, `Unable to update billing basis for ${item.name}.`)}
                        className="px-2 py-1 rounded"
                        style={fieldStyle}
                      >
                        <option value="manual_qty">Daily quantity</option>
                        <option value="per_shipment">Per shipment (auto)</option>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runSetupChange(async () => {
                          await productivityService.updateMailroomConsumable(item.id, {
                            status: item.status === 'active' ? 'inactive' : 'active',
                          });
                          await refresh();
                        }, `Unable to update ${item.name}.`)}
                        className="text-[10px] uppercase font-semibold px-2 py-1 rounded disabled:opacity-40"
                        style={{ color: item.status === 'active' ? '#10b981' : '#64748b', background: '#0d1b2e' }}
                      >
                        {item.status}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={saving}
                        title={`Delete ${item.name}`}
                        aria-label={`Delete ${item.name}`}
                        onClick={() => {
                          if (!window.confirm(`Delete consumable "${item.name}"?`)) return;
                          void runSetupChange(async () => {
                            await productivityService.deleteMailroomConsumable(item.id);
                            await refresh();
                          }, `Unable to delete ${item.name}.`, `Consumable "${item.name}" deleted.`);
                        }}
                        className="p-1.5 rounded text-slate-400 hover:text-red-400 disabled:opacity-40"
                        style={{ background: '#0d1b2e' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

function MailroomProductivity() {
  const { activeMembership, roles, assignedDepartmentIds } = useAuth();
  const organizationId = activeMembership?.organization_id ?? '';
  const isAdmin = activeMembership?.role_code === 'administrator' || roles.includes('administrator');
  const isManager = roles.includes('manager') && !isAdmin;
  const [hasMailroomScope, setHasMailroomScope] = useState<boolean | null>(isAdmin ? true : null);
  const today = riyadhToday();
  const [tab, setTab] = useState<ModuleTab>('dashboard');
  const [calculatorVolume, setCalculatorVolume] = useState<number | null>(null);
  const [period, setPeriod] = useState<DashboardPeriod>('week');
  const [dashboardDay, setDashboardDay] = useState(today);
  const [weekStart, setWeekStart] = useState(startOfSundayWeek(today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [entryDate, setEntryDate] = useState(today);
  const [workspace, setWorkspace] = useState<MailroomWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fromDate = period === 'day' ? dashboardDay : period === 'week' ? weekStart : `${month}-01`;
  const toDate = period === 'day' ? dashboardDay : period === 'week' ? addDays(weekStart, 6) : monthEnd(month);
  const loadFrom = fromDate < entryDate ? fromDate : entryDate;
  const loadTo = toDate > entryDate ? toDate : entryDate;

  useEffect(() => {
    if (isAdmin) {
      setHasMailroomScope(true);
      return;
    }
    if (!organizationId || !isManager) {
      setHasMailroomScope(false);
      return;
    }
    const checkMailroomScope = async () => {
      try {
        const { getSupabaseClient } = await import('../lib/supabase');
        const client = getSupabaseClient();
        const { data } = await client
          .from('departments')
          .select('id, name, code')
          .eq('organization_id', organizationId)
          .eq('status', 'active');
        const mailroomDeptIds = (data || [])
          .filter(d => d.name?.trim().toUpperCase() === 'MAILROOM' || d.code?.trim().toUpperCase() === 'MAILROOM')
          .map(d => d.id);
        const hasAccess = mailroomDeptIds.some(id => assignedDepartmentIds.includes(id));
        setHasMailroomScope(hasAccess);
      } catch {
        setHasMailroomScope(false);
      }
    };
    void checkMailroomScope();
  }, [isAdmin, isManager, organizationId, assignedDepartmentIds]);

  const load = async (): Promise<MailroomWorkspace | null | undefined> => {
    if (!organizationId || !isSupabaseConfigured() || hasMailroomScope === false) { setLoading(false); return undefined; }
    setLoading(true); setError(null);
    try {
      const nextWorkspace = await productivityService.loadMailroomWorkspace(organizationId, loadFrom, loadTo);
      setWorkspace(nextWorkspace);
      return nextWorkspace;
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load Mailroom productivity.'); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    if (hasMailroomScope) {
      void load();
    } else if (hasMailroomScope === false) {
      setLoading(false);
    }
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [organizationId, loadFrom, loadTo, hasMailroomScope]);

  useEffect(() => {
    const handleCompUpdate = () => {
      void load();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('geotrack:off_day_compensation_updated', handleCompUpdate);
      window.addEventListener('storage', handleCompUpdate);
      return () => {
        window.removeEventListener('geotrack:off_day_compensation_updated', handleCompUpdate);
        window.removeEventListener('storage', handleCompUpdate);
      };
    }
  }, [organizationId, loadFrom, loadTo]);
  const initialize = async () => { setSaving(true); setError(null); try { await productivityService.initializeMailroom(organizationId); setNotice('Mailroom clients, rates, workflows, and workforce defaults were initialized.'); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to initialize Mailroom productivity.'); } finally { setSaving(false); } };
  const saveDay = async (input: Parameters<typeof productivityService.saveMailroomDay>[1]) => {
    setSaving(true); setError(null); setNotice(null);
    try {
      await productivityService.saveMailroomDay(organizationId, input);
      setNotice(input.status === 'finalized' ? 'Mailroom day finalized. Weekly and monthly staffing dashboards are updated.' : 'Daily draft saved. It will remain outside official dashboard totals until finalized.');
      const refreshed = await load();
      const savedEntryIsVisible = refreshed?.dailyEntries.some(entry => entry.work_date === input.workDate && entry.status === input.status);
      if (!savedEntryIsVisible) {
        await new Promise(resolve => setTimeout(resolve, 250));
        await load();
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save the daily entry.'); }
    finally { setSaving(false); }
  };
  const saveMonths = async (batches: Array<Parameters<typeof productivityService.saveMailroomMonth>[1]>) => {
    setSaving(true); setError(null); setNotice(null);
    try {
      for (const batch of batches) await productivityService.saveMailroomMonth(organizationId, batch);
      await productivityService.saveMailroomTurnaroundMetrics(organizationId, batches.flat());
      const savedDates = batches.reduce((sum, batch) => sum + batch.length, 0);
      setNotice(`Imported Aymakan data saved and finalized for ${savedDates} dates across ${batches.length} monthly batches. Existing unrelated client, return, and DSP values were preserved.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save the validation-client monthly import.'); throw e; }
    finally { setSaving(false); }
  };

  if (hasMailroomScope === false) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-white">Mailroom Productivity</h1>
          <span className="px-2 py-0.5 rounded text-[10px] font-bold" style={{ background: 'rgba(37,99,235,.15)', color: '#93c5fd', border: '1px solid rgba(37,99,235,.25)' }}>MAILROOM DEPARTMENT</span>
        </div>
        <div className="rounded-xl p-8 text-center" style={panelStyle}>
          <ShieldAlert size={36} className="mx-auto mb-3" style={{ color: '#f59e0b' }} />
          <div className="text-white font-semibold text-base">Mailroom Department Access Restricted</div>
          <div className="text-sm mt-1.5 max-w-md mx-auto" style={{ color: '#94a3b8' }}>
            This module is restricted to administrators and managers assigned to the Mailroom department. Your manager account is scoped to other departments.
          </div>
        </div>
      </div>
    );
  }

  if (loading && !workspace) return <div className="py-24 flex justify-center"><Loader2 className="animate-spin" style={{ color: '#3b82f6' }} /></div>;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><h1 className="text-xl font-bold text-white">Mailroom Productivity</h1><span className="px-2 py-0.5 rounded text-[10px] font-bold" style={{ background: 'rgba(37,99,235,.15)', color: '#93c5fd', border: '1px solid rgba(37,99,235,.25)' }}>MAILROOM DEPARTMENT</span></div><p className="text-sm mt-0.5" style={{ color: '#4b6a8a' }}>Shipment flow, backlog, labor capacity and overtime planning</p></div>{workspace && (tab === 'dashboard' || tab === 'employee') && <div className="flex gap-2 items-center"><div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #1e3a5a' }}>{(['day', 'week', 'month'] as DashboardPeriod[]).map(value => <button key={value} onClick={() => setPeriod(value)} className="px-3 py-2 text-xs capitalize" style={{ background: period === value ? '#2563eb' : '#0d1b2e', color: period === value ? '#fff' : '#64748b' }}>{value}</button>)}</div>{period === 'day' ? <input type="date" value={dashboardDay} onChange={e => setDashboardDay(e.target.value)} className="px-3 py-2 rounded-lg text-xs" style={fieldStyle} /> : period === 'week' ? <input type="date" value={weekStart} onChange={e => setWeekStart(startOfSundayWeek(e.target.value))} className="px-3 py-2 rounded-lg text-xs" style={fieldStyle} /> : <input type="month" value={month} onChange={e => setMonth(e.target.value)} className="px-3 py-2 rounded-lg text-xs" style={fieldStyle} />}</div>}</div>
    {error && <div className="flex items-center gap-2 p-3 rounded-lg text-sm" style={{ background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.25)', color: '#fca5a5' }}><AlertCircle size={14} />{error}</div>}
    {notice && <div className="p-3 rounded-lg text-sm" style={{ background: 'rgba(16,185,129,.08)', border: '1px solid rgba(16,185,129,.2)', color: '#6ee7b7' }}>{notice}</div>}
    {!workspace ? <div className="rounded-xl p-8 text-center" style={panelStyle}><PackageCheck size={34} className="mx-auto mb-3" style={{ color: '#3b82f6' }} /><div className="text-white font-semibold">Mailroom productivity is not initialized</div><div className="text-sm mt-1" style={{ color: '#64748b' }}>{isAdmin ? 'Load the approved clients, hourly rates, workflows and Mailroom workforce defaults.' : 'An administrator must initialize the Mailroom productivity setup.'}</div>{isAdmin && <button onClick={() => void initialize()} disabled={saving} className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold" style={{ background: '#2563eb', color: '#fff' }}>{saving ? 'Initializing…' : 'Initialize Mailroom module'}</button>}</div> : <>
      <div className="flex gap-2 overflow-x-auto pb-1">{[
        ['dashboard', 'Operations Dashboard', <TrendingUp size={14} />],
        ['calculator', 'Productivity Calculator', <Calculator size={14} />],
        ['entry', 'Daily Entry', <ClipboardList size={14} />],
        ['employee', 'Employee Performance', <Users size={14} />],
        ...(isAdmin ? [['setup', 'Setup', <Settings size={14} />] as const] : []),
      ].map(([id, label, icon]) => <button key={String(id)} onClick={() => setTab(id as ModuleTab)} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap" style={{ background: tab === id ? '#2563eb' : '#0d1b2e', color: tab === id ? '#fff' : '#64748b', border: `1px solid ${tab === id ? '#2563eb' : '#1e3a5a'}` }}>{icon}{label}</button>)}</div>
      {tab === 'dashboard' && <OperationsDashboard workspace={workspace} fromDate={fromDate} toDate={toDate} today={today} onOpenCalculator={(vol) => { if (vol != null) setCalculatorVolume(vol); setTab('calculator'); }} />}
      {tab === 'calculator' && <ProductivityCalculator workspace={workspace} initialVolume={calculatorVolume} onOpenDashboard={() => setTab('dashboard')} />}
      {tab === 'entry' && <DailyEntry workspace={workspace} today={today} workDate={entryDate} setWorkDate={setEntryDate} saving={saving} onSave={saveDay} onSaveMonths={saveMonths} onLoadRange={(from, to) => productivityService.loadMailroomWorkspace(organizationId, from, to)} />}
      {tab === 'employee' && <ShiftEmployeePerformance workspace={workspace} fromDate={fromDate} toDate={toDate} />}
      {tab === 'setup' && isAdmin && <SetupPanel workspace={workspace} refresh={load} />}
    </>}
  </div>;
}

type ProductivityDepartment = 'mailroom' | 'fc';

export default function Productivity() {
  const { activeMembership, roles, assignedDepartmentIds } = useAuth();
  const organizationId = activeMembership?.organization_id ?? '';
  const isAdmin = activeMembership?.role_code === 'administrator' || roles.includes('administrator');
  const isManager = roles.includes('manager') && !isAdmin;
  const [access, setAccess] = useState<{ mailroom: boolean; fc: boolean } | null>(isAdmin ? { mailroom: true, fc: true } : null);
  const [department, setDepartment] = useState<ProductivityDepartment>('mailroom');

  useEffect(() => {
    if (isAdmin) {
      setAccess({ mailroom: true, fc: true });
      return;
    }
    if (!organizationId || !isManager) {
      setAccess({ mailroom: false, fc: false });
      return;
    }
    const loadAccess = async () => {
      try {
        const { getSupabaseClient } = await import('../lib/supabase');
        const { data, error } = await getSupabaseClient()
          .from('departments')
          .select('id, name, code')
          .eq('organization_id', organizationId)
          .eq('status', 'active');
        if (error) throw error;
        const assigned = new Set(assignedDepartmentIds);
        const normalized = (data ?? []).filter(row => assigned.has(row.id)).map(row => ({
          name: row.name?.trim().toUpperCase(),
          code: row.code?.trim().toUpperCase(),
        }));
        const next = {
          mailroom: normalized.some(row => row.name === 'MAILROOM' || row.code === 'MAILROOM'),
          fc: normalized.some(row => row.name === 'FC' || row.code === 'FC'),
        };
        setAccess(next);
        if (!next.mailroom && next.fc) setDepartment('fc');
      } catch {
        setAccess({ mailroom: false, fc: false });
      }
    };
    void loadAccess();
  }, [assignedDepartmentIds, isAdmin, isManager, organizationId]);

  if (!access) return <div className="py-24 flex justify-center"><Loader2 className="animate-spin" style={{ color: '#3b82f6' }} /></div>;

  const available = (['mailroom', 'fc'] as ProductivityDepartment[]).filter(value => access[value]);
  if (available.length === 0) {
    return <div className="rounded-xl p-8 text-center" style={panelStyle}>
      <ShieldAlert size={36} className="mx-auto mb-3" style={{ color: '#f59e0b' }} />
      <div className="text-white font-semibold">Productivity access restricted</div>
      <div className="text-sm mt-1.5" style={{ color: '#94a3b8' }}>Managers can open only their assigned Mailroom or FC department.</div>
    </div>;
  }

  const selected = access[department] ? department : available[0];
  return <div className="space-y-4">
    {available.length > 1 && <div className="inline-flex rounded-xl p-1" style={{ background: '#081424', border: '1px solid #1e3a5a' }}>
      {available.map(value => <button key={value} onClick={() => setDepartment(value)} className="px-5 py-2 rounded-lg text-sm font-semibold" style={{ background: selected === value ? '#2563eb' : 'transparent', color: selected === value ? '#fff' : '#64748b' }}>{value === 'fc' ? 'FC' : 'Mailroom'}</button>)}
    </div>}
    {selected === 'fc' ? <FcProductivity organizationId={organizationId} isAdmin={isAdmin} /> : <MailroomProductivity />}
  </div>;
}
