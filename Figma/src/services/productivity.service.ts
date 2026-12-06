import { getSupabaseClient } from '../lib/supabase';
import { executeQuery } from './database.service';
import { payrollService } from './payroll.service';
import { shiftService } from './shift.service';
import { transferService, calculateTransferDuration } from './transfer.service';
import { buildOperationalLaborAllocations } from '../lib/mailroom-operational-cycle';
import {
  buildClientCostBreakdown,
  computeDayCostBreakdown,
  getEmployeeDailySalary,
  type MailroomClientCostSummary,
  type MailroomConsumableCostItem,
} from '../lib/mailroom-cost-model';
export { getEmployeeDailySalary, type MailroomClientCostSummary, type MailroomConsumableCostItem };
import {
  isEmployeeActiveOnDate,
  getApprovedOvertimeMinutes,
  getEffectiveApprovedOvertimeMinutes,
  getOffDayOvertimeHours,
  splitTransferMinutes,
  type EmployeeApprovedOvertimeResult,
  type OffDayCompensationRecord,
  type OffDayCompensationType,
} from '../lib/employee-status';
export {
  isEmployeeActiveOnDate,
  getApprovedOvertimeMinutes,
  getEffectiveApprovedOvertimeMinutes,
  getOffDayOvertimeHours,
  type EmployeeApprovedOvertimeResult,
  type OffDayCompensationRecord,
  type OffDayCompensationType,
};
import type {
  AttendanceRecordRow,
  DepartmentRow,
  EmployeeCompensationRow,
  EmployeeProfileRow,
  EmployeeTransferItem,
  Json,
  MailroomActivityRow,
  MailroomClientActivityRow,
  MailroomClientRow,
  MailroomConsumableBillingBasis,
  MailroomConsumableRow,
  MailroomDailyConsumableRow,
  MailroomDailyDspAllocationRow,
  MailroomDailyEntryRow,
  MailroomDailyEntryStatus,
  MailroomDailyShipmentRow,
  MailroomDailyTurnaroundMetricRow,
  MailroomDspPartnerRow,
  MailroomEmployeeSettingsRow,
  MailroomProductivitySettingsRow,
  OvertimeRecordRow,
  PayrollSettingsRow,
  ProductivityRecordRow,
  ResolvedScheduleRow,
  ShiftRow,
  TablesInsert,
  TablesUpdate,
} from '../types/database';

export interface ProductivityQuery {
  organizationId: string;
  employeeId?: string;
  shiftAssignmentId?: string;
  fromDate?: string;
  toDate?: string;
}

export interface MailroomDailyClientInput {
  client_id: string;
  received_units: number;
  processed_units: number;
  backlog_released_units?: number;
  batch_closed_units?: number;
  return_units?: number;
}

export interface MailroomDailyDspInput {
  client_id: string;
  partner_id: string;
  allocated_units: number;
}

export interface MailroomDailyConsumableInput {
  consumable_id: string;
  quantity: number;
}

export interface MailroomDailyInput {
  workDate: string;
  status: MailroomDailyEntryStatus;
  clients: MailroomDailyClientInput[];
  returnsReceived: number;
  returnsProcessed: number;
  dspAllocations: MailroomDailyDspInput[];
  notes: string;
  turnaroundMetrics?: MailroomTurnaroundMetricInput[];
  consumables?: MailroomDailyConsumableInput[];
}

export interface MailroomTurnaroundMetricInput {
  client_id: string;
  warehouse_code: string;
  shift_type?: 'day' | 'night' | 'unassigned' | 'all';
  labor_date?: string;
  total_minutes: number;
  shipment_count: number;
  timed_shipment_count?: number;
  assumed_shift_count?: number;
  within_cutoff_minutes?: number;
  within_cutoff_count?: number;
  out_cutoff_minutes?: number;
  out_cutoff_count?: number;
}

export interface TransferredLaborItem {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  fromDepartmentName: string;
  toDepartmentName: string;
  date: string;
  creditedWorkDates: string[];
  startTime: string;
  endTime: string | null;
  regularHours: number;
  overtimeHours: number;
  totalHours: number;
  status: string;
  reason: string | null;
  transferRole: 'incoming' | 'outgoing' | 'other';
}

export interface MailroomWorkspace {
  department?: DepartmentRow;
  settings: MailroomProductivitySettingsRow;
  clients: MailroomClientRow[];
  activities: MailroomActivityRow[];
  mappings: MailroomClientActivityRow[];
  shipments: MailroomDailyShipmentRow[];
  employees: EmployeeProfileRow[];
  employeeSettings: MailroomEmployeeSettingsRow[];
  schedules: Record<string, ResolvedScheduleRow[]>;
  attendance: AttendanceRecordRow[];
  dailyEntries: MailroomDailyEntryRow[];
  dspPartners: MailroomDspPartnerRow[];
  dspAllocations: MailroomDailyDspAllocationRow[];
  turnaroundMetrics: MailroomDailyTurnaroundMetricRow[];
  overtimeRecords: OvertimeRecordRow[];
  offDayCompensations?: OffDayCompensationRecord[];
  transfers?: EmployeeTransferItem[];
  shifts?: ShiftRow[];
  consumables?: MailroomConsumableRow[];
  dailyConsumables?: MailroomDailyConsumableRow[];
  employeeCompensations?: EmployeeCompensationRow[];
  payrollSettings?: Pick<PayrollSettingsRow, 'currency_code' | 'month_basis_days' | 'daily_hours'>;
}

export interface MailroomActivityCapacity {
  id: string;
  name: string;
  volume: number;
  rate: number;
  laborHours: number;
  averageEmployees: number;
  peakEmployees: number;
}

export interface MailroomDayCapacity {
  date: string;
  received: number;
  processed: number;
  returnsReceived: number;
  returnsProcessed: number;
  dspAllocated: number;
  status: 'draft' | 'finalized' | 'missing';
  requiredHours: number;
  requiredFte: number;
  regularCapacityHours: number;
  regularUnitsCapacity: number;
  shortageUnits: number;
  gapHours: number;
  additional3pl: number;
  overtimeCapacityHours: number;
  overtimeRecommendedHours: number;
  overtimeRecommendedCost: number;
  actualOvertimeHours: number;
  actualOvertimeCost: number;
  salaryCost: number;
  consumablesCost: number;
  totalOperatingCost: number;
  costPerShipment: number;
  actualOtEmployeesCount: number;
  activeDlpCount: number;
  activeOwnCount: number;
  activeThreePlCount: number;
  scheduledOwnCount: number;
  scheduledThreePlCount: number;
  overtimeCostSaved: number;
  uncoveredHours: number;
  scheduledDlp: number;
  eligibleDlpCount: number;
  otRequiredPerPerson: number;
  transferredInRegHours: number;
  transferredInOtHours: number;
  transferredInCount: number;
  transferredOutRegHours: number;
  laborDates: { date: string; allocationPercent: number; outputUnits: number }[];
  transferredWorkers: {
    employeeName: string;
    employeeCode: string;
    fromDepartmentName: string;
    regularHours: number;
    overtimeHours: number;
  }[];
}

export interface MailroomClientSummary {
  id: string;
  name: string;
  received: number;
  validated: number;
  processed: number;
  returns: number;
  unprocessedBacklog: number;
}

export interface MailroomOvertimeAllocation {
  employeeId: string;
  employeeName: string;
  employeeCode?: string;
  laborClass?: string;
  employmentSource?: string;
  regularHours?: number;
  regularUnitsCapacity?: number;
  hours: number;
  maxOtHours?: number;
  totalShiftHours?: number;
  hourlyCost?: number;
  totalCost?: number;
  status?: 'active' | 'capped' | 'regular_only' | 'ineligible';
}

export interface MailroomEmployeeOvertimeSummary {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  laborClass: string;
  employmentSource: string;
  approvedHours: number;
  hourlyCost: number;
  totalCost: number;
  daysCount: number;
}

export interface MailroomOperationalModel {
  fromDate: string;
  toDate: string;
  totalReceived: number;
  totalValidated: number;
  totalProcessed: number;
  totalReturnsReceived: number;
  totalReturnsProcessed: number;
  totalDspAllocated: number;
  totalRequiredHours: number;
  totalRegularCapacityHours: number;
  totalRegularUnitsCapacity: number;
  totalShortageUnits: number;
  averageRequiredFte: number;
  absenceReserveFte: number;
  totalPlannedFte: number;
  peakRequiredFte: number;
  peakAdditional3pl: number;
  overtimeRecommendedHours: number;
  overtimeRecommendedCost: number;
  actualOvertimeHours: number;
  actualOvertimeCost: number;
  actualOtEmployeesCount: number;
  totalApprovedOtEmployees: number;
  totalActivePeriodDlpEmployees: number;
  overtimeCostSaved: number;
  uncoveredHours: number;
  shortageHours: number;
  surplusHours: number;
  peakSurplusFte: number;
  ownDlp: number;
  threePlDlp: number;
  nonDlp: number;
  scheduledDlpCount: number;
  eligibleDlpCount: number;
  averageOtRequiredPerPerson: number;
  days: MailroomDayCapacity[];
  clients: MailroomClientSummary[];
  activities: MailroomActivityCapacity[];
  overtimeAllocations: MailroomOvertimeAllocation[];
  approvedOvertimeByEmployee: MailroomEmployeeOvertimeSummary[];
  draftDates: string[];
  totalTransferredInHours: number;
  totalTransferredInCount: number;
  totalTransferredOtHours: number;
  totalTransferredOutHours: number;
  totalTransferredOutCount: number;
  transferredLabor: TransferredLaborItem[];
  currencyCode: string;
  totalSalaryCost: number;
  totalConsumablesCost: number;
  totalOperatingCost: number;
  costPerShipment: number;
  salaryPerShipment: number;
  otPerShipment: number;
  consumablesPerShipment: number;
  consumablesBreakdown: MailroomConsumableCostItem[];
  clientCosts: MailroomClientCostSummary[];
}

export interface MailroomDayPreview {
  totalReceived: number;
  regularUnitsCapacity: number;
  shortageUnits: number;
  scheduledDlp: number;
  eligibleDlp: number;
  otRequiredPerPerson: number;
  requiredHours: number;
  requiredEmployees: number;
  regularCapacityHours: number;
  shortageHours: number;
  overtimeHours: number;
  overtimeCost: number;
  uncoveredHours: number;
  additionalEmployees: number;
  dspAllocated: number;
  activities: MailroomActivityCapacity[];
  approvedOvertimeHours: number;
  approvedOvertimeCost: number;
}

export interface ProductivityCalculatorInput {
  targetVolume: number;
  unitsPerLaborHour: number;
  currentEmployees: number;
  standardHoursPerDay?: number;
  maxOvertimeHoursPerDay?: number;
  plannedAbsencePercent?: number;
  overtimeHourlyCost?: number;
  employeeNamePrefix?: string;
}

export interface EmployeeSimulationDetail {
  workerIndex: number;
  workerName: string;
  regularHours: number;
  regularCapacityUnits: number;
  otHoursRequired: number;
  totalShiftHours: number;
  otCost: number;
  isCapped: boolean;
}

export interface ProductivityCalculatorResult {
  targetVolume: number;
  unitsPerLaborHour: number;
  currentEmployees: number;
  standardHoursPerDay: number;
  maxOvertimeHoursPerDay: number;
  plannedAbsencePercent: number;
  overtimeHourlyCost: number;

  totalRequiredLaborHours: number;
  requiredFte: number;

  effectiveEmployees: number;
  regularCapacityHours: number;
  regularCapacityUnits: number;
  regularCoveragePercent: number;

  volumeShortage: number;
  hoursShortage: number;
  isSufficientRegular: boolean;

  totalOvertimeHoursNeeded: number;
  otHoursPerPerson: number;
  shiftHoursPerPerson: number;
  maxPossibleOvertimeHours: number;
  isOvertimeFeasible: boolean;
  effectiveOvertimeHours: number;
  uncoveredHours: number;
  uncoveredUnits: number;

  additionalHeadcountNeededWithMaxOt: number;
  additionalHeadcountNeededWithoutOt: number;

  totalOvertimeCost: number;
  otCostPerPerson: number;

  employeeSimulations: EmployeeSimulationDetail[];
}

export interface ClientActivityRate {
  activityId: string;
  activityName: string;
  activityCode: string;
  unitsPerHour: number;
  volumeDriver: string;
  workloadMultiplier: number;
}

export interface ClientProductivityProfile {
  clientId: string;
  clientCode: string;
  clientName: string;
  processingMode: string;
  effectiveUnitsPerHour: number;
  activities: ClientActivityRate[];
  recentShipmentVolume: number;
}

export function getClientProductivityProfiles(workspace: MailroomWorkspace): ClientProductivityProfile[] {
  const activityById = new Map(workspace.activities.map(a => [a.id, a]));
  const activeClients = workspace.clients.filter(c => c.status === 'active');

  return activeClients.map(client => {
    const mappings = workspace.mappings.filter(m => m.client_id === client.id);
    const mappedActivities: ClientActivityRate[] = mappings.map(m => {
      const act = activityById.get(m.activity_id);
      return {
        activityId: m.activity_id,
        activityName: act?.name || 'Workflow Activity',
        activityCode: act?.code || '',
        unitsPerHour: act?.units_per_labor_hour && act.units_per_labor_hour > 0 ? act.units_per_labor_hour : 150,
        volumeDriver: m.volume_driver,
        workloadMultiplier: m.workload_multiplier || 1,
      };
    }).filter(a => a.unitsPerHour > 0);

    const hoursPerUnit = mappedActivities.reduce(
      (sum, a) => sum + (a.workloadMultiplier / a.unitsPerHour),
      0
    );
    const effectiveUnitsPerHour = hoursPerUnit > 0 ? Math.round(1 / hoursPerUnit) : 150;

    const clientShipments = workspace.shipments.filter(s => s.client_id === client.id && (s.received_units || 0) > 0);
    const dates = [...new Set(clientShipments.map(s => s.work_date))].sort();
    const lastDate = dates[dates.length - 1];
    const recentVolume = lastDate
      ? clientShipments.filter(s => s.work_date === lastDate).reduce((acc, row) => acc + (row.received_units || 0), 0)
      : 0;

    return {
      clientId: client.id,
      clientCode: client.code,
      clientName: client.name,
      processingMode: client.processing_mode,
      effectiveUnitsPerHour,
      activities: mappedActivities,
      recentShipmentVolume: recentVolume,
    };
  });
}

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeMailroomCode(value: string): string {
  const code = value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!code) throw new Error('Enter a code containing at least one letter or number.');
  return code;
}

export function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function startOfSundayWeek(value: string): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() - date.getDay());
  return isoDate(date);
}

export function addDays(value: string, days: number): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

export function dateRange(fromDate: string, toDate: string): string[] {
  const dates: string[] = [];
  for (let cursor = fromDate; cursor <= toDate; cursor = addDays(cursor, 1)) dates.push(cursor);
  return dates;
}

function shiftHours(schedule: ResolvedScheduleRow): number {
  if (schedule.state !== 'working' || !schedule.start_time || !schedule.end_time) return 0;
  const minutes = (value: string) => {
    const [hours, mins] = value.split(':').map(Number);
    return hours * 60 + mins;
  };
  let duration = minutes(schedule.end_time) - minutes(schedule.start_time);
  if (schedule.crosses_midnight || duration <= 0) duration += 24 * 60;
  return Math.max(0, duration - (schedule.break_minutes ?? 0)) / 60;
}



export function getDepartmentBaseOtRate(settings: {
  overtime_hourly_cost: number;
  overtime_hourly_cost_own?: number;
  overtime_hourly_cost_3pl?: number;
}): number {
  return settings.overtime_hourly_cost_own || settings.overtime_hourly_cost || settings.overtime_hourly_cost_3pl || 0;
}

export function getEmployeeOtRate(
  setting: { labor_class?: string; employment_source?: 'own' | '3pl' | string; overtime_hourly_cost?: number | null } | null | undefined,
  settings: { overtime_hourly_cost: number; overtime_hourly_cost_own?: number; overtime_hourly_cost_3pl?: number },
): number {
  if (setting?.overtime_hourly_cost !== null && setting?.overtime_hourly_cost !== undefined && Number(setting.overtime_hourly_cost) > 0) {
    return Number(setting.overtime_hourly_cost);
  }
  const is3pl = setting?.employment_source === '3pl';
  const specificRate = is3pl ? settings.overtime_hourly_cost_3pl : settings.overtime_hourly_cost_own;
  if (specificRate !== undefined && specificRate !== null && Number(specificRate) > 0) {
    return Number(specificRate);
  }
  return settings.overtime_hourly_cost ?? 0;
}

export function buildMailroomOperationalModel(
  workspace: MailroomWorkspace,
  fromDate: string,
  toDate: string,
  today: string,
): MailroomOperationalModel {
  const dates = dateRange(fromDate, toDate);
  const entryByDate = new Map(workspace.dailyEntries.map(entry => [entry.work_date, entry]));
  const finalizedEntries = workspace.dailyEntries.filter(entry => entry.status === 'finalized');
  const finalizedEntryIds = new Set(finalizedEntries.map(entry => entry.id));
  const finalizedDates = new Set(finalizedEntries.map(entry => entry.work_date));
  const selected = workspace.shipments.filter(row => row.work_date >= fromDate && row.work_date <= toDate && finalizedDates.has(row.work_date));
  const shipmentByClientDate = new Map(workspace.shipments.map(row => [`${row.client_id}:${row.work_date}`, row]));
  const activityById = new Map(workspace.activities.map(activity => [activity.id, activity]));
  const employeeSettingById = new Map(workspace.employeeSettings.map(setting => [setting.employee_id, setting]));
  const employeeById = new Map(workspace.employees.map(employee => [employee.id, employee]));
  const dspByEntry = new Map<string, number>();
  workspace.dspAllocations.forEach(allocation => {
    if (!finalizedEntryIds.has(allocation.daily_entry_id)) return;
    dspByEntry.set(allocation.daily_entry_id, (dspByEntry.get(allocation.daily_entry_id) ?? 0) + allocation.allocated_units);
  });
  const attendanceByEmployeeDate = new Map<string, AttendanceRecordRow[]>();
  workspace.attendance.forEach(row => {
    const key = `${row.employee_id}:${row.attendance_date}`;
    attendanceByEmployeeDate.set(key, [...(attendanceByEmployeeDate.get(key) ?? []), row]);
  });

  // Output remains on the operational shipment date, while labor capacity is
  // credited from the date/shift that actually completed that output. If one
  // labor date serves multiple operational dates, allocate its hours by output
  // share so attendance, OT, and transfers are never double-counted.
  const operationalLaborAllocations = buildOperationalLaborAllocations(workspace.turnaroundMetrics, dates);
  const laborAllocationsFor = (workDate: string) => operationalLaborAllocations[workDate]
    ?? [{ laborDate: workDate, share: 1, outputUnits: 0 }];

  const defaultEmployeeSetting = (employee: EmployeeProfileRow) => {
    const direct = /labou?r|worker|operation assistant/i.test(employee.job_title ?? '');
    return {
      labor_class: direct ? 'dlp' : 'non_dlp',
      employment_source: /^3PL/i.test(employee.employee_code) ? '3pl' : 'own',
      overtime_eligible: direct,
      max_overtime_hours_override: null,
      overtime_hourly_cost: null,
    } as const;
  };
  const settingFor = (employee: EmployeeProfileRow) => employeeSettingById.get(employee.id) ?? defaultEmployeeSetting(employee);

  const activityTotals = new Map<string, { volume: number; hours: number; peakHours: number }>();
  const requiredByDate = new Map<string, number>();

  const currencyCode = workspace.payrollSettings?.currency_code ?? 'SAR';
  const monthBasisDays = Math.max(1, workspace.payrollSettings?.month_basis_days ?? 30);
  const employeeCompensations = workspace.employeeCompensations ?? [];
  const activeConsumables = (workspace.consumables ?? []).filter(item => item.status === 'active');
  const dailyConsumableByEntryItem = new Map<string, number>();
  const dailyConsumableByDateItem = new Map<string, number>();
  (workspace.dailyConsumables ?? []).forEach(row => {
    const qty = Number(row.quantity) || 0;
    dailyConsumableByEntryItem.set(`${row.daily_entry_id}:${row.consumable_id}`, qty);
    dailyConsumableByDateItem.set(`${row.work_date}:${row.consumable_id}`, qty);
  });
  const periodConsumableTotals = new Map<string, number>();
  dates.forEach(date => {
    const entry = entryByDate.get(date);
    if (!entry) return;
    const dailyActivity = new Map<string, { volume: number; hours: number }>();
    workspace.mappings.forEach(mapping => {
      const activity = activityById.get(mapping.activity_id);
      if (!activity || activity.status !== 'active' || activity.volume_source !== 'client_mapping') return;
      const row = shipmentByClientDate.get(`${mapping.client_id}:${date}`);
      if (!row) return;
      const units = mapping.volume_driver === 'received'
        ? row.received_units
        : row.processed_units;
      const drivenVolume = units * mapping.workload_multiplier;
      const hours = drivenVolume / activity.units_per_labor_hour;
      const current = dailyActivity.get(activity.id) ?? { volume: 0, hours: 0 };
      current.volume += drivenVolume;
      current.hours += hours;
      dailyActivity.set(activity.id, current);
    });
    workspace.activities.forEach(activity => {
      if (activity.status !== 'active' || activity.volume_source === 'client_mapping') return;
      const volume = activity.volume_source === 'dsp_allocated'
        ? (dspByEntry.get(entry.id) ?? 0)
        : entry.returns_received;
      dailyActivity.set(activity.id, { volume, hours: volume / activity.units_per_labor_hour });
    });
    dailyActivity.forEach((daily, activityId) => {
      if (entry.status === 'finalized') {
        const aggregate = activityTotals.get(activityId) ?? { volume: 0, hours: 0, peakHours: 0 };
        aggregate.volume += daily.volume;
        aggregate.hours += daily.hours;
        aggregate.peakHours = Math.max(aggregate.peakHours, daily.hours);
        activityTotals.set(activityId, aggregate);
      }
      requiredByDate.set(date, (requiredByDate.get(date) ?? 0) + daily.hours);
    });
  });

  const allocationTotals = new Map<string, number>();
  const employeeRegularHoursMap = new Map<string, number>();
  const employeeRegularUnitsMap = new Map<string, number>();
  const employeeScheduledDaysMap = new Map<string, number>();
  const employeeMaxOtCapMap = new Map<string, number>();

  let offDayCompensations = workspace.offDayCompensations ?? [];
  if (typeof window !== 'undefined' && workspace.settings?.organization_id) {
    try {
      const raw = localStorage.getItem(`off_day_compensations_${workspace.settings.organization_id}`);
      if (raw) {
        const localList: OffDayCompensationRecord[] = JSON.parse(raw);
        const map = new Map<string, OffDayCompensationRecord>();
        offDayCompensations.forEach(item => map.set(item.id, item));
        localList.forEach(item => map.set(item.id, item));
        offDayCompensations = Array.from(map.values());
      }
    } catch {}
  }
  const offDayCompMap = new Map<string, OffDayCompensationRecord>();
  offDayCompensations.forEach(comp => {
    offDayCompMap.set(`${comp.employee_id}:${comp.work_date}`, comp);
    offDayCompMap.set(`${comp.employee_id}_${comp.work_date}`, comp);
    offDayCompMap.set(comp.id, comp);
  });

  const getOffDayOtHours = (employeeId: string, date: string): number => {
    const comp = offDayCompMap.get(`${employeeId}:${date}`) ?? offDayCompMap.get(`${employeeId}_${date}`);
    if (!comp || comp.compensation_type !== 'overtime') return 0;

    const schedule = workspace.schedules[employeeId]?.find(row => row.work_date === date);
    const shiftBase = schedule ? shiftHours(schedule) : 0;
    const scheduledHours = shiftBase > 0 ? shiftBase : workspace.settings.standard_hours_per_day;

    const records = attendanceByEmployeeDate.get(`${employeeId}:${date}`) ?? [];
    const workedMinutes = records.reduce((sum, row) => sum + row.worked_minutes, 0);
    return workedMinutes > 0 ? workedMinutes / 60 : scheduledHours;
  };

  const getAttributedOvertimeHours = (employeeId: string, workDate: string): number =>
    laborAllocationsFor(workDate).reduce((total, { laborDate, share }) => {
      // Only approved OT counts; "Keep for OT" on an off-day is not an approval.
      const { effectiveMinutes } = getEffectiveApprovedOvertimeMinutes(
        employeeId,
        laborDate,
        workspace.attendance,
        workspace.overtimeRecords ?? [],
      );
      return total + (effectiveMinutes / 60) * share;
    }, 0);

  const getTransferSplit = (transfer: EmployeeTransferItem, rawNetMin: number) => {
    const { effectiveMinutes } = getEffectiveApprovedOvertimeMinutes(
      transfer.employee_id,
      transfer.transfer_date,
      workspace.attendance,
      workspace.overtimeRecords ?? [],
    );
    return splitTransferMinutes(rawNetMin, transfer.overtime_minutes || 0, effectiveMinutes);
  };

  const days = dates.map(date => {
    const dayRows = workspace.shipments.filter(row => row.work_date === date);
    let regularCapacityHours = 0;
    let overtimeCapacityHours = 0;
    let scheduledDlp = 0;
    let activeDlpCount = 0;
    let activeOwnCount = 0;
    let activeThreePlCount = 0;
    const eligible: Array<{ id: string; cap: number; regularHours: number }> = [];
    const scheduledEmployees: Array<{ id: string; regularHours: number; cap: number; eligible: boolean }> = [];
    const laborAllocations = laborAllocationsFor(date);

    workspace.employees.forEach(employee => {
      const setting = settingFor(employee);
      if (setting.labor_class !== 'dlp') return;
      let activeForWorkload = false;
      let scheduledForWorkload = false;
      let employeeRegularHours = 0;
      let employeeOtCap = 0;
      laborAllocations.forEach(({ laborDate, share }) => {
        if (!isEmployeeActiveOnDate(employee, laborDate)) return;
        activeForWorkload = true;
        const schedule = workspace.schedules[employee.id]?.find(row => row.work_date === laborDate);
        if (!schedule || schedule.state !== 'working') return;
        scheduledForWorkload = true;
        if (getOffDayOtHours(employee.id, laborDate) > 0) return;
        const scheduledHours = shiftHours(schedule) * (1 - workspace.settings.planned_absence_percent / 100);
        const records = attendanceByEmployeeDate.get(`${employee.id}:${laborDate}`) ?? [];
        const workedHours = records.reduce((sum, row) => sum + Math.max(0, row.worked_minutes - row.overtime_minutes) / 60, 0);
        const actualRegularHours = laborDate < today && workedHours > 0 ? workedHours : scheduledHours;
        employeeRegularHours += actualRegularHours * share;
        employeeOtCap += (setting.max_overtime_hours_override ?? workspace.settings.max_overtime_hours_per_day) * share;
      });
      if (activeForWorkload) {
        activeDlpCount += 1;
        if (setting.employment_source === '3pl') activeThreePlCount += 1;
        else activeOwnCount += 1;
      }
      if (!scheduledForWorkload) return;
      scheduledDlp += 1;
      regularCapacityHours += employeeRegularHours;
      scheduledEmployees.push({ id: employee.id, regularHours: employeeRegularHours, cap: employeeOtCap, eligible: setting.overtime_eligible });
      if (setting.overtime_eligible) {
        overtimeCapacityHours += employeeOtCap;
        eligible.push({ id: employee.id, cap: employeeOtCap, regularHours: employeeRegularHours });
      }
    });

    let scheduledOwnCount = 0;
    let scheduledThreePlCount = 0;
    scheduledEmployees.forEach(emp => {
      const empObj = workspace.employees.find(e => e.id === emp.id);
      if (empObj && settingFor(empObj).employment_source === '3pl') {
        scheduledThreePlCount += 1;
      } else {
        scheduledOwnCount += 1;
      }
    });

    // Cross-department transfers on this date (e.g. FC employee transferred to Mailroom)
    const mailroomDeptId = workspace.department?.id;
    const isMailroomTarget = (t: EmployeeTransferItem) =>
      (mailroomDeptId && t.to_department_id === mailroomDeptId) ||
      t.to_department?.name?.toLowerCase().includes('mailroom') || false;
    const isMailroomSource = (t: EmployeeTransferItem) =>
      (mailroomDeptId && t.from_department_id === mailroomDeptId) ||
      t.from_department?.name?.toLowerCase().includes('mailroom') || false;

    const laborShareByDate = new Map(laborAllocations.map(item => [item.laborDate, item.share]));
    const dayTransfers = (workspace.transfers ?? [])
      .filter(t => t.status !== 'cancelled' && (laborShareByDate.get(t.transfer_date) ?? 0) > 0)
      .map(t => ({ transfer: t, share: laborShareByDate.get(t.transfer_date) ?? 0 }));
    let dayTransferredInRegHours = 0;
    let dayTransferredInOtHours = 0;
    let dayTransferredOutRegHours = 0;
    const dayTransferredInIds = new Set<string>();
    const dayTransferredOtEmpIds = new Set<string>();
    const dayTransferredWorkers: {
      employeeName: string;
      employeeCode: string;
      fromDepartmentName: string;
      regularHours: number;
      overtimeHours: number;
    }[] = [];

    dayTransfers.forEach(({ transfer: t, share }) => {
      // Never let an unfinished historical transfer grow against Date.now().
      // Only today's active transfer receives a live duration.
      const duration = t.status === 'completed'
        ? t.transferred_minutes
        : (t.transfer_date === today ? calculateTransferDuration(t.start_time, null, t.break_minutes).netMinutes : 0);
      const split = getTransferSplit(t, duration);
      const otM = split.otMinutes * share;
      const regM = split.regularMinutes * share;
      const regH = Math.round((regM / 60) * 10) / 10;
      const otH = Math.round((otM / 60) * 10) / 10;

      if (isMailroomTarget(t)) {
        dayTransferredInRegHours += regH;
        dayTransferredInOtHours += otH;
        if (otH > 0) dayTransferredOtEmpIds.add(t.employee_id);
        dayTransferredInIds.add(t.employee_id);
        dayTransferredWorkers.push({
          employeeName: t.employee?.full_name || 'Transferred Employee',
          employeeCode: t.employee?.employee_code || '',
          fromDepartmentName: t.from_department?.name || 'Other Department',
          regularHours: regH,
          overtimeHours: otH,
        });
      } else if (isMailroomSource(t)) {
        dayTransferredOutRegHours += regH;
      }
    });

    activeDlpCount += dayTransferredInIds.size;
    scheduledDlp += dayTransferredInIds.size;

    regularCapacityHours = Math.max(0, regularCapacityHours + dayTransferredInRegHours - dayTransferredOutRegHours);

    const entry = entryByDate.get(date);
    const isFinalized = entry?.status === 'finalized';
    const status: MailroomDayCapacity['status'] = entry?.status ?? 'missing';
    const requiredHours = requiredByDate.get(date) ?? 0;
    const dayReceived = dayRows.reduce((sum, row) => sum + row.received_units, 0);
    const dayProcessed = dayRows.reduce((sum, row) => sum + row.processed_units, 0);

    // Calculate how much volume can be processed in regular hours
    let regularUnitsCapacity = dayReceived;
    if (requiredHours > 0) {
      if (regularCapacityHours >= requiredHours) {
        regularUnitsCapacity = dayReceived;
      } else {
        regularUnitsCapacity = Math.min(dayReceived, Math.round(dayReceived * (regularCapacityHours / requiredHours)));
      }
    } else if (dayReceived === 0 && dayProcessed > 0 && requiredHours > 0) {
      if (regularCapacityHours >= requiredHours) {
        regularUnitsCapacity = dayProcessed;
      } else {
        regularUnitsCapacity = Math.min(dayProcessed, Math.round(dayProcessed * (regularCapacityHours / requiredHours)));
      }
    }
    const shortageUnits = Math.max(0, dayReceived - regularUnitsCapacity);

    const gapHours = Math.max(0, requiredHours - regularCapacityHours);
    const overtimeRecommendedHours = Math.min(gapHours, overtimeCapacityHours);
    const baseOtRate = getDepartmentBaseOtRate(workspace.settings);
    const overtimeRecommendedCost = overtimeRecommendedHours * baseOtRate;

    // Overtime required per person
    const eligibleDlpCount = eligible.length;
    const otRequiredPerPerson = eligibleDlpCount > 0
      ? overtimeRecommendedHours / eligibleDlpCount
      : (scheduledDlp > 0 ? overtimeRecommendedHours / scheduledDlp : 0);

    // Fair overtime allocation among eligible employees
    let remainingOt = overtimeRecommendedHours;
    let activeEligible = [...eligible];
    const dayAssigned = new Map<string, number>();
    eligible.forEach(item => dayAssigned.set(item.id, 0));

    while (remainingOt > 0.001 && activeEligible.length > 0) {
      const share = remainingOt / activeEligible.length;
      let assignedAny = false;
      const nextActive: typeof activeEligible = [];
      for (const item of activeEligible) {
        const current = dayAssigned.get(item.id) ?? 0;
        const remainingCap = item.cap - current;
        if (remainingCap <= 0.001) continue;
        const assign = Math.min(remainingCap, share);
        dayAssigned.set(item.id, current + assign);
        remainingOt -= assign;
        assignedAny = true;
        if (item.cap - (current + assign) > 0.001) {
          nextActive.push(item);
        }
      }
      activeEligible = nextActive;
      if (!assignedAny) break;
    }

    dayAssigned.forEach((assigned, empId) => {
      if (assigned > 0) {
        allocationTotals.set(empId, (allocationTotals.get(empId) ?? 0) + assigned);
      }
    });

    const empRegularUnitsShare = scheduledEmployees.length > 0 ? Math.round(regularUnitsCapacity / scheduledEmployees.length) : 0;
    scheduledEmployees.forEach(emp => {
      employeeScheduledDaysMap.set(emp.id, (employeeScheduledDaysMap.get(emp.id) ?? 0) + 1);
      employeeRegularHoursMap.set(emp.id, (employeeRegularHoursMap.get(emp.id) ?? 0) + emp.regularHours);
      employeeRegularUnitsMap.set(emp.id, (employeeRegularUnitsMap.get(emp.id) ?? 0) + empRegularUnitsShare);
      employeeMaxOtCapMap.set(emp.id, emp.cap);
    });

    let dayApprovedOtHours = 0;
    let dayApprovedOtCost = 0;
    const dayOtEmployeeIds = new Set<string>();
    workspace.employees.forEach(employee => {
      const setting = settingFor(employee);
      if (setting.labor_class !== 'dlp') return;
      if (!laborAllocations.some(item => isEmployeeActiveOnDate(employee, item.laborDate))) return;
      const hours = getAttributedOvertimeHours(employee.id, date);

      if (hours > 0) {
        const rate = getEmployeeOtRate(setting, workspace.settings);
        dayApprovedOtHours += hours;
        dayApprovedOtCost += hours * rate;
        dayOtEmployeeIds.add(employee.id);
      }
    });
    const actualOvertimeHours = dayApprovedOtHours + dayTransferredInOtHours;
    const actualOvertimeCost = dayApprovedOtCost + (dayTransferredInOtHours * baseOtRate);
    const uniqueDayOtIds = new Set([...dayOtEmployeeIds, ...dayTransferredOtEmpIds]);
    const actualOtEmployeesCount = uniqueDayOtIds.size;

    const {
      salaryCost,
      consumablesCost,
      totalOperatingCost,
      costPerShipment,
      consumableQuantities,
    } = computeDayCostBreakdown({
      workDate: date,
      isFinalized,
      dayProcessed,
      actualOvertimeCost,
      employees: workspace.employees,
      compensations: employeeCompensations,
      monthBasisDays,
      activeConsumables,
      clientProcessed: workspace.clients
        .filter(client => client.status === 'active')
        .map(client => ({
          clientId: client.id,
          processed: isFinalized ? (shipmentByClientDate.get(`${client.id}:${date}`)?.processed_units ?? 0) : 0,
          defaultConsumableId: client.default_consumable_id ?? null,
        })),
      getExplicitQuantity: itemId => (
        entry
          ? dailyConsumableByEntryItem.get(`${entry.id}:${itemId}`) ?? dailyConsumableByDateItem.get(`${date}:${itemId}`)
          : dailyConsumableByDateItem.get(`${date}:${itemId}`)
      ),
    });
    consumableQuantities.forEach((qty, itemId) => {
      periodConsumableTotals.set(itemId, (periodConsumableTotals.get(itemId) ?? 0) + qty);
    });

    return {
      date,
      received: dayReceived,
      processed: dayProcessed,
      returnsReceived: isFinalized ? (entry?.returns_received ?? 0) : 0,
      returnsProcessed: isFinalized ? (entry?.returns_processed ?? 0) : 0,
      dspAllocated: isFinalized && entry ? (dspByEntry.get(entry.id) ?? 0) : 0,
      status,
      requiredHours,
      requiredFte: requiredHours / workspace.settings.standard_hours_per_day,
      regularCapacityHours,
      regularUnitsCapacity,
      shortageUnits,
      gapHours,
      additional3pl: Math.ceil(Math.max(0, gapHours - overtimeCapacityHours) / workspace.settings.standard_hours_per_day),
      overtimeCapacityHours,
      overtimeRecommendedHours,
      overtimeRecommendedCost,
      actualOvertimeHours,
      actualOvertimeCost,
      salaryCost,
      consumablesCost,
      totalOperatingCost,
      costPerShipment,
      actualOtEmployeesCount,
      activeDlpCount,
      activeOwnCount,
      activeThreePlCount,
      scheduledOwnCount,
      scheduledThreePlCount,
      overtimeCostSaved: Math.max(0, overtimeRecommendedHours - actualOvertimeHours) * baseOtRate,
      uncoveredHours: Math.max(0, gapHours - overtimeCapacityHours),
      scheduledDlp,
      eligibleDlpCount,
      otRequiredPerPerson,
      transferredInRegHours: Math.round(dayTransferredInRegHours * 10) / 10,
      transferredInOtHours: Math.round(dayTransferredInOtHours * 10) / 10,
      transferredInCount: dayTransferredInIds.size,
      transferredOutRegHours: Math.round(dayTransferredOutRegHours * 10) / 10,
      laborDates: laborAllocations.map(item => ({
        date: item.laborDate,
        allocationPercent: Math.round(item.share * 1000) / 10,
        outputUnits: item.outputUnits,
      })),
      transferredWorkers: dayTransferredWorkers,
    };
  });

  const clients = workspace.clients.filter(client => client.status === 'active').map(client => {
    const rowsThroughEnd = workspace.shipments.filter(row => row.client_id === client.id && row.work_date <= toDate && finalizedDates.has(row.work_date));
    const periodRows = rowsThroughEnd.filter(row => row.work_date >= fromDate);
    return {
      id: client.id,
      name: client.name,
      received: periodRows.reduce((sum, row) => sum + row.received_units, 0),
      validated: periodRows.reduce((sum, row) => sum + row.processed_units, 0),
      processed: periodRows.reduce((sum, row) => sum + row.processed_units, 0),
      returns: periodRows.reduce((sum, row) => sum + (row.returns_received ?? 0), 0),
      unprocessedBacklog: client.opening_unprocessed_units + rowsThroughEnd.reduce(
        (sum, row) => sum + row.received_units - row.backlog_released_units - row.batch_closed_units,
        0,
      ),
    };
  });

  const finalizedDayCount = Math.max(1, dates.filter(date => entryByDate.get(date)?.status === 'finalized').length);
  const activities = workspace.activities.filter(activity => activity.status === 'active').map(activity => {
    const totals = activityTotals.get(activity.id) ?? { volume: 0, hours: 0, peakHours: 0 };
    return {
      id: activity.id,
      name: activity.name,
      volume: totals.volume,
      rate: activity.units_per_labor_hour,
      laborHours: totals.hours,
      averageEmployees: totals.hours / (finalizedDayCount * workspace.settings.standard_hours_per_day),
      peakEmployees: totals.peakHours / workspace.settings.standard_hours_per_day,
    };
  }).filter(activity => activity.volume > 0).sort((a, b) => b.laborHours - a.laborHours);

  const activeInPeriod = workspace.employees.filter(employee => dates.some(d => isEmployeeActiveOnDate(employee, d)));
  const ownDlp = activeInPeriod.filter(employee => { const s = settingFor(employee); return s.labor_class === 'dlp' && s.employment_source === 'own'; }).length;
  const threePlDlp = activeInPeriod.filter(employee => { const s = settingFor(employee); return s.labor_class === 'dlp' && s.employment_source === '3pl'; }).length;
  const nonDlp = activeInPeriod.length - ownDlp - threePlDlp;
  const officialDays = days.filter(day => day.status === 'finalized');
  const targetDays = officialDays.length > 0 ? officialDays : (dates.length === 1 && days[0].received > 0 ? days : officialDays);
  const totalRequiredHours = targetDays.reduce((sum, day) => sum + day.requiredHours, 0);
  const totalReceived = targetDays.reduce((sum, day) => sum + day.received, 0);
  const totalValidated = targetDays.reduce((sum, day) => sum + day.processed, 0);
  const totalProcessed = targetDays.reduce((sum, day) => sum + day.processed, 0);
  const totalRegularUnitsCapacity = targetDays.reduce((sum, day) => sum + day.regularUnitsCapacity, 0);
  const totalShortageUnits = Math.max(0, totalReceived - totalRegularUnitsCapacity);
  const scheduledDlpCount = targetDays.length > 0 ? Math.round(targetDays.reduce((sum, day) => sum + day.scheduledDlp, 0) / targetDays.length) : (ownDlp + threePlDlp);
  const eligibleDlpCount = targetDays.length > 0 ? Math.round(targetDays.reduce((sum, day) => sum + day.eligibleDlpCount, 0) / targetDays.length) : scheduledDlpCount;
  const averageOtRequiredPerPerson = targetDays.length === 1
    ? targetDays[0].otRequiredPerPerson
    : (eligibleDlpCount > 0 && targetDays.length > 0
        ? targetDays.reduce((sum, day) => sum + day.overtimeRecommendedHours, 0) / (targetDays.length * eligibleDlpCount)
        : 0);

  const averageRequiredFte = totalRequiredHours / (Math.max(1, officialDays.length) * workspace.settings.standard_hours_per_day);
  const absenceFactor = Math.max(0.01, 1 - workspace.settings.planned_absence_percent / 100);

  const overtimeAllocations: MailroomOvertimeAllocation[] = [...employeeScheduledDaysMap.keys()].map(employeeId => {
    const employee = employeeById.get(employeeId);
    const setting = employee ? settingFor(employee) : null;
    const hours = allocationTotals.get(employeeId) ?? 0;
    const regularHours = employeeRegularHoursMap.get(employeeId) ?? 0;
    const regularUnitsCapacity = employeeRegularUnitsMap.get(employeeId) ?? 0;
    const maxOtHours = employeeMaxOtCapMap.get(employeeId) ?? workspace.settings.max_overtime_hours_per_day;
    const otRate = getEmployeeOtRate(setting, workspace.settings);
    const daysWorked = employeeScheduledDaysMap.get(employeeId) ?? 1;
    const maxPeriodCap = maxOtHours * daysWorked;
    const status: 'active' | 'capped' | 'regular_only' | 'ineligible' = !setting?.overtime_eligible
      ? 'ineligible'
      : hours >= maxPeriodCap
        ? 'capped'
        : hours > 0
          ? 'active'
          : 'regular_only';
    return {
      employeeId,
      employeeName: employee?.full_name ?? 'Unknown employee',
      employeeCode: employee?.employee_code ?? '',
      laborClass: setting?.labor_class ?? 'dlp',
      employmentSource: setting?.employment_source ?? 'own',
      regularHours,
      regularUnitsCapacity,
      hours,
      maxOtHours: maxPeriodCap,
      totalShiftHours: regularHours + hours,
      hourlyCost: otRate,
      totalCost: hours * otRate,
      status,
    };
  }).sort((a, b) => b.hours - a.hours || b.regularUnitsCapacity - a.regularUnitsCapacity || a.employeeName.localeCompare(b.employeeName));

  const employeeOtMap = new Map<string, MailroomEmployeeOvertimeSummary>();
  const baseOtRate = getDepartmentBaseOtRate(workspace.settings);
  officialDays.forEach(day => {
    workspace.employees.forEach(employee => {
      const setting = settingFor(employee);
      if (setting.labor_class !== 'dlp') return;
      if (!laborAllocationsFor(day.date).some(item => isEmployeeActiveOnDate(employee, item.laborDate))) return;
      const hours = getAttributedOvertimeHours(employee.id, day.date);

      if (hours > 0) {
        const rate = getEmployeeOtRate(setting, workspace.settings);
        const current = employeeOtMap.get(employee.id) ?? {
          employeeId: employee.id,
          employeeName: employee.full_name,
          employeeCode: employee.employee_code,
          laborClass: setting.labor_class,
          employmentSource: setting.employment_source,
          approvedHours: 0,
          hourlyCost: rate,
          totalCost: 0,
          daysCount: 0,
        };
        current.approvedHours += hours;
        current.totalCost += hours * rate;
        current.daysCount += 1;
        employeeOtMap.set(employee.id, current);
      }
    });
  });
  const approvedOvertimeByEmployee = [...employeeOtMap.values()].sort((a, b) => b.approvedHours - a.approvedHours);

  const allPeriodOtEmployeeIds = new Set<string>();
  const allPeriodActiveDlpIds = new Set<string>();

  workspace.employees.forEach(employee => {
    const setting = settingFor(employee);
    if (setting.labor_class !== 'dlp') return;

    // Check if active on at least 1 day in this period (e.g. active Nov 1-17, deactivated on Nov 18)
    const wasActiveInPeriod = officialDays.some(day =>
      laborAllocationsFor(day.date).some(item => isEmployeeActiveOnDate(employee, item.laborDate)),
    );
    if (wasActiveInPeriod) {
      allPeriodActiveDlpIds.add(employee.id);
    }

    officialDays.forEach(day => {
      if (getAttributedOvertimeHours(employee.id, day.date) > 0) {
        allPeriodOtEmployeeIds.add(employee.id);
      }
    });
  });

  const relevantTransferredLabor = (workspace.transfers ?? []).flatMap(t => {
    if (t.status === 'cancelled') return [];
    const isTarget = Boolean((workspace.department?.id && t.to_department_id === workspace.department.id)
      || t.to_department?.name?.toLowerCase().includes('mailroom'));
    const isSource = Boolean((workspace.department?.id && t.from_department_id === workspace.department.id)
      || t.from_department?.name?.toLowerCase().includes('mailroom'));
    if (!isTarget && !isSource) return [];
    const credits = targetDays.flatMap(day => laborAllocationsFor(day.date)
      .filter(item => item.laborDate === t.transfer_date)
      .map(item => ({ workDate: day.date, share: item.share })));
    const totalShare = credits.reduce((sum, item) => sum + item.share, 0);
    if (totalShare <= 0) return [];
    const rawNetMin = t.status === 'completed'
      ? t.transferred_minutes
      : (t.transfer_date === today ? calculateTransferDuration(t.start_time, null, t.break_minutes).netMinutes : 0);
    const netMin = rawNetMin * totalShare;
    const split = getTransferSplit(t, rawNetMin);
    const otMin = split.otMinutes * totalShare;
    const regMin = split.regularMinutes * totalShare;
    return [{
      id: t.id,
      employeeId: t.employee_id,
      employeeName: t.employee?.full_name || 'Transferred Employee',
      employeeCode: t.employee?.employee_code || '',
      fromDepartmentName: t.from_department?.name || 'Department',
      toDepartmentName: t.to_department?.name || 'Department',
      date: t.transfer_date,
      creditedWorkDates: [...new Set(credits.map(item => item.workDate))],
      startTime: t.start_time,
      endTime: t.end_time,
      regularHours: Math.round((regMin / 60) * 100) / 100,
      overtimeHours: Math.round((otMin / 60) * 100) / 100,
      totalHours: Math.round((netMin / 60) * 100) / 100,
      status: t.status,
      reason: t.reason,
      transferRole: isTarget ? 'incoming' as const : 'outgoing' as const,
    }];
  });

  return {
    fromDate,
    toDate,
    totalReceived,
    totalValidated,
    totalProcessed,
    totalReturnsReceived: officialDays.reduce((sum, day) => sum + day.returnsReceived, 0),
    totalReturnsProcessed: officialDays.reduce((sum, day) => sum + day.returnsProcessed, 0),
    totalDspAllocated: officialDays.reduce((sum, day) => sum + day.dspAllocated, 0),
    totalRequiredHours,
    totalRegularCapacityHours: officialDays.reduce((sum, day) => sum + day.regularCapacityHours, 0),
    totalRegularUnitsCapacity,
    totalShortageUnits,
    averageRequiredFte,
    absenceReserveFte: averageRequiredFte / absenceFactor - averageRequiredFte,
    totalPlannedFte: averageRequiredFte / absenceFactor,
    peakRequiredFte: Math.max(0, ...officialDays.map(day => day.requiredFte)),
    peakAdditional3pl: Math.max(0, ...officialDays.map(day => day.additional3pl)),
    overtimeRecommendedHours: officialDays.reduce((sum, day) => sum + day.overtimeRecommendedHours, 0),
    overtimeRecommendedCost: officialDays.reduce((sum, day) => sum + day.overtimeRecommendedCost, 0),
    actualOvertimeHours: officialDays.reduce((sum, day) => sum + day.actualOvertimeHours, 0),
    actualOvertimeCost: officialDays.reduce((sum, day) => sum + day.actualOvertimeCost, 0),
    actualOtEmployeesCount: allPeriodOtEmployeeIds.size,
    totalApprovedOtEmployees: allPeriodOtEmployeeIds.size,
    totalActivePeriodDlpEmployees: allPeriodActiveDlpIds.size,
    overtimeCostSaved: Math.max(0, officialDays.reduce((sum, day) => sum + day.overtimeRecommendedHours - day.actualOvertimeHours, 0)) * baseOtRate,
    uncoveredHours: officialDays.reduce((sum, day) => sum + day.uncoveredHours, 0),
    shortageHours: officialDays.reduce((sum, day) => sum + day.gapHours, 0),
    surplusHours: officialDays.reduce((sum, day) => sum + Math.max(0, day.regularCapacityHours - day.requiredHours), 0),
    peakSurplusFte: Math.max(0, ...officialDays.map(day => Math.max(0, day.regularCapacityHours - day.requiredHours) / workspace.settings.standard_hours_per_day)),
    ownDlp,
    threePlDlp,
    nonDlp,
    scheduledDlpCount,
    eligibleDlpCount,
    averageOtRequiredPerPerson,
    days,
    clients,
    activities,
    overtimeAllocations,
    approvedOvertimeByEmployee,
    draftDates: dates.filter(date => entryByDate.get(date)?.status === 'draft'),
    totalTransferredInHours: Math.round(targetDays.reduce(
      (sum, day) => sum + day.transferredInRegHours + day.transferredInOtHours, 0,
    ) * 100) / 100,
    totalTransferredInCount: new Set(relevantTransferredLabor
      .filter(item => item.transferRole === 'incoming').map(item => item.employeeId)).size,
    totalTransferredOtHours: Math.round(targetDays.reduce((sum, day) => sum + day.transferredInOtHours, 0) * 10) / 10,
    totalTransferredOutHours: Math.round(targetDays.reduce((sum, day) => sum + day.transferredOutRegHours, 0) * 100) / 100,
    totalTransferredOutCount: new Set(relevantTransferredLabor
      .filter(item => item.transferRole === 'outgoing').map(item => item.employeeId)).size,
    transferredLabor: relevantTransferredLabor,
    currencyCode,
    totalSalaryCost: officialDays.reduce((sum, day) => sum + day.salaryCost, 0),
    totalConsumablesCost: officialDays.reduce((sum, day) => sum + day.consumablesCost, 0),
    totalOperatingCost: officialDays.reduce((sum, day) => sum + day.totalOperatingCost, 0),
    costPerShipment: totalProcessed > 0
      ? officialDays.reduce((sum, day) => sum + day.totalOperatingCost, 0) / totalProcessed
      : 0,
    salaryPerShipment: totalProcessed > 0
      ? officialDays.reduce((sum, day) => sum + day.salaryCost, 0) / totalProcessed
      : 0,
    otPerShipment: totalProcessed > 0
      ? officialDays.reduce((sum, day) => sum + day.actualOvertimeCost, 0) / totalProcessed
      : 0,
    consumablesPerShipment: totalProcessed > 0
      ? officialDays.reduce((sum, day) => sum + day.consumablesCost, 0) / totalProcessed
      : 0,
    consumablesBreakdown: activeConsumables.map(item => {
      const quantity = periodConsumableTotals.get(item.id) ?? 0;
      const unitCost = Number(item.unit_cost);
      return {
        id: item.id,
        code: item.code,
        name: item.name,
        unitCost,
        billingBasis: item.billing_basis,
        quantity,
        totalCost: quantity * unitCost,
      };
    }),
    clientCosts: buildClientCostBreakdown({
      clients: workspace.clients,
      processedByClientId: new Map(clients.map(c => [c.id, c.processed])),
      activeConsumables,
      totalLaborCost: officialDays.reduce((sum, day) => sum + day.salaryCost + day.actualOvertimeCost, 0),
      totalProcessed,
    }),
  };
}

export function buildMailroomDayPreview(
  workspace: MailroomWorkspace,
  workDate: string,
  clientInputs: MailroomDailyClientInput[],
  returnsReceived: number,
  dspAllocated: number,
  today: string,
): MailroomDayPreview {
  const inputByClient = new Map(clientInputs.map(input => [input.client_id, input]));
  const activityById = new Map(workspace.activities.map(activity => [activity.id, activity]));
  const demand = new Map<string, { volume: number; hours: number }>();
  workspace.mappings.forEach(mapping => {
    const activity = activityById.get(mapping.activity_id);
    const input = inputByClient.get(mapping.client_id);
    if (!activity || !input || activity.status !== 'active' || activity.volume_source !== 'client_mapping') return;
    const units = mapping.volume_driver === 'received' ? input.received_units : input.processed_units;
    const volume = units * mapping.workload_multiplier;
    const current = demand.get(activity.id) ?? { volume: 0, hours: 0 };
    current.volume += volume;
    current.hours += volume / activity.units_per_labor_hour;
    demand.set(activity.id, current);
  });
  workspace.activities.forEach(activity => {
    if (activity.status !== 'active' || activity.volume_source === 'client_mapping') return;
    const volume = activity.volume_source === 'dsp_allocated' ? dspAllocated : returnsReceived;
    demand.set(activity.id, { volume, hours: volume / activity.units_per_labor_hour });
  });
  const activities = workspace.activities.filter(activity => activity.status === 'active').map(activity => {
    const row = demand.get(activity.id) ?? { volume: 0, hours: 0 };
    const employees = row.hours / workspace.settings.standard_hours_per_day;
    return { id: activity.id, name: activity.name, volume: row.volume, rate: activity.units_per_labor_hour, laborHours: row.hours, averageEmployees: employees, peakEmployees: employees };
  }).filter(activity => activity.volume > 0).sort((a, b) => b.laborHours - a.laborHours);
  const requiredHours = activities.reduce((sum, activity) => sum + activity.laborHours, 0);
  const employeeSettingById = new Map(workspace.employeeSettings.map(setting => [setting.employee_id, setting]));
  let offDayCompensations = workspace.offDayCompensations ?? [];
  if (typeof window !== 'undefined' && workspace.settings?.organization_id) {
    try {
      const raw = localStorage.getItem(`off_day_compensations_${workspace.settings.organization_id}`);
      if (raw) {
        const localList: OffDayCompensationRecord[] = JSON.parse(raw);
        const map = new Map<string, OffDayCompensationRecord>();
        offDayCompensations.forEach(item => map.set(item.id, item));
        localList.forEach(item => map.set(item.id, item));
        offDayCompensations = Array.from(map.values());
      }
    } catch {}
  }
  const offDayCompMap = new Map<string, OffDayCompensationRecord>();
  offDayCompensations.forEach(comp => {
    offDayCompMap.set(`${comp.employee_id}:${comp.work_date}`, comp);
    offDayCompMap.set(`${comp.employee_id}_${comp.work_date}`, comp);
    offDayCompMap.set(comp.id, comp);
  });

  const getOffDayOtHours = (employeeId: string, date: string): number => {
    const comp = offDayCompMap.get(`${employeeId}:${date}`) ?? offDayCompMap.get(`${employeeId}_${date}`);
    if (!comp || comp.compensation_type !== 'overtime') return 0;

    const schedule = workspace.schedules[employeeId]?.find(row => row.work_date === date);
    const shiftBase = schedule ? shiftHours(schedule) : 0;
    const scheduledHours = shiftBase > 0 ? shiftBase : workspace.settings.standard_hours_per_day;

    const attendance = workspace.attendance.filter(row => row.employee_id === employeeId && row.attendance_date === date);
    const workedMinutes = attendance.reduce((sum, row) => sum + row.worked_minutes, 0);
    return workedMinutes > 0 ? workedMinutes / 60 : scheduledHours;
  };

  const defaultEmpSetting = (employee: EmployeeProfileRow) => {
    const direct = /labou?r|worker|operation assistant/i.test(employee.job_title ?? '');
    return {
      labor_class: direct ? 'dlp' : 'non_dlp',
      employment_source: /^3PL/i.test(employee.employee_code) ? '3pl' : 'own',
      overtime_eligible: direct,
      max_overtime_hours_override: null,
      overtime_hourly_cost: null,
    } as const;
  };
  const settingFor = (employee: EmployeeProfileRow) => employeeSettingById.get(employee.id) ?? defaultEmpSetting(employee);

  let regularCapacityHours = 0;
  let overtimeCapacityHours = 0;
  let scheduledDlp = 0;
  let eligibleDlp = 0;
  workspace.employees.forEach(employee => {
    if (!isEmployeeActiveOnDate(employee, workDate)) return;
    const setting = settingFor(employee);
    if (setting.labor_class !== 'dlp') return;
    const schedule = workspace.schedules[employee.id]?.find(row => row.work_date === workDate);
    if (!schedule || schedule.state !== 'working') return;
    scheduledDlp += 1;
    if (setting.overtime_eligible) eligibleDlp += 1;

    const offDayOt = getOffDayOtHours(employee.id, workDate);
    const isOffDayKeptForOt = offDayOt > 0;

    if (!isOffDayKeptForOt) {
      const attendance = workspace.attendance.filter(row => row.employee_id === employee.id && row.attendance_date === workDate);
      const scheduledHours = shiftHours(schedule) * (1 - workspace.settings.planned_absence_percent / 100);
      const workedHours = attendance.reduce((sum, row) => sum + Math.max(0, row.worked_minutes - row.overtime_minutes) / 60, 0);
      regularCapacityHours += workDate < today
        ? (workedHours > 0 ? workedHours : scheduledHours)
        : scheduledHours;
      if (setting.overtime_eligible) overtimeCapacityHours += setting.max_overtime_hours_override ?? workspace.settings.max_overtime_hours_per_day;
    }
  });

  // Include cross-department transfers on workDate to match buildMailroomOperationalModel
  const mailroomDeptId = workspace.department?.id;
  (workspace.transfers ?? []).forEach(t => {
    if (t.transfer_date !== workDate || t.status === 'cancelled') return;
    const duration = t.status === 'completed'
      ? t.transferred_minutes
      : calculateTransferDuration(t.start_time, null, t.break_minutes).netMinutes;
    const regH = Math.round((Math.max(0, duration - (t.overtime_minutes || 0)) / 60) * 10) / 10;
    const isTarget = (mailroomDeptId && t.to_department_id === mailroomDeptId) || t.to_department?.name?.toLowerCase().includes('mailroom');
    const isSource = (mailroomDeptId && t.from_department_id === mailroomDeptId) || t.from_department?.name?.toLowerCase().includes('mailroom');
    if (isTarget) regularCapacityHours += regH;
    else if (isSource) regularCapacityHours = Math.max(0, regularCapacityHours - regH);
  });
  const totalReceived = clientInputs.reduce((sum, input) => sum + (input.received_units || 0), 0);
  const totalProcessed = clientInputs.reduce((sum, input) => sum + (input.processed_units || 0), 0);

  let regularUnitsCapacity = totalReceived;
  if (requiredHours > 0) {
    if (regularCapacityHours >= requiredHours) {
      regularUnitsCapacity = totalReceived;
    } else {
      regularUnitsCapacity = Math.min(totalReceived, Math.round(totalReceived * (regularCapacityHours / requiredHours)));
    }
  } else if (totalReceived === 0 && totalProcessed > 0 && requiredHours > 0) {
    if (regularCapacityHours >= requiredHours) {
      regularUnitsCapacity = totalProcessed;
    } else {
      regularUnitsCapacity = Math.min(totalProcessed, Math.round(totalProcessed * (regularCapacityHours / requiredHours)));
    }
  }
  const shortageUnits = Math.max(0, totalReceived - regularUnitsCapacity);

  const shortageHours = Math.max(0, requiredHours - regularCapacityHours);
  const overtimeHours = Math.min(shortageHours, overtimeCapacityHours);
  const otRequiredPerPerson = eligibleDlp > 0
    ? overtimeHours / eligibleDlp
    : (scheduledDlp > 0 ? overtimeHours / scheduledDlp : 0);
  const uncoveredHours = Math.max(0, shortageHours - overtimeHours);
  const baseOtRate = getDepartmentBaseOtRate(workspace.settings);
  const overtimeCost = overtimeHours * baseOtRate;
  let approvedOvertimeHours = 0;
  let approvedOvertimeCost = 0;
  workspace.employees.forEach(employee => {
    const setting = employeeSettingById.get(employee.id);
    if (setting?.labor_class !== 'dlp') return;
    if (!isEmployeeActiveOnDate(employee, workDate)) return;

    const { effectiveMinutes } = getEffectiveApprovedOvertimeMinutes(employee.id, workDate, workspace.attendance, workspace.overtimeRecords ?? []);
    const hours = effectiveMinutes / 60;

    if (hours > 0) {
      const rate = getEmployeeOtRate(setting, workspace.settings);
      approvedOvertimeHours += hours;
      approvedOvertimeCost += hours * rate;
    }
  });
  return {
    totalReceived,
    regularUnitsCapacity,
    shortageUnits,
    scheduledDlp,
    eligibleDlp,
    otRequiredPerPerson,
    requiredHours,
    requiredEmployees: requiredHours / workspace.settings.standard_hours_per_day,
    regularCapacityHours,
    shortageHours,
    overtimeHours,
    overtimeCost,
    uncoveredHours,
    additionalEmployees: Math.ceil(uncoveredHours / workspace.settings.standard_hours_per_day),
    dspAllocated,
    activities,
    approvedOvertimeHours,
    approvedOvertimeCost,
  };
}

export function calculateProductivityScenario(input: ProductivityCalculatorInput): ProductivityCalculatorResult {
  const targetVolume = Math.max(0, Math.floor(input.targetVolume || 0));
  const unitsPerLaborHour = Math.max(0.01, input.unitsPerLaborHour || 150);
  const currentEmployees = Math.max(0, Math.floor(input.currentEmployees || 0));
  const standardHoursPerDay = Math.max(1, input.standardHoursPerDay ?? 8);
  const maxOvertimeHoursPerDay = Math.max(0, input.maxOvertimeHoursPerDay ?? 3);
  const plannedAbsencePercent = Math.min(100, Math.max(0, input.plannedAbsencePercent ?? 0));
  const overtimeHourlyCost = Math.max(0, input.overtimeHourlyCost ?? 25);
  const namePrefix = input.employeeNamePrefix || 'DLP Staff';

  // Labor requirements
  const totalRequiredLaborHours = unitsPerLaborHour > 0 ? targetVolume / unitsPerLaborHour : 0;
  const requiredFte = standardHoursPerDay > 0 ? totalRequiredLaborHours / standardHoursPerDay : 0;

  // Current workforce capacity
  const effectiveEmployees = currentEmployees * (1 - plannedAbsencePercent / 100);
  const regularCapacityHours = effectiveEmployees * standardHoursPerDay;
  const regularCapacityUnits = Math.round(regularCapacityHours * unitsPerLaborHour);
  const regularCoveragePercent = targetVolume > 0 ? Math.min(100, Math.round((regularCapacityUnits / targetVolume) * 1000) / 10) : 100;

  // Gap / shortage
  const volumeShortage = Math.max(0, targetVolume - regularCapacityUnits);
  const hoursShortage = Math.max(0, totalRequiredLaborHours - regularCapacityHours);
  const isSufficientRegular = hoursShortage <= 0.001;

  // Overtime with current staff
  const totalOvertimeHoursNeeded = hoursShortage;
  const otHoursPerPerson = currentEmployees > 0 ? (totalOvertimeHoursNeeded / currentEmployees) : 0;
  const shiftHoursPerPerson = standardHoursPerDay + otHoursPerPerson;
  const maxPossibleOvertimeHours = currentEmployees * maxOvertimeHoursPerDay;
  const isOvertimeFeasible = isSufficientRegular || (currentEmployees > 0 && otHoursPerPerson <= maxOvertimeHoursPerDay);
  const effectiveOvertimeHours = Math.min(totalOvertimeHoursNeeded, maxPossibleOvertimeHours);
  const uncoveredHours = Math.max(0, totalOvertimeHoursNeeded - maxPossibleOvertimeHours);
  const uncoveredUnits = Math.round(uncoveredHours * unitsPerLaborHour);

  // Additional headcount alternatives
  const additionalHeadcountNeededWithMaxOt = standardHoursPerDay > 0 ? Math.ceil(uncoveredHours / standardHoursPerDay) : 0;
  const additionalHeadcountNeededWithoutOt = Math.max(0, Math.ceil(requiredFte - currentEmployees));

  // Costs
  const totalOvertimeCost = effectiveOvertimeHours * overtimeHourlyCost;
  const otCostPerPerson = currentEmployees > 0 ? totalOvertimeCost / currentEmployees : 0;

  // Per-employee simulation breakdown
  const employeeSimulations: EmployeeSimulationDetail[] = [];
  const individualOt = Math.min(maxOvertimeHoursPerDay, otHoursPerPerson);
  const workerRegularHours = standardHoursPerDay * (1 - plannedAbsencePercent / 100);
  const workerRegularUnits = Math.round(workerRegularHours * unitsPerLaborHour);

  for (let i = 1; i <= currentEmployees; i++) {
    employeeSimulations.push({
      workerIndex: i,
      workerName: `${namePrefix} #${i}`,
      regularHours: Math.round(workerRegularHours * 10) / 10,
      regularCapacityUnits: workerRegularUnits,
      otHoursRequired: Math.round(individualOt * 100) / 100,
      totalShiftHours: Math.round((workerRegularHours + individualOt) * 100) / 100,
      otCost: Math.round(individualOt * overtimeHourlyCost * 100) / 100,
      isCapped: otHoursPerPerson > maxOvertimeHoursPerDay,
    });
  }

  return {
    targetVolume,
    unitsPerLaborHour,
    currentEmployees,
    standardHoursPerDay,
    maxOvertimeHoursPerDay,
    plannedAbsencePercent,
    overtimeHourlyCost,
    totalRequiredLaborHours: Math.round(totalRequiredLaborHours * 100) / 100,
    requiredFte: Math.round(requiredFte * 10) / 10,
    effectiveEmployees: Math.round(effectiveEmployees * 10) / 10,
    regularCapacityHours: Math.round(regularCapacityHours * 100) / 100,
    regularCapacityUnits,
    regularCoveragePercent,
    volumeShortage,
    hoursShortage: Math.round(hoursShortage * 100) / 100,
    isSufficientRegular,
    totalOvertimeHoursNeeded: Math.round(totalOvertimeHoursNeeded * 100) / 100,
    otHoursPerPerson: Math.round(otHoursPerPerson * 100) / 100,
    shiftHoursPerPerson: Math.round(shiftHoursPerPerson * 100) / 100,
    maxPossibleOvertimeHours: Math.round(maxPossibleOvertimeHours * 100) / 100,
    isOvertimeFeasible,
    effectiveOvertimeHours: Math.round(effectiveOvertimeHours * 100) / 100,
    uncoveredHours: Math.round(uncoveredHours * 100) / 100,
    uncoveredUnits,
    additionalHeadcountNeededWithMaxOt,
    additionalHeadcountNeededWithoutOt,
    totalOvertimeCost: Math.round(totalOvertimeCost * 100) / 100,
    otCostPerPerson: Math.round(otCostPerPerson * 100) / 100,
    employeeSimulations,
  };
}

export const productivityService = {
  async initializeMailroom(organizationId: string): Promise<Json> {
    const result = await executeQuery<Json>(
      getSupabaseClient().rpc('initialize_mailroom_productivity', { p_organization_id: organizationId }),
      'Unable to initialize Mailroom productivity.',
    );
    await this.seedDefaultMailroomConsumables(organizationId).catch(() => 0);
    return result;
  },

  async saveMailroomDay(organizationId: string, input: MailroomDailyInput): Promise<Json> {
    const result = await executeQuery(
      getSupabaseClient().rpc('save_mailroom_productivity_day', {
        p_organization_id: organizationId,
        p_work_date: input.workDate,
        p_status: input.status,
        p_clients: input.clients.map(client => ({
          ...client,
          backlog_released_units: client.backlog_released_units ?? client.processed_units,
          batch_closed_units: client.batch_closed_units ?? 0,
        })) as unknown as Json,
        p_returns_received: input.returnsReceived,
        p_returns_processed: input.returnsProcessed,
        p_dsp_allocations: input.dspAllocations as unknown as Json,
        p_notes: input.notes,
      }),
      'Unable to save the Mailroom daily entry.',
    );
    await this.saveMailroomClientReturns(organizationId, [input]);
    if (input.consumables && input.consumables.length > 0) {
      await this.saveMailroomDailyConsumables(organizationId, input.workDate, input.consumables);
    }
    return result;
  },

  async saveMailroomMonth(organizationId: string, inputs: MailroomDailyInput[]): Promise<Json> {
    const result = await executeQuery(
      getSupabaseClient().rpc('save_mailroom_productivity_month', {
        p_organization_id: organizationId,
        p_days: inputs.map(input => ({
          work_date: input.workDate,
          status: input.status,
          clients: input.clients.map(client => ({
            ...client,
            backlog_released_units: client.backlog_released_units ?? client.processed_units,
            batch_closed_units: client.batch_closed_units ?? 0,
          })),
          returns_received: input.returnsReceived,
          returns_processed: input.returnsProcessed,
          dsp_allocations: input.dspAllocations,
          notes: input.notes,
        })) as unknown as Json,
      }),
      'Unable to save the Mailroom monthly import.',
    );
    await this.saveMailroomClientReturns(organizationId, inputs);
    return result;
  },

  async saveMailroomClientReturns(organizationId: string, inputs: MailroomDailyInput[]): Promise<number> {
    const rows = inputs.flatMap(input => input.clients.map(client => ({
      client_id: client.client_id,
      work_date: input.workDate,
      return_units: client.return_units ?? 0,
    })));
    if (rows.length === 0) return 0;
    return executeQuery(
      getSupabaseClient().rpc('save_mailroom_client_returns', {
        p_organization_id: organizationId,
        p_rows: rows as unknown as Json,
      }),
      'Unable to save client-wise Mailroom returns.',
    );
  },

  async saveMailroomTurnaroundMetrics(organizationId: string, inputs: MailroomDailyInput[]): Promise<number> {
    const rows = inputs.flatMap(input => (input.turnaroundMetrics ?? []).map(metric => ({
      ...metric,
      work_date: input.workDate,
    })));
    if (rows.length === 0) return 0;
    return executeQuery(
      getSupabaseClient().rpc('save_mailroom_turnaround_metrics', {
        p_organization_id: organizationId,
        p_rows: rows as unknown as Json,
      }),
      'Unable to save Mailroom turnaround metrics.',
    );
  },

  async loadMailroomWorkspace(organizationId: string, fromDate: string, toDate: string): Promise<MailroomWorkspace | null> {
    const client = getSupabaseClient();
    // A shipment operational day can be completed by the following morning's
    // Day shift. Load one additional labor day while keeping shipment metrics
    // scoped to the requested operational range.
    const laborDataToDate = addDays(toDate, 1);
    const departmentRows = await executeQuery<DepartmentRow[]>(
      client.from('departments').select('*').eq('organization_id', organizationId).ilike('name', 'Mailroom').eq('status', 'active').limit(1),
      'Unable to find the Mailroom department.',
    );
    const department = departmentRows[0];
    if (!department) return null;

    const [settingsRows, clients, activities, mappings, shipments, employees, employeeSettings, attendance, dailyEntries, dspPartners, dspAllocations, turnaroundMetrics, overtimeRecords, offDayCompensations, transfers, shifts, consumables, dailyConsumables, employeeCompensations, payrollSettings] = await Promise.all([
      executeQuery(client.from('mailroom_productivity_settings').select('*').eq('organization_id', organizationId).limit(1), 'Unable to load Mailroom settings.'),
      executeQuery(client.from('mailroom_clients').select('*').eq('organization_id', organizationId).order('sort_order'), 'Unable to load Mailroom clients.'),
      executeQuery(client.from('mailroom_activities').select('*').eq('organization_id', organizationId).order('sort_order'), 'Unable to load Mailroom activities.'),
      executeQuery(client.from('mailroom_client_activities').select('*').eq('organization_id', organizationId), 'Unable to load Mailroom workflows.'),
      executeQuery(client.from('mailroom_daily_shipments').select('*').eq('organization_id', organizationId).lte('work_date', toDate).order('work_date'), 'Unable to load Mailroom shipment entries.'),
      executeQuery(client.from('employee_profiles').select('*').eq('organization_id', organizationId).eq('branch_id', department.branch_id).eq('department_id', department.id).order('full_name'), 'Unable to load Mailroom employees.'),
      executeQuery(client.from('mailroom_employee_settings').select('*').eq('organization_id', organizationId), 'Unable to load Mailroom workforce settings.'),
      executeQuery(client.from('attendance_records').select('*').eq('organization_id', organizationId).gte('attendance_date', fromDate).lte('attendance_date', laborDataToDate), 'Unable to load Mailroom attendance.'),
      executeQuery(client.from('mailroom_daily_entries').select('*').eq('organization_id', organizationId).lte('work_date', toDate).order('work_date'), 'Unable to load Mailroom daily entries.'),
      executeQuery(client.from('mailroom_dsp_partners').select('*').eq('organization_id', organizationId).order('sort_order'), 'Unable to load DSP partners.'),
      executeQuery(client.from('mailroom_daily_dsp_allocations').select('*').eq('organization_id', organizationId), 'Unable to load DSP allocations.'),
      executeQuery(client.from('mailroom_daily_turnaround_metrics').select('*').eq('organization_id', organizationId).gte('work_date', fromDate).lte('work_date', toDate), 'Unable to load turnaround metrics.'),
      executeQuery(client.from('overtime_records').select('*').eq('organization_id', organizationId), 'Unable to load Overtime records.'),
      shiftService.listOffDayCompensations(organizationId).catch(() => []),
      transferService.listTransfers({ organizationId, fromDate, toDate: laborDataToDate }),
      shiftService.listShifts(organizationId).catch(() => []),
      executeQuery(client.from('mailroom_consumables').select('*').eq('organization_id', organizationId).order('sort_order'), 'Unable to load Mailroom consumables.').catch(() => [] as MailroomConsumableRow[]),
      executeQuery(client.from('mailroom_daily_consumables').select('*').eq('organization_id', organizationId).lte('work_date', toDate), 'Unable to load daily consumables.').catch(() => [] as MailroomDailyConsumableRow[]),
      payrollService.listCompensations(organizationId).catch(() => [] as EmployeeCompensationRow[]),
      payrollService.getSettings(organizationId).catch(() => ({
        organization_id: organizationId,
        currency_code: 'SAR',
        month_basis_days: 30,
        daily_hours: 8,
        overtime_multiplier: 1.5,
        overtime_rate_mode: 'multiplier' as const,
        overtime_hourly_rate: 0,
        updated_at: null,
      })),
    ]);
    const settings = settingsRows[0];
    if (!settings) return null;
    if (typeof window !== 'undefined') {
      const localOwn = localStorage.getItem(`mailroom_ot_rate_own_${organizationId}`);
      const local3pl = localStorage.getItem(`mailroom_ot_rate_3pl_${organizationId}`);
      settings.overtime_hourly_cost_own = (settings.overtime_hourly_cost_own != null && Number(settings.overtime_hourly_cost_own) > 0)
        ? Number(settings.overtime_hourly_cost_own)
        : (localOwn != null && localOwn !== '' ? Number(localOwn) : (settings.overtime_hourly_cost ?? 0));
      settings.overtime_hourly_cost_3pl = (settings.overtime_hourly_cost_3pl != null && Number(settings.overtime_hourly_cost_3pl) > 0)
        ? Number(settings.overtime_hourly_cost_3pl)
        : (local3pl != null && local3pl !== '' ? Number(local3pl) : (settings.overtime_hourly_cost ?? 0));
      employeeSettings.forEach(s => {
        if (s.overtime_hourly_cost == null) {
          const stored = localStorage.getItem(`mailroom_emp_ot_${s.id}`);
          if (stored != null && stored !== '') s.overtime_hourly_cost = Number(stored);
        }
      });
      employees.forEach(emp => {
        if (!emp.status_effective_date) {
          const stored = localStorage.getItem(`emp_status_date_${emp.id}`);
          if (stored) {
            emp.status_effective_date = stored;
          } else if (emp.employment_status === 'active') {
            emp.status_effective_date = emp.joining_date || emp.created_at?.slice(0, 10) || null;
          }
        }
      });
    }
    const schedules = Object.fromEntries(await Promise.all(employees.map(async employee => [
      employee.id,
      await executeQuery(client.rpc('resolve_employee_schedule', { p_employee_id: employee.id, p_start_date: fromDate, p_end_date: laborDataToDate }), 'Unable to resolve Mailroom schedules.'),
    ])));
    return { department, settings, clients, activities, mappings, shipments, employees, employeeSettings, schedules, attendance, dailyEntries, dspPartners, dspAllocations, turnaroundMetrics, overtimeRecords, offDayCompensations, transfers, shifts, consumables, dailyConsumables, employeeCompensations, payrollSettings };
  },

  async updateMailroomSettings(id: string, updates: Record<string, unknown>) {
    const client = getSupabaseClient();
    try {
      return await executeQuery(
        client.from('mailroom_productivity_settings').update(updates as any).eq('id', id).select('*').single(),
        'Unable to update Mailroom planning settings.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('overtime_hourly_cost_own') || msg.includes('overtime_hourly_cost_3pl') || msg.includes('schema cache')) {
        const fallbackRate = Number(updates.overtime_hourly_cost_own ?? updates.overtime_hourly_cost_3pl ?? updates.overtime_hourly_cost);
        const strippedUpdates = { ...updates };
        delete strippedUpdates.overtime_hourly_cost_own;
        delete strippedUpdates.overtime_hourly_cost_3pl;
        if (Number.isFinite(fallbackRate) && fallbackRate >= 0) {
          strippedUpdates.overtime_hourly_cost = fallbackRate;
        }
        if (Object.keys(strippedUpdates).length > 0) {
          return await executeQuery(
            client.from('mailroom_productivity_settings').update(strippedUpdates as any).eq('id', id).select('*').single(),
            'Unable to update Mailroom planning settings.'
          );
        }
        return {} as any;
      }
      throw err;
    }
  },

  async updateMailroomActivity(id: string, updates: TablesUpdate<'mailroom_activities'>) {
    return executeQuery(getSupabaseClient().from('mailroom_activities').update(updates).eq('id', id).select('*').single(), 'Unable to update the productivity activity.');
  },

  async updateMailroomEmployee(id: string, updates: Record<string, unknown>) {
    const client = getSupabaseClient();
    try {
      return await executeQuery(
        client.from('mailroom_employee_settings').update(updates as any).eq('id', id).select('*').single(),
        'Unable to update the labor classification.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('overtime_hourly_cost') || msg.includes('schema cache')) {
        if (typeof window !== 'undefined' && 'overtime_hourly_cost' in updates) {
          localStorage.setItem(`mailroom_emp_ot_${id}`, String(updates.overtime_hourly_cost ?? ''));
        }
        const stripped = { ...updates };
        delete stripped.overtime_hourly_cost;
        if (Object.keys(stripped).length > 0) {
          return await executeQuery(
            client.from('mailroom_employee_settings').update(stripped as any).eq('id', id).select('*').single(),
            'Unable to update the labor classification.'
          );
        }
        return {} as any;
      }
      throw err;
    }
  },

  async upsertMailroomEmployeeSetting(
    organizationId: string,
    branchId: string,
    employee: Pick<EmployeeProfileRow, 'id' | 'job_title' | 'employee_code'>,
    updates: Record<string, unknown>,
  ) {
    const client = getSupabaseClient();
    const direct = /labou?r|worker|operation assistant/i.test(employee.job_title ?? '');
    const payload = {
      organization_id: organizationId,
      branch_id: branchId,
      employee_id: employee.id,
      labor_class: direct ? 'dlp' : 'non_dlp',
      employment_source: /^3PL/i.test(employee.employee_code ?? '') ? '3pl' : 'own',
      overtime_eligible: direct,
      ...updates,
    };
    try {
      return await executeQuery(
        client
          .from('mailroom_employee_settings')
          .upsert(payload as any, { onConflict: 'employee_id' })
          .select('*')
          .single(),
        'Unable to save the labor classification.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('overtime_hourly_cost') || msg.includes('schema cache')) {
        const stripped = { ...payload } as Record<string, unknown>;
        delete stripped.overtime_hourly_cost;
        const saved = await executeQuery(
          client
            .from('mailroom_employee_settings')
            .upsert(stripped as any, { onConflict: 'employee_id' })
            .select('*')
            .single(),
          'Unable to save the labor classification.',
        );
        if (typeof window !== 'undefined' && 'overtime_hourly_cost' in updates && saved && typeof saved === 'object' && 'id' in saved) {
          localStorage.setItem(`mailroom_emp_ot_${(saved as { id: string }).id}`, String(updates.overtime_hourly_cost ?? ''));
        }
        return saved;
      }
      throw err;
    }
  },

  async updateMailroomClient(id: string, updates: TablesUpdate<'mailroom_clients'>) {
    return executeQuery(getSupabaseClient().from('mailroom_clients').update(updates).eq('id', id).select('*').single(), 'Unable to update the Mailroom client.');
  },

  async deleteMailroomClient(id: string): Promise<void> {
    try {
      await executeQuery(
        getSupabaseClient().from('mailroom_clients').delete().eq('id', id),
        'Unable to delete the Mailroom client.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('foreign key') || msg.includes('23503')) {
        throw new Error('Cannot delete this client because it has recorded shipments or DSP allocations. Set it to inactive instead.');
      }
      throw err;
    }
  },

  async createDspPartner(input: { organizationId: string; branchId: string; code: string; name: string }): Promise<MailroomDspPartnerRow> {
    const name = input.name.trim();
    if (!name) throw new Error('Enter a DSP partner name.');
    const code = normalizeMailroomCode(input.code);
    try {
      return await executeQuery(
        getSupabaseClient().from('mailroom_dsp_partners').insert({
          organization_id: input.organizationId,
          branch_id: input.branchId,
          code,
          name,
        }).select('*').single(),
        'Unable to create the DSP partner.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('duplicate key') || msg.includes('mailroom_dsp_partners_organization_id_code_key')) {
        throw new Error(`A DSP partner with code "${code}" already exists.`);
      }
      throw err;
    }
  },

  async updateDspPartner(id: string, updates: TablesUpdate<'mailroom_dsp_partners'>) {
    return executeQuery(getSupabaseClient().from('mailroom_dsp_partners').update(updates).eq('id', id).select('*').single(), 'Unable to update the DSP partner.');
  },

  async deleteDspPartner(id: string): Promise<void> {
    try {
      await executeQuery(
        getSupabaseClient().from('mailroom_dsp_partners').delete().eq('id', id),
        'Unable to delete the DSP partner.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('foreign key') || msg.includes('23503')) {
        throw new Error('Cannot delete this DSP partner because it has historical allocations. Set it to inactive instead.');
      }
      throw err;
    }
  },

  async createMailroomClient(input: {
    organizationId: string;
    branchId: string;
    code: string;
    name: string;
    processingMode: 'immediate' | 'validation_gated';
    templateClientId?: string;
  }): Promise<MailroomClientRow> {
    const client = getSupabaseClient();
    const name = input.name.trim();
    if (!name) throw new Error('Enter a Mailroom client name.');
    const code = normalizeMailroomCode(input.code);
    let created: MailroomClientRow;
    try {
      created = await executeQuery<MailroomClientRow>(
        client.from('mailroom_clients').insert({
          organization_id: input.organizationId,
          branch_id: input.branchId,
          code,
          name,
          processing_mode: input.processingMode,
          sort_order: 100,
        }).select('*').single(),
        'Unable to create the Mailroom client.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('duplicate key') || msg.includes('mailroom_clients_organization_id_code_key')) {
        throw new Error(`A Mailroom client with code "${code}" already exists.`);
      }
      throw err;
    }
    if (input.templateClientId) {
      const templateMappings = await executeQuery(
        client.from('mailroom_client_activities').select('*').eq('client_id', input.templateClientId),
        'Unable to load the selected workflow template.',
      );
      if (templateMappings.length) {
        await executeQuery(
          client.from('mailroom_client_activities').insert(templateMappings.map(mapping => ({
            organization_id: input.organizationId,
            branch_id: input.branchId,
            client_id: created.id,
            activity_id: mapping.activity_id,
            volume_driver: mapping.volume_driver,
            workload_multiplier: mapping.workload_multiplier,
          }))),
          'The client was created, but its productivity workflow could not be copied.',
        );
      }
    }
    return created;
  },

  async upsertMailroomClientActivity(input: {
    organizationId: string;
    branchId: string;
    clientId: string;
    activityId: string;
    volumeDriver: 'received' | 'validated' | 'processed';
    workloadMultiplier: number;
  }): Promise<MailroomClientActivityRow> {
    return executeQuery<MailroomClientActivityRow>(
      getSupabaseClient()
        .from('mailroom_client_activities')
        .upsert(
          {
            organization_id: input.organizationId,
            branch_id: input.branchId,
            client_id: input.clientId,
            activity_id: input.activityId,
            volume_driver: input.volumeDriver,
            workload_multiplier: input.workloadMultiplier,
          },
          { onConflict: 'client_id,activity_id' },
        )
        .select('*')
        .single(),
      'Unable to update the client activity workflow.',
    );
  },

  async deleteMailroomClientActivity(id: string): Promise<void> {
    await executeQuery(
      getSupabaseClient().from('mailroom_client_activities').delete().eq('id', id),
      'Unable to remove the client activity mapping.',
    );
  },

  async seedDefaultMailroomConsumables(organizationId: string): Promise<number> {
    return executeQuery(
      getSupabaseClient().rpc('seed_mailroom_consumables', { p_organization_id: organizationId }),
      'Unable to initialize default consumables.',
    );
  },

  async createMailroomConsumable(input: {
    organizationId: string;
    branchId: string;
    name: string;
    code?: string;
    unitCost: number;
    billingBasis: MailroomConsumableBillingBasis;
  }): Promise<MailroomConsumableRow> {
    const name = input.name.trim();
    if (!name) throw new Error('Enter a consumable name.');
    const code = normalizeMailroomCode(input.code?.trim() || name);
    const unitCost = Math.max(0, Number(input.unitCost) || 0);
    return executeQuery<MailroomConsumableRow>(
      getSupabaseClient()
        .from('mailroom_consumables')
        .insert({
          organization_id: input.organizationId,
          branch_id: input.branchId,
          code,
          name,
          unit_cost: unitCost,
          billing_basis: input.billingBasis,
          sort_order: 100,
        })
        .select('*')
        .single(),
      'Unable to create consumable.',
    );
  },

  async updateMailroomConsumable(id: string, updates: TablesUpdate<'mailroom_consumables'>): Promise<MailroomConsumableRow> {
    return executeQuery<MailroomConsumableRow>(
      getSupabaseClient()
        .from('mailroom_consumables')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single(),
      'Unable to update consumable.',
    );
  },

  async deleteMailroomConsumable(id: string): Promise<void> {
    try {
      await executeQuery(
        getSupabaseClient().from('mailroom_consumables').delete().eq('id', id).select('id'),
        'Unable to delete consumable.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('foreign key') || msg.includes('23503')) {
        throw new Error('Cannot delete this consumable because it has recorded daily usage. Set it to inactive instead.');
      }
      throw err;
    }
  },

  async saveMailroomDailyConsumables(
    organizationId: string,
    workDate: string,
    items: MailroomDailyConsumableInput[],
  ): Promise<void> {
    if (!items.length) return;
    const client = getSupabaseClient();
    const entries = await executeQuery<Pick<MailroomDailyEntryRow, 'id' | 'branch_id'>[]>(
      client
        .from('mailroom_daily_entries')
        .select('id, branch_id')
        .eq('organization_id', organizationId)
        .eq('work_date', workDate)
        .limit(1),
      'Unable to locate daily entry for consumables.',
    );
    const entry = entries[0];
    if (!entry) return;
    await executeQuery(
      client
        .from('mailroom_daily_consumables')
        .upsert(
          items.map(item => ({
            organization_id: organizationId,
            branch_id: entry.branch_id,
            daily_entry_id: entry.id,
            consumable_id: item.consumable_id,
            work_date: workDate,
            quantity: Math.max(0, Number(item.quantity) || 0),
          })),
          { onConflict: 'daily_entry_id,consumable_id' },
        ),
      'Unable to save daily consumables.',
    );
  },
  /**
   * List productivity records for an organization, optionally filtered by employee or date range.
   */
  async list(queryInput: ProductivityQuery): Promise<ProductivityRecordRow[]> {
    let query = getSupabaseClient()
      .from('productivity_records')
      .select('*')
      .eq('organization_id', queryInput.organizationId)
      .order('work_date', { ascending: false });

    if (queryInput.employeeId) query = query.eq('employee_id', queryInput.employeeId);
    if (queryInput.shiftAssignmentId) query = query.eq('shift_assignment_id', queryInput.shiftAssignmentId);
    if (queryInput.fromDate) query = query.gte('work_date', queryInput.fromDate);
    if (queryInput.toDate) query = query.lte('work_date', queryInput.toDate);

    return executeQuery(query, 'Unable to load productivity records.');
  },

  /**
   * Create or update a productivity record for a specific employee and shift/date.
   * Calculates the productivity percentage automatically if target_units > 0.
   */
  async logProductivity(input: TablesInsert<'productivity_records'>): Promise<ProductivityRecordRow> {
    const target = (input.target_units as number) || 0;
    const actual = (input.actual_units as number) || 0;

    const productivityPercent = target > 0 
      ? Math.round((actual / target) * 100) 
      : null;

    const payload = {
      ...input,
      productivity_percent: productivityPercent,
    };

    return executeQuery(
      getSupabaseClient()
        .from('productivity_records')
        .insert(payload)
        .select('*')
        .single(),
      'Unable to log productivity record.'
    );
  },

  /**
   * Update an existing productivity record (e.g. manager adds notes or adjusts actual_units).
   */
  async updateProductivity(
    id: string, 
    updates: TablesUpdate<'productivity_records'>
  ): Promise<ProductivityRecordRow> {
    
    // If actual_units or target_units are updated, we need to recalculate the percentage if possible,
    // but the safest way is to fetch the current record first to do the math if both aren't provided.
    // However, if the frontend sends both or we just let DB handle it, we'll try to calculate if we have them.
    let productivityPercent = updates.productivity_percent;
    if (updates.target_units !== undefined && updates.actual_units !== undefined) {
       productivityPercent = (updates.target_units || 0) > 0 
        ? Math.round(((updates.actual_units as number) / (updates.target_units as number)) * 100)
        : null;
    }

    const payload = {
      ...updates,
      ...(productivityPercent !== undefined ? { productivity_percent: productivityPercent } : {})
    };

    return executeQuery(
      getSupabaseClient()
        .from('productivity_records')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single(),
      'Unable to update productivity record.'
    );
  },

  /**
   * Calculates the overall aggregated productivity metrics (e.g. for a dashboard).
   */
  async getDashboardMetrics(organizationId: string, fromDate: string, toDate: string) {
    const records = await this.list({ organizationId, fromDate, toDate });
    
    let totalTarget = 0;
    let totalActual = 0;
    
    const byEmployee: Record<string, { target: number, actual: number, count: number }> = {};
    const byShift: Record<string, { target: number, actual: number, count: number }> = {};

    records.forEach(r => {
      totalTarget += r.target_units || 0;
      totalActual += r.actual_units || 0;

      // By Employee
      if (!byEmployee[r.employee_id]) byEmployee[r.employee_id] = { target: 0, actual: 0, count: 0 };
      byEmployee[r.employee_id].target += r.target_units || 0;
      byEmployee[r.employee_id].actual += r.actual_units || 0;
      byEmployee[r.employee_id].count += 1;

      // By Shift
      const shiftKey = r.shift_assignment_id || 'unassigned';
      if (!byShift[shiftKey]) byShift[shiftKey] = { target: 0, actual: 0, count: 0 };
      byShift[shiftKey].target += r.target_units || 0;
      byShift[shiftKey].actual += r.actual_units || 0;
      byShift[shiftKey].count += 1;
    });

    const averageProductivity = totalTarget > 0 ? Math.round((totalActual / totalTarget) * 100) : 0;

    return {
      averageProductivity,
      totalRecords: records.length,
      byEmployee,
      byShift,
      raw: records
    };
  }
};
