import type { FcWorkspace } from '../services/fc-productivity.service';
import type { EmployeeProfileRow, EmployeeTransferItem, FcActivityStandardRow, FcDailyManpowerProductivityRow, ResolvedScheduleRow } from '../types/database.ts';
import {
  getEffectiveApprovedOvertimeMinutes,
  getOffDayOvertimeHours,
  isEmployeeActiveOnDate,
} from './employee-status.ts';
import { calculateTransferDuration } from './transfer-model.ts';

export interface FcEmployeeMetric {
  key: string; employeeId: string | null; employeeName: string; packerLabels: string[];
  activeDays: number; packedOrders: number; packedQuantity: number; additionalItems: number;
  unitsPerOrder: number; ordersPerActiveDay: number; shareOfOrders: number;
}

export interface FcTransferSummary {
  transfersOutCount: number;
  transfersOutHours: number;
  transfersInCount: number;
  transfersInHours: number;
  records: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    fromDepartment: string;
    toDepartment: string;
    date: string;
    hours: number;
    otHours: number;
    status: string;
  }>;
}

export interface FcDashboardModel {
  packedOrders: number; packedQuantity: number; additionalItems: number; activePackers: number;
  mappedOrders: number; unassignedOrders: number;
  employees: FcEmployeeMetric[];
  daily: Array<{ date: string; packedOrders: number; packedQuantity: number }>;
  sellers: Array<{ sellerName: string; b2bOrders: number; b2bQuantity: number; b2cOrders: number; b2cQuantity: number; otherOrders: number; otherQuantity: number; totalOrders: number; totalQuantity: number }>;
  cycleTimes: Record<'a2p' | 'p2p' | 'o2p' | 'p2s' | 'o2s', { minutes: number | null; samples: number }>;
  transfers: FcTransferSummary;
}

export type FcChannelFilter = 'all' | 'b2c' | 'b2b';

export function buildFcDashboard(workspace: FcWorkspace, channelFilter: FcChannelFilter = 'all'): FcDashboardModel {
  const filteredSellers = channelFilter === 'all'
    ? workspace.sellers
    : workspace.sellers.filter(row => row.order_type === (channelFilter === 'b2c' ? 'B2C' : 'B2B'));
  const packedOrders = channelFilter === 'all'
    ? workspace.packers.reduce((sum, row) => sum + row.packed_orders, 0)
    : filteredSellers.reduce((sum, row) => sum + row.packed_orders, 0);
  const packedQuantity = channelFilter === 'all'
    ? workspace.packers.reduce((sum, row) => sum + row.packed_quantity, 0)
    : filteredSellers.reduce((sum, row) => sum + row.packed_quantity, 0);
  const mappingByLabel = new Map(workspace.mappings.map(row => [row.normalized_packer_label, row]));
  const employeeById = new Map(workspace.employees.map(row => [row.id, row]));
  const normalizePackerKey = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
  const employeeByLabel = new Map<string, (typeof workspace.employees)[number]>();
  workspace.employees.forEach(emp => {
    if (emp.full_name) employeeByLabel.set(normalizePackerKey(emp.full_name), emp);
    if (emp.employee_code) employeeByLabel.set(normalizePackerKey(emp.employee_code), emp);
  });
  const employeeGroups = new Map<string, { employeeId: string | null; name: string; labels: Set<string>; dates: Set<string>; orders: number; quantity: number }>();
  workspace.packers.forEach(row => {
    const directEmployee = employeeByLabel.get(row.normalized_packer_label);
    const mapping = mappingByLabel.get(row.normalized_packer_label);
    const employee = directEmployee ?? (mapping ? employeeById.get(mapping.employee_id) : undefined);
    const key = employee?.id ?? 'unassigned';
    const group = employeeGroups.get(key) ?? { employeeId: employee?.id ?? null, name: employee?.full_name ?? 'Unassigned', labels: new Set(), dates: new Set(), orders: 0, quantity: 0 };
    group.labels.add(row.packer_label); group.dates.add(row.work_date); group.orders += row.packed_orders; group.quantity += row.packed_quantity;
    employeeGroups.set(key, group);
  });
  const employees = [...employeeGroups.entries()].map(([key, row]) => ({
    key, employeeId: row.employeeId, employeeName: row.name, packerLabels: [...row.labels].sort(), activeDays: row.dates.size,
    packedOrders: row.orders, packedQuantity: row.quantity, additionalItems: row.quantity - row.orders,
    unitsPerOrder: row.orders ? row.quantity / row.orders : 0,
    ordersPerActiveDay: row.dates.size ? row.orders / row.dates.size : 0,
    shareOfOrders: packedOrders ? row.orders / packedOrders : 0,
  })).sort((a, b) => b.packedOrders - a.packedOrders);
  const dailyMap = new Map<string, { packedOrders: number; packedQuantity: number }>();
  if (channelFilter === 'all') {
    workspace.packers.forEach(row => { const value = dailyMap.get(row.work_date) ?? { packedOrders: 0, packedQuantity: 0 }; value.packedOrders += row.packed_orders; value.packedQuantity += row.packed_quantity; dailyMap.set(row.work_date, value); });
  } else {
    filteredSellers.forEach(row => { const value = dailyMap.get(row.work_date) ?? { packedOrders: 0, packedQuantity: 0 }; value.packedOrders += row.packed_orders; value.packedQuantity += row.packed_quantity; dailyMap.set(row.work_date, value); });
  }
  const sellerMap = new Map<string, FcDashboardModel['sellers'][number]>();
  filteredSellers.forEach(row => {
    const value = sellerMap.get(row.seller_name) ?? { sellerName: row.seller_name, b2bOrders: 0, b2bQuantity: 0, b2cOrders: 0, b2cQuantity: 0, otherOrders: 0, otherQuantity: 0, totalOrders: 0, totalQuantity: 0 };
    if (row.order_type === 'B2B') { value.b2bOrders += row.packed_orders; value.b2bQuantity += row.packed_quantity; }
    else if (row.order_type === 'B2C') { value.b2cOrders += row.packed_orders; value.b2cQuantity += row.packed_quantity; }
    else { value.otherOrders += row.packed_orders; value.otherQuantity += row.packed_quantity; }
    value.totalOrders += row.packed_orders; value.totalQuantity += row.packed_quantity; sellerMap.set(row.seller_name, value);
  });
  const cycle = (prefix: 'a2p' | 'p2p' | 'o2p' | 'p2s' | 'o2s') => {
    const samples = filteredSellers.reduce((sum, row) => sum + row[`${prefix}_samples`], 0);
    const minutes = filteredSellers.reduce((sum, row) => sum + row[`${prefix}_minutes`], 0);
    return { minutes: samples ? minutes / samples : null, samples };
  };
  const mappedOrders = employees.filter(row => row.employeeId).reduce((sum, row) => sum + row.packedOrders, 0);

  const rawTransfers = workspace.transfers ?? [];
  const fcDeptId = workspace.department.id;
  const isFcSource = (t: typeof rawTransfers[number]) =>
    t.from_department_id === fcDeptId || t.from_department?.name?.toUpperCase() === 'FC';
  const isFcTarget = (t: typeof rawTransfers[number]) =>
    t.to_department_id === fcDeptId || t.to_department?.name?.toUpperCase() === 'FC';

  const transferRecords = rawTransfers.filter(t => t.status !== 'cancelled').map(t => {
    const hours = Math.round((t.transferred_minutes / 60) * 100) / 100;
    const otHours = Math.round(((t.overtime_minutes || 0) / 60) * 100) / 100;
    return {
      id: t.id,
      employeeName: t.employee?.full_name || 'Transferred Employee',
      employeeCode: t.employee?.employee_code || '',
      fromDepartment: t.from_department?.name || 'FC',
      toDepartment: t.to_department?.name || 'Department',
      date: t.transfer_date,
      hours,
      otHours,
      status: t.status,
    };
  });

  const transfersOut = rawTransfers.filter(t => t.status !== 'cancelled' && isFcSource(t));
  const transfersIn = rawTransfers.filter(t => t.status !== 'cancelled' && isFcTarget(t));

  const transferSummary: FcTransferSummary = {
    transfersOutCount: new Set(transfersOut.map(t => t.employee_id)).size,
    transfersOutHours: Math.round(transfersOut.reduce((sum, t) => sum + t.transferred_minutes / 60, 0) * 100) / 100,
    transfersInCount: new Set(transfersIn.map(t => t.employee_id)).size,
    transfersInHours: Math.round(transfersIn.reduce((sum, t) => sum + t.transferred_minutes / 60, 0) * 100) / 100,
    records: transferRecords,
  };

  return {
    packedOrders, packedQuantity, additionalItems: packedQuantity - packedOrders,
    activePackers: new Set(workspace.packers.filter(row => row.normalized_packer_label !== 'unassigned').map(row => row.normalized_packer_label)).size,
    mappedOrders, unassignedOrders: packedOrders - mappedOrders,
    employees, daily: [...dailyMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, ...value })),
    sellers: [...sellerMap.values()].sort((a, b) => b.totalOrders - a.totalOrders),
    cycleTimes: { a2p: cycle('a2p'), p2p: cycle('p2p'), o2p: cycle('o2p'), p2s: cycle('p2s'), o2s: cycle('o2s') },
    transfers: transferSummary,
  };
}

export interface FcEmployeeOvertimeSummary {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  laborClass: 'dlp' | 'non_dlp';
  employmentSource: 'own' | '3pl';
  approvedOvertimeHours: number;
  otRate: number;
  approvedOvertimeCost: number;
  daysCount: number;
  source: 'overtime_record' | 'off_day_compensation' | 'transfer';
}

export interface FcOvertimeAllocation {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  laborClass: 'dlp' | 'non_dlp';
  employmentSource: 'own' | '3pl';
  regularHours: number;
  regularUnitsCapacity: number;
  hours: number;
  maxOtHours: number;
  totalShiftHours: number;
  hourlyCost: number;
  totalCost: number;
  status: 'active' | 'capped' | 'regular_only' | 'ineligible';
}

export interface FcClientVolumeSummary {
  clientName: string;
  inbound: number;
  outboundB2c: number;
  outboundB2b: number;
  returns: number;
  vas: number;
  totalThroughput: number;
  b2cUpt: number | null;
  b2bUpt: number | null;
}

export interface FcTransferredLaborRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  fromDepartmentName: string;
  toDepartmentName: string;
  date: string;
  regularHours: number;
  overtimeHours: number;
  totalHours: number;
  status: string;
  reason: string | null;
  role: 'incoming' | 'outgoing';
}

export interface FcManpowerDayModel {
  date: string; status: 'draft' | 'finalized';
  inbound: number; outbound: number; returns: number; vas: number; throughput: number;
  requiredDlp: number; absenteeismBuffer: number; totalRequiredDlp: number; actualDlp: number; staffingGap: number;
  ownDlp: number; contractDlp: number; presentDlp: number; absentDlp: number;
  availableHours: number; requiredLaborHours: number; availableLaborHours: number;
  transferredInHours: number; transferredOutHours: number;
  transferredInOtHours: number; transferredOutOtHours: number;
  transferredInCount: number; transferredOutCount: number;
  transferredOutWorkers: Array<{ employeeName: string; employeeCode: string; toDepartmentName: string; regularHours: number; overtimeHours: number }>;
  regularUnitsCapacity: number; unmetUnits: number;
  overtimeRecommendedHours: number; overtimeRecommendedCost: number; otRequiredPerPerson: number;
  overtimeCapacityHours: number; uncoveredHours: number; additional3pl: number;
  actualOvertimeHours: number; actualOvertimeCost: number; approvedOtEmployees: number;
  b2cUpt: number | null; b2bUpt: number | null; closingStorage: number;
}

export interface FcManpowerDashboardModel {
  daily: FcManpowerDayModel[];
  draftDates: string[];
  activities: Array<{ code: string; name: string; uom: 'hour' | 'day'; target: number; volume: number; laborHours: number; requiredDlp: number }>;
  clientBreakdown: FcClientVolumeSummary[];
  inbound: number; outboundB2c: number; outboundB2b: number; returns: number; vas: number; throughput: number;
  requiredDlp: number; absenteeismBuffer: number; totalRequiredDlp: number; actualDlp: number; staffingGap: number;
  ownDlp: number; contractDlp: number; totalPresentDlp: number; totalAbsentDlp: number;
  rosterOwnDlpCount: number; rosterContractDlpCount: number; rosterNonDlpCount: number;
  indirectToDirectRatio: number;
  eligibleDlpCount: number; scheduledDlpCount: number;
  requiredLaborHours: number; availableLaborHours: number;
  totalTransferredInHours: number; totalTransferredOutHours: number;
  totalTransferredInOtHours: number; totalTransferredOutOtHours: number;
  totalTransferredInCount: number; totalTransferredOutCount: number;
  transferredLabor: FcTransferredLaborRecord[];
  totalRegularUnitsCapacity: number; totalUnmetUnits: number;
  overtimeRecommendedHours: number; overtimeRecommendedCost: number; averageOtRequiredPerPerson: number;
  overtimeCapacityHours: number; uncoveredHours: number; peakAdditional3pl: number;
  actualOvertimeHours: number; actualOvertimeCost: number; overtimeCostSaved: number;
  totalApprovedOtEmployees: number;
  approvedOvertimeByEmployee: FcEmployeeOvertimeSummary[];
  overtimeAllocations: FcOvertimeAllocation[];
  b2cUpt: number | null; b2bUpt: number | null; closingStorage: number;
}

export function driverVolume(day: Pick<FcDailyManpowerProductivityRow, 'inbound_quantity' | 'return_rto_quantity' | 'return_cir_quantity' | 'outbound_b2c_quantity' | 'outbound_b2b_quantity' | 'vas_quantity' | 'gift_wrap_quantity' | 'other_activity_quantity'>, driver: FcActivityStandardRow['volume_driver']): number {
  if (driver === 'inbound') return day.inbound_quantity;
  if (driver === 'return_rto') return day.return_rto_quantity;
  if (driver === 'return_cir') return day.return_cir_quantity;
  if (driver === 'returns_total') return day.return_rto_quantity + day.return_cir_quantity;
  if (driver === 'outbound_b2c') return day.outbound_b2c_quantity;
  if (driver === 'outbound_b2b') return day.outbound_b2b_quantity;
  if (driver === 'vas') return day.vas_quantity;
  if (driver === 'gift_wrap') return day.gift_wrap_quantity;
  return day.other_activity_quantity;
}

function requiredFor(day: Pick<FcDailyManpowerProductivityRow, 'available_hours' | 'inbound_quantity' | 'return_rto_quantity' | 'return_cir_quantity' | 'outbound_b2c_quantity' | 'outbound_b2b_quantity' | 'vas_quantity' | 'gift_wrap_quantity' | 'other_activity_quantity'>, standard: FcActivityStandardRow): number {
  const capacity = standard.units_per_worker * (standard.target_uom === 'hour' ? day.available_hours : 1);
  return capacity > 0 ? driverVolume(day, standard.volume_driver) / capacity : 0;
}

function resolveFcEmpOtRate(
  setting: { employment_source?: string; overtime_hourly_cost?: number | null } | undefined,
  ownRate: number,
  threePlRate: number,
): number {
  if (setting?.overtime_hourly_cost != null && Number(setting.overtime_hourly_cost) > 0) {
    return Number(setting.overtime_hourly_cost);
  }
  const base = setting?.employment_source === '3pl' ? threePlRate : ownRate;
  return base > 0 ? base : (ownRate || threePlRate || 0);
}

function netScheduleHours(schedule: ResolvedScheduleRow | undefined, fallbackHours: number): number {
  if (!schedule || schedule.state !== 'working' || !schedule.start_time || !schedule.end_time) return fallbackHours;
  const [startHour, startMinute] = schedule.start_time.split(':').map(Number);
  const [endHour, endMinute] = schedule.end_time.split(':').map(Number);
  let minutes = endHour * 60 + endMinute - (startHour * 60 + startMinute);
  if (schedule.crosses_midnight || minutes <= 0) minutes += 24 * 60;
  return Math.max(0, minutes - (schedule.break_minutes ?? 0)) / 60;
}

function riyadhToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function resolveFcTransferSplit(
  t: EmployeeTransferItem,
  workspace: FcWorkspace,
  today: string,
): { regHours: number; otHours: number; totalHours: number } {
  const rawNetMin = (t.status === 'completed' || (t.transferred_minutes || 0) > 0)
    ? (t.transferred_minutes || 0)
    : (t.transfer_date === today && t.start_time ? calculateTransferDuration(t.start_time, null, t.break_minutes).netMinutes : 0);

  if (rawNetMin <= 0) return { regHours: 0, otHours: 0, totalHours: 0 };

  let otMin = 0;
  if ((t.overtime_minutes || 0) > 0) {
    otMin = Math.min(rawNetMin, t.overtime_minutes || 0);
  } else {
    const attendance = workspace.attendance ?? [];
    const overtimeRecords = workspace.overtimeRecords ?? [];
    const offDayComps = workspace.offDayCompensations ?? [];
    const { approvedMinutes, status } = getEffectiveApprovedOvertimeMinutes(
      t.employee_id,
      t.transfer_date,
      attendance,
      overtimeRecords,
    );
    const sched = workspace.schedules?.[t.employee_id]?.find(row => row.work_date === t.transfer_date);
    const schedHours = netScheduleHours(sched, workspace.settings?.standard_hours_per_day ?? 8);
    const workedHours = attendance
      .filter(a => a.employee_id === t.employee_id && a.attendance_date === t.transfer_date)
      .reduce((sum, a) => sum + (a.worked_minutes || 0) / 60, 0);
    const offDayOtMin = Math.round(getOffDayOvertimeHours(t.employee_id, t.transfer_date, offDayComps, schedHours, workedHours) * 60);
    const approvedOtMin = status === 'approved' ? approvedMinutes : 0;
    otMin = Math.min(rawNetMin, Math.max(approvedOtMin, offDayOtMin));
  }

  const regMin = Math.max(0, rawNetMin - otMin);
  return {
    regHours: regMin / 60,
    otHours: otMin / 60,
    totalHours: rawNetMin / 60,
  };
}

function scopeManpowerDay(day: FcDailyManpowerProductivityRow, channelFilter: FcChannelFilter): FcDailyManpowerProductivityRow {
  if (channelFilter === 'all') return day;
  if (channelFilter === 'b2c') {
    return {
      ...day,
      inbound_quantity: 0,
      return_rto_quantity: 0,
      return_cir_quantity: 0,
      outbound_b2b_quantity: 0,
      vas_quantity: 0,
      gift_wrap_quantity: 0,
      other_activity_quantity: 0,
      b2b_orders: 0,
    };
  }
  return {
    ...day,
    inbound_quantity: 0,
    return_rto_quantity: 0,
    return_cir_quantity: 0,
    outbound_b2c_quantity: 0,
    vas_quantity: 0,
    gift_wrap_quantity: 0,
    other_activity_quantity: 0,
    b2c_orders: 0,
  };
}

export function buildFcManpowerDashboard(workspace: FcWorkspace, channelFilter: FcChannelFilter = 'all'): FcManpowerDashboardModel {
  const standards = workspace.standards.filter(row => {
    if (!row.is_active) return false;
    if (channelFilter === 'b2c') return row.volume_driver === 'outbound_b2c';
    if (channelFilter === 'b2b') return row.volume_driver === 'outbound_b2b';
    return true;
  });
  const scopedDays = workspace.manpowerDays.map(d => scopeManpowerDay(d, channelFilter));
  const workforceByDate = new Map((workspace.workforceDays ?? []).map(day => [day.workDate, day]));
  const absencePercent = workspace.settings?.planned_absence_percent ?? 5;
  const maxOtPerDay = workspace.settings?.max_overtime_hours_per_day ?? 3;
  const ownOtRate = workspace.settings?.overtime_hourly_cost_own ?? 0;
  const threePlOtRate = workspace.settings?.overtime_hourly_cost_3pl ?? 0;
  const empSettingsList = workspace.employeeSettings ?? [];
  const empSettingMap = new Map(empSettingsList.map(row => [row.employee_id, row]));
  const empById = new Map((workspace.employees ?? []).map(emp => [emp.id, emp]));

  const rosterOwnDlpCount = empSettingsList.length > 0
    ? empSettingsList.filter(s => s.labor_class === 'dlp' && s.employment_source === 'own').length
    : (workspace.employees ?? []).filter(e => !/^3PL[-_ ]?/i.test(e.employee_code)).length;
  const rosterContractDlpCount = empSettingsList.length > 0
    ? empSettingsList.filter(s => s.labor_class === 'dlp' && s.employment_source === '3pl').length
    : (workspace.employees ?? []).filter(e => /^3PL[-_ ]?/i.test(e.employee_code)).length;
  const rosterNonDlpCount = empSettingsList.length > 0
    ? empSettingsList.filter(s => s.labor_class === 'non_dlp').length
    : Math.max(0, (workspace.employees ?? []).length - rosterOwnDlpCount - rosterContractDlpCount);
  const eligibleDlpCount = rosterOwnDlpCount + rosterContractDlpCount;

  const avgOtRate = eligibleDlpCount > 0
    ? (rosterOwnDlpCount * ownOtRate + rosterContractDlpCount * threePlOtRate) / eligibleDlpCount
    : (ownOtRate || threePlOtRate || 0);

  const overtimeByDateAndEmp = new Map<string, Map<string, { hours: number; source: FcEmployeeOvertimeSummary['source'] }>>();
  const addOtEntry = (date: string, empId: string, hours: number, source: FcEmployeeOvertimeSummary['source']) => {
    if (hours <= 0) return;
    if (!overtimeByDateAndEmp.has(date)) overtimeByDateAndEmp.set(date, new Map());
    const dayMap = overtimeByDateAndEmp.get(date)!;
    const prev = dayMap.get(empId);
    dayMap.set(empId, { hours: (prev?.hours ?? 0) + hours, source: prev?.source ?? source });
  };

  const attendance = workspace.attendance ?? [];
  const overtimeRecords = workspace.overtimeRecords ?? [];
  const offDayComps = workspace.offDayCompensations ?? [];
  const allDates = [...new Set(workspace.manpowerDays.map(d => d.work_date))];

  allDates.forEach(date => {
    (workspace.employees ?? []).forEach(emp => {
      if (!isEmployeeActiveOnDate(emp as EmployeeProfileRow, date)) return;
      const otRes = getEffectiveApprovedOvertimeMinutes(emp.id, date, attendance, overtimeRecords);
      if (otRes.effectiveMinutes > 0) {
        addOtEntry(date, emp.id, otRes.effectiveMinutes / 60, 'overtime_record');
      } else if (otRes.status !== 'rejected') {
        const sched = workspace.schedules?.[emp.id]?.find(row => row.work_date === date);
        const schedHours = netScheduleHours(sched, workspace.settings?.standard_hours_per_day ?? 8);
        const workedHours = attendance
          .filter(a => a.employee_id === emp.id && a.attendance_date === date)
          .reduce((sum, a) => sum + (a.worked_minutes || 0) / 60, 0);
        const offHrs = getOffDayOvertimeHours(emp.id, date, offDayComps, schedHours, workedHours);
        if (offHrs > 0) {
          addOtEntry(date, emp.id, offHrs, 'off_day_compensation');
        }
      }
    });
  });

  const fcDeptId = workspace.department?.id;
  const today = riyadhToday();
  const deductOtEntry = (date: string, empId: string, hours: number) => {
    if (hours <= 0) return;
    const dayMap = overtimeByDateAndEmp.get(date);
    if (!dayMap) return;
    const prev = dayMap.get(empId);
    if (!prev) return;
    const remaining = prev.hours - hours;
    if (remaining <= 0.001) {
      dayMap.delete(empId);
    } else {
      dayMap.set(empId, { ...prev, hours: remaining });
    }
  };

  type DayTransferInfo = {
    inHours: number;
    outHours: number;
    inOtHours: number;
    outOtHours: number;
    inEmpIds: Set<string>;
    outEmpIds: Set<string>;
    outWorkers: Array<{ employeeName: string; employeeCode: string; toDepartmentName: string; regularHours: number; overtimeHours: number }>;
  };
  const transferHoursByDate = new Map<string, DayTransferInfo>();
  const outRegByDateAndEmp = new Map<string, Map<string, number>>();
  const transferredLabor: FcTransferredLaborRecord[] = [];
  const totalInEmpIds = new Set<string>();
  const totalOutEmpIds = new Set<string>();

  (workspace.transfers ?? []).forEach(t => {
    if (t.status === 'cancelled') return;
    const isIntoFc = t.to_department_id === fcDeptId || t.to_department?.name?.toUpperCase() === 'FC';
    const isOutOfFc = t.from_department_id === fcDeptId || t.from_department?.name?.toUpperCase() === 'FC';
    if (!isIntoFc && !isOutOfFc) return;

    const split = resolveFcTransferSplit(t, workspace, today);
    const entry = transferHoursByDate.get(t.transfer_date) ?? {
      inHours: 0,
      outHours: 0,
      inOtHours: 0,
      outOtHours: 0,
      inEmpIds: new Set<string>(),
      outEmpIds: new Set<string>(),
      outWorkers: [],
    };

    const empProfile = empById.get(t.employee_id);
    const employeeName = t.employee?.full_name || empProfile?.full_name || 'Transferred Employee';
    const employeeCode = t.employee?.employee_code || empProfile?.employee_code || '';

    if (isIntoFc) {
      entry.inHours += split.regHours;
      entry.inOtHours += split.otHours;
      entry.inEmpIds.add(t.employee_id);
      totalInEmpIds.add(t.employee_id);
      if (split.otHours > 0) {
        addOtEntry(t.transfer_date, t.employee_id, split.otHours, 'transfer');
      }
    } else if (isOutOfFc) {
      entry.outHours += split.regHours;
      entry.outOtHours += split.otHours;
      entry.outEmpIds.add(t.employee_id);
      totalOutEmpIds.add(t.employee_id);
      entry.outWorkers.push({
        employeeName,
        employeeCode,
        toDepartmentName: t.to_department?.name || 'Department',
        regularHours: Math.round(split.regHours * 100) / 100,
        overtimeHours: Math.round(split.otHours * 100) / 100,
      });
      if (split.regHours > 0) {
        if (!outRegByDateAndEmp.has(t.transfer_date)) outRegByDateAndEmp.set(t.transfer_date, new Map());
        const empMap = outRegByDateAndEmp.get(t.transfer_date)!;
        empMap.set(t.employee_id, (empMap.get(t.employee_id) ?? 0) + split.regHours);
      }
      if (split.otHours > 0) {
        deductOtEntry(t.transfer_date, t.employee_id, split.otHours);
      }
    }
    transferHoursByDate.set(t.transfer_date, entry);

    transferredLabor.push({
      id: t.id,
      employeeId: t.employee_id,
      employeeName,
      employeeCode,
      fromDepartmentName: t.from_department?.name || 'FC',
      toDepartmentName: t.to_department?.name || 'Department',
      date: t.transfer_date,
      regularHours: Math.round(split.regHours * 100) / 100,
      overtimeHours: Math.round(split.otHours * 100) / 100,
      totalHours: Math.round(split.totalHours * 100) / 100,
      status: t.status,
      reason: t.reason,
      role: isIntoFc ? 'incoming' : 'outgoing',
    });
  });

  const draftDates = scopedDays
    .filter(day => day.status === 'draft')
    .map(day => day.work_date);
  const officialManpowerDays = scopedDays.filter(day => day.status !== 'draft');
  const effectiveManpowerDays = officialManpowerDays.length > 0
    ? officialManpowerDays
    : (scopedDays.length === 1 ? scopedDays : officialManpowerDays);

  const employeeRegularHoursMap = new Map<string, number>();
  const employeeRegularUnitsMap = new Map<string, number>();
  const employeeAllocationTotals = new Map<string, number>();
  const employeeScheduledDaysMap = new Map<string, number>();

  const daily: FcManpowerDayModel[] = effectiveManpowerDays.map(day => {
    const requiredDlp = standards.reduce((sum, standard) => sum + requiredFor(day, standard), 0);
    const absenteeismBuffer = requiredDlp * (absencePercent / 100);
    const totalRequiredDlp = requiredDlp + absenteeismBuffer;
    const workforce = workforceByDate.get(day.work_date);
    const ownDlp = workforce?.ownDlp ?? 0;
    const contractDlp = workforce?.contractDlp ?? 0;
    const actualDlp = ownDlp + contractDlp;
    const presentDlp = workforce?.presentDlp ?? 0;
    const absentDlp = workforce?.absentDlp ?? 0;
    const dayTransfers = transferHoursByDate.get(day.work_date) ?? {
      inHours: 0,
      outHours: 0,
      inOtHours: 0,
      outOtHours: 0,
      inEmpIds: new Set<string>(),
      outEmpIds: new Set<string>(),
      outWorkers: [],
    };
    const baseAvailableLaborHours = workforce?.availableLaborHours ?? 0;
    const availableLaborHours = Math.max(0, baseAvailableLaborHours + dayTransfers.inHours - dayTransfers.outHours);
    const requiredLaborHours = totalRequiredDlp * day.available_hours;

    const throughput = day.inbound_quantity + day.return_rto_quantity + day.return_cir_quantity +
      day.outbound_b2c_quantity + day.outbound_b2b_quantity + day.vas_quantity + day.gift_wrap_quantity + day.other_activity_quantity;

    const regularUnitsCapacity = requiredLaborHours > 0
      ? Math.round(throughput * Math.min(1, availableLaborHours / requiredLaborHours))
      : throughput;
    const unmetUnits = Math.max(0, throughput - regularUnitsCapacity);

    const activeDlpEmployees = (workspace.employees ?? []).filter(emp => {
      const setting = empSettingMap.get(emp.id);
      const isDlp = setting ? setting.labor_class === 'dlp' : !/manager|supervisor|security|housekeep|administrat|coordinator|team lead/i.test(emp.job_title ?? '');
      return isDlp && isEmployeeActiveOnDate(emp as EmployeeProfileRow, day.work_date);
    });
    const hasConfiguredDaySchedule = activeDlpEmployees.some(emp => {
      const sched = workspace.schedules?.[emp.id]?.find(row => row.work_date === day.work_date);
      return sched && sched.state !== 'unassigned';
    });
    const dayScheduledEmployees = activeDlpEmployees
      .map(emp => ({
        emp,
        sched: workspace.schedules?.[emp.id]?.find(row => row.work_date === day.work_date),
        setting: empSettingMap.get(emp.id),
      }))
      .filter(({ sched }) => !hasConfiguredDaySchedule || sched?.state === 'working');

    const dayOutRegMap = outRegByDateAndEmp.get(day.work_date);
    const empDayRegHours = dayScheduledEmployees.map(({ emp, sched, setting }) => {
      const baseReg = hasConfiguredDaySchedule ? netScheduleHours(sched, day.available_hours) : day.available_hours;
      const deducted = dayOutRegMap?.get(emp.id) ?? 0;
      return {
        id: emp.id,
        eligible: setting?.overtime_eligible ?? true,
        regHours: Math.max(0, baseReg - deducted),
      };
    });

    const shortageHours = Math.max(0, requiredLaborHours - availableLaborHours);
    const eligibleForOt = empDayRegHours.filter(item => item.eligible);
    const otEligibleDlp = empDayRegHours.length > 0 ? eligibleForOt.length : (actualDlp > 0 ? actualDlp : eligibleDlpCount);
    const overtimeCapacityHours = otEligibleDlp * maxOtPerDay;
    const overtimeRecommendedHours = Math.min(shortageHours, overtimeCapacityHours);
    const uncoveredHours = Math.max(0, shortageHours - overtimeRecommendedHours);
    const additional3pl = day.available_hours > 0 ? Math.ceil(uncoveredHours / day.available_hours) : 0;
    const otRequiredPerPerson = otEligibleDlp > 0 ? overtimeRecommendedHours / otEligibleDlp : 0;
    const overtimeRecommendedCost = overtimeRecommendedHours * avgOtRate;

    const totalDayRegHours = empDayRegHours.reduce((s, item) => s + item.regHours, 0);
    empDayRegHours.forEach(item => {
      employeeScheduledDaysMap.set(item.id, (employeeScheduledDaysMap.get(item.id) ?? 0) + 1);
      employeeRegularHoursMap.set(item.id, (employeeRegularHoursMap.get(item.id) ?? 0) + item.regHours);
      const unitShare = totalDayRegHours > 0 ? Math.round(regularUnitsCapacity * (item.regHours / totalDayRegHours)) : 0;
      employeeRegularUnitsMap.set(item.id, (employeeRegularUnitsMap.get(item.id) ?? 0) + unitShare);
    });

    if (overtimeRecommendedHours > 0 && eligibleForOt.length > 0 && maxOtPerDay > 0) {
      let remainingOt = overtimeRecommendedHours;
      let activeEligible = eligibleForOt.map(item => ({ id: item.id, assigned: 0 }));
      while (remainingOt > 0.001 && activeEligible.length > 0) {
        const share = remainingOt / activeEligible.length;
        const nextActive: typeof activeEligible = [];
        let assignedAny = false;
        for (const item of activeEligible) {
          const capLeft = maxOtPerDay - item.assigned;
          if (capLeft <= 0.001) continue;
          const add = Math.min(capLeft, share);
          item.assigned += add;
          remainingOt -= add;
          assignedAny = true;
          employeeAllocationTotals.set(item.id, (employeeAllocationTotals.get(item.id) ?? 0) + add);
          if (maxOtPerDay - item.assigned > 0.001) nextActive.push(item);
        }
        activeEligible = nextActive;
        if (!assignedAny) break;
      }
    }

    const dayOtMap = overtimeByDateAndEmp.get(day.work_date);
    let actualOvertimeHours = 0;
    let actualOvertimeCost = 0;
    if (dayOtMap) {
      dayOtMap.forEach((entry, empId) => {
        const rate = resolveFcEmpOtRate(empSettingMap.get(empId), ownOtRate, threePlOtRate);
        actualOvertimeHours += entry.hours;
        actualOvertimeCost += entry.hours * rate;
      });
    }

    return {
      date: day.work_date,
      status: day.status ?? 'finalized',
      inbound: day.inbound_quantity,
      outbound: day.outbound_b2c_quantity + day.outbound_b2b_quantity,
      returns: day.return_rto_quantity + day.return_cir_quantity,
      vas: day.vas_quantity,
      throughput,
      requiredDlp,
      absenteeismBuffer,
      totalRequiredDlp,
      actualDlp,
      staffingGap: actualDlp - totalRequiredDlp,
      ownDlp,
      contractDlp,
      presentDlp,
      absentDlp,
      availableHours: day.available_hours,
      requiredLaborHours,
      availableLaborHours,
      transferredInHours: dayTransfers.inHours,
      transferredOutHours: dayTransfers.outHours,
      transferredInOtHours: dayTransfers.inOtHours,
      transferredOutOtHours: dayTransfers.outOtHours,
      transferredInCount: dayTransfers.inEmpIds.size,
      transferredOutCount: dayTransfers.outEmpIds.size,
      transferredOutWorkers: dayTransfers.outWorkers,
      regularUnitsCapacity,
      unmetUnits,
      overtimeRecommendedHours,
      overtimeRecommendedCost,
      otRequiredPerPerson,
      overtimeCapacityHours,
      uncoveredHours,
      additional3pl,
      actualOvertimeHours,
      actualOvertimeCost,
      approvedOtEmployees: dayOtMap ? dayOtMap.size : 0,
      b2cUpt: day.b2c_orders > 0 ? day.outbound_b2c_quantity / day.b2c_orders : null,
      b2bUpt: day.b2b_orders > 0 ? day.outbound_b2b_quantity / day.b2b_orders : null,
      closingStorage: day.closing_storage_quantity,
    };
  });

  const activities = standards.map(standard => {
    const reqDlp = effectiveManpowerDays.reduce((sum, day) => sum + requiredFor(day, standard), 0);
    const laborHours = effectiveManpowerDays.reduce((sum, day) => sum + requiredFor(day, standard) * day.available_hours, 0);
    return {
      code: standard.activity_code,
      name: standard.activity_name,
      uom: standard.target_uom,
      target: standard.units_per_worker,
      volume: effectiveManpowerDays.reduce((sum, day) => sum + driverVolume(day, standard.volume_driver), 0),
      laborHours,
      requiredDlp: reqDlp,
    };
  });

  const empSummaryMap = new Map<string, FcEmployeeOvertimeSummary>();
  overtimeByDateAndEmp.forEach(dayMap => {
    dayMap.forEach((entry, empId) => {
      const emp = empById.get(empId);
      const setting = empSettingMap.get(empId);
      const rate = resolveFcEmpOtRate(setting, ownOtRate, threePlOtRate);
      const prev = empSummaryMap.get(empId);
      const addedHours = entry.hours;
      const addedCost = addedHours * rate;
      if (prev) {
        prev.approvedOvertimeHours += addedHours;
        prev.approvedOvertimeCost += addedCost;
        prev.daysCount += 1;
      } else {
        empSummaryMap.set(empId, {
          employeeId: empId,
          employeeName: emp?.full_name ?? 'FC Employee',
          employeeCode: emp?.employee_code ?? '',
          laborClass: setting?.labor_class === 'non_dlp' ? 'non_dlp' : 'dlp',
          employmentSource: (setting?.employment_source === '3pl' ? '3pl' : 'own'),
          approvedOvertimeHours: addedHours,
          otRate: rate,
          approvedOvertimeCost: addedCost,
          daysCount: 1,
          source: entry.source,
        });
      }
    });
  });

  const overtimeAllocations: FcOvertimeAllocation[] = [...employeeScheduledDaysMap.keys()].map(employeeId => {
    const emp = empById.get(employeeId);
    const setting = empSettingMap.get(employeeId);
    const hours = employeeAllocationTotals.get(employeeId) ?? 0;
    const regularHours = employeeRegularHoursMap.get(employeeId) ?? 0;
    const regularUnitsCapacity = employeeRegularUnitsMap.get(employeeId) ?? 0;
    const daysWorked = employeeScheduledDaysMap.get(employeeId) ?? 1;
    const maxPeriodCap = maxOtPerDay * daysWorked;
    const otRate = resolveFcEmpOtRate(setting, ownOtRate, threePlOtRate);
    const eligible = setting?.overtime_eligible ?? true;
    const status: FcOvertimeAllocation['status'] = !eligible
      ? 'ineligible'
      : hours >= maxPeriodCap && maxPeriodCap > 0
        ? 'capped'
        : hours > 0
          ? 'active'
          : 'regular_only';
    return {
      employeeId,
      employeeName: emp?.full_name ?? 'FC Employee',
      employeeCode: emp?.employee_code ?? '',
      laborClass: (setting?.labor_class === 'non_dlp' ? 'non_dlp' : 'dlp') as 'dlp' | 'non_dlp',
      employmentSource: (setting?.employment_source === '3pl' ? '3pl' : 'own') as 'own' | '3pl',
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

  const clientMap = new Map<string, {
    clientName: string; inbound: number; outboundB2c: number; outboundB2b: number;
    returns: number; vas: number; b2cOrders: number; b2bOrders: number;
  }>();
  (workspace.clientDailyVolumes ?? []).forEach(row => {
    const k = row.client_name.trim().toLowerCase();
    const cur = clientMap.get(k) ?? {
      clientName: row.client_name, inbound: 0, outboundB2c: 0, outboundB2b: 0,
      returns: 0, vas: 0, b2cOrders: 0, b2bOrders: 0,
    };
    cur.inbound += row.inbound_quantity;
    cur.outboundB2c += row.outbound_b2c_quantity;
    cur.outboundB2b += row.outbound_b2b_quantity;
    cur.returns += row.returns_quantity;
    cur.vas += row.vas_quantity;
    cur.b2cOrders += row.b2c_orders;
    cur.b2bOrders += row.b2b_orders;
    clientMap.set(k, cur);
  });
  const clientBreakdown: FcClientVolumeSummary[] = [...clientMap.values()].map(c => {
    const inbound = channelFilter === 'all' ? c.inbound : 0;
    const outboundB2c = channelFilter === 'b2b' ? 0 : c.outboundB2c;
    const outboundB2b = channelFilter === 'b2c' ? 0 : c.outboundB2b;
    const returns = channelFilter === 'all' ? c.returns : 0;
    const vas = channelFilter === 'all' ? c.vas : 0;
    return {
      clientName: c.clientName,
      inbound,
      outboundB2c,
      outboundB2b,
      returns,
      vas,
      totalThroughput: inbound + outboundB2c + outboundB2b + returns + vas,
      b2cUpt: outboundB2c > 0 && c.b2cOrders > 0 ? outboundB2c / c.b2cOrders : null,
      b2bUpt: outboundB2b > 0 && c.b2bOrders > 0 ? outboundB2b / c.b2bOrders : null,
    };
  }).filter(c => c.totalThroughput > 0).sort((a, b) => b.totalThroughput - a.totalThroughput);

  const sum = (field: keyof FcManpowerDayModel) => daily.reduce((total, day) => total + (typeof day[field] === 'number' ? day[field] as number : 0), 0);
  const b2cQuantity = effectiveManpowerDays.reduce((total, day) => total + day.outbound_b2c_quantity, 0);
  const b2bQuantity = effectiveManpowerDays.reduce((total, day) => total + day.outbound_b2b_quantity, 0);
  const b2cOrders = effectiveManpowerDays.reduce((total, day) => total + day.b2c_orders, 0);
  const b2bOrders = effectiveManpowerDays.reduce((total, day) => total + day.b2b_orders, 0);
  const totalRequiredDlp = sum('totalRequiredDlp');
  const actualDlp = sum('actualDlp');
  const overtimeRecommendedHours = sum('overtimeRecommendedHours');
  const overtimeRecommendedCost = sum('overtimeRecommendedCost');
  const actualOvertimeHours = sum('actualOvertimeHours');
  const actualOvertimeCost = sum('actualOvertimeCost');
  const scheduledDlpCount = daily.length > 0 ? Math.round(actualDlp / daily.length) : eligibleDlpCount;
  const otDenominator = scheduledDlpCount || eligibleDlpCount;

  return {
    daily,
    draftDates,
    activities,
    clientBreakdown,
    inbound: sum('inbound'),
    outboundB2c: b2cQuantity,
    outboundB2b: b2bQuantity,
    returns: sum('returns'),
    vas: sum('vas'),
    throughput: sum('throughput'),
    requiredDlp: sum('requiredDlp'),
    absenteeismBuffer: sum('absenteeismBuffer'),
    totalRequiredDlp,
    actualDlp,
    staffingGap: actualDlp - totalRequiredDlp,
    ownDlp: sum('ownDlp'),
    contractDlp: sum('contractDlp'),
    totalPresentDlp: sum('presentDlp'),
    totalAbsentDlp: sum('absentDlp'),
    rosterOwnDlpCount,
    rosterContractDlpCount,
    rosterNonDlpCount,
    indirectToDirectRatio: eligibleDlpCount > 0 ? rosterNonDlpCount / eligibleDlpCount : 0,
    eligibleDlpCount,
    scheduledDlpCount,
    requiredLaborHours: sum('requiredLaborHours'),
    availableLaborHours: sum('availableLaborHours'),
    totalTransferredInHours: sum('transferredInHours'),
    totalTransferredOutHours: sum('transferredOutHours'),
    totalTransferredInOtHours: sum('transferredInOtHours'),
    totalTransferredOutOtHours: sum('transferredOutOtHours'),
    totalTransferredInCount: totalInEmpIds.size,
    totalTransferredOutCount: totalOutEmpIds.size,
    transferredLabor,
    totalRegularUnitsCapacity: sum('regularUnitsCapacity'),
    totalUnmetUnits: sum('unmetUnits'),
    overtimeRecommendedHours,
    overtimeRecommendedCost,
    averageOtRequiredPerPerson: otDenominator > 0 ? overtimeRecommendedHours / otDenominator : 0,
    overtimeCapacityHours: sum('overtimeCapacityHours'),
    uncoveredHours: sum('uncoveredHours'),
    peakAdditional3pl: Math.max(...daily.map(d => d.additional3pl), 0),
    actualOvertimeHours,
    actualOvertimeCost,
    overtimeCostSaved: Math.max(0, overtimeRecommendedCost - actualOvertimeCost),
    totalApprovedOtEmployees: empSummaryMap.size,
    approvedOvertimeByEmployee: [...empSummaryMap.values()].sort((a, b) => b.approvedOvertimeHours - a.approvedOvertimeHours),
    overtimeAllocations,
    b2cUpt: b2cOrders ? b2cQuantity / b2cOrders : null,
    b2bUpt: b2bOrders ? b2bQuantity / b2bOrders : null,
    closingStorage: daily.at(-1)?.closingStorage ?? 0,
  };
}

export interface FcDayPreviewModel {
  totalThroughput: number;
  regularUnitsCapacity: number;
  unmetUnits: number;
  regularCapacityHours: number;
  requiredHours: number;
  requiredEmployees: number;
  scheduledDlp: number;
  overtimeHours: number;
  overtimeCost: number;
  otRequiredPerPerson: number;
  additional3pl: number;
  activities: Array<{ code: string; name: string; volume: number; target: number; uom: 'hour' | 'day'; laborHours: number; requiredDlp: number }>;
}

export function buildFcDayPreview(
  workspace: FcWorkspace,
  workDate: string,
  day: Partial<FcDailyManpowerProductivityRow>,
): FcDayPreviewModel {
  const standards = workspace.standards.filter(row => row.is_active);
  const availHours = Number(day.available_hours ?? workspace.settings?.standard_hours_per_day ?? 8);
  const absencePct = workspace.settings?.planned_absence_percent ?? 5;
  const maxOt = workspace.settings?.max_overtime_hours_per_day ?? 3;
  const ownRate = workspace.settings?.overtime_hourly_cost_own ?? 0;
  const threePlRate = workspace.settings?.overtime_hourly_cost_3pl ?? 0;

  const inputDay = {
    available_hours: availHours,
    inbound_quantity: Number(day.inbound_quantity ?? 0),
    return_rto_quantity: Number(day.return_rto_quantity ?? 0),
    return_cir_quantity: Number(day.return_cir_quantity ?? 0),
    outbound_b2c_quantity: Number(day.outbound_b2c_quantity ?? 0),
    outbound_b2b_quantity: Number(day.outbound_b2b_quantity ?? 0),
    vas_quantity: Number(day.vas_quantity ?? 0),
    gift_wrap_quantity: Number(day.gift_wrap_quantity ?? 0),
    other_activity_quantity: Number(day.other_activity_quantity ?? 0),
  };

  const totalThroughput = inputDay.inbound_quantity + inputDay.return_rto_quantity + inputDay.return_cir_quantity +
    inputDay.outbound_b2c_quantity + inputDay.outbound_b2b_quantity + inputDay.vas_quantity + inputDay.gift_wrap_quantity + inputDay.other_activity_quantity;

  const activities = standards.map(standard => {
    const reqDlp = requiredFor(inputDay, standard);
    return {
      code: standard.activity_code,
      name: standard.activity_name,
      volume: driverVolume(inputDay, standard.volume_driver),
      target: standard.units_per_worker,
      uom: standard.target_uom,
      laborHours: reqDlp * availHours,
      requiredDlp: reqDlp,
    };
  });

  const baseDlp = activities.reduce((sum, a) => sum + a.requiredDlp, 0);
  const requiredEmployees = baseDlp * (1 + absencePct / 100);
  const requiredHours = requiredEmployees * availHours;

  const wf = (workspace.workforceDays ?? []).find(w => w.workDate === workDate);
  const fcDeptId = workspace.department?.id;
  const today = riyadhToday();
  let transfersInHours = 0;
  let transfersOutHours = 0;
  (workspace.transfers ?? []).forEach(t => {
    if (t.status === 'cancelled' || t.transfer_date !== workDate) return;
    const isIntoFc = t.to_department_id === fcDeptId || t.to_department?.name?.toUpperCase() === 'FC';
    const isOutOfFc = t.from_department_id === fcDeptId || t.from_department?.name?.toUpperCase() === 'FC';
    if (!isIntoFc && !isOutOfFc) return;
    const split = resolveFcTransferSplit(t, workspace, today);
    if (isIntoFc) transfersInHours += split.regHours;
    else if (isOutOfFc) transfersOutHours += split.regHours;
  });

  const activeDlpCount = (workspace.employees ?? []).filter(emp => {
    const s = (workspace.employeeSettings ?? []).find(item => item.employee_id === emp.id);
    const isDlp = s ? s.labor_class === 'dlp' : !/manager|supervisor|security|housekeep|administrat|coordinator|team lead/i.test(emp.job_title ?? '');
    return isDlp && isEmployeeActiveOnDate(emp as EmployeeProfileRow, workDate);
  }).length;
  const scheduledDlp = wf ? wf.ownDlp + wf.contractDlp : activeDlpCount;
  const baseRegularHours = wf ? wf.availableLaborHours : scheduledDlp * availHours;
  const regularCapacityHours = Math.max(0, baseRegularHours + transfersInHours - transfersOutHours);

  const regularUnitsCapacity = requiredHours > 0
    ? Math.round(totalThroughput * Math.min(1, regularCapacityHours / requiredHours))
    : totalThroughput;
  const unmetUnits = Math.max(0, totalThroughput - regularUnitsCapacity);

  const shortageHours = Math.max(0, requiredHours - regularCapacityHours);
  const overtimeCapacityHours = scheduledDlp * maxOt;
  const overtimeHours = Math.min(shortageHours, overtimeCapacityHours);
  const uncoveredHours = Math.max(0, shortageHours - overtimeHours);
  const additional3pl = availHours > 0 ? Math.ceil(uncoveredHours / availHours) : 0;
  const otRequiredPerPerson = scheduledDlp > 0 ? overtimeHours / scheduledDlp : 0;
  const ownCount = wf ? wf.ownDlp : activeDlpCount;
  const threePlCount = wf ? wf.contractDlp : 0;
  const avgRate = (ownCount + threePlCount) > 0
    ? (ownCount * ownRate + threePlCount * threePlRate) / (ownCount + threePlCount)
    : (ownRate || threePlRate || 0);
  const overtimeCost = overtimeHours * avgRate;

  return {
    totalThroughput,
    regularUnitsCapacity,
    unmetUnits,
    regularCapacityHours,
    requiredHours,
    requiredEmployees,
    scheduledDlp,
    overtimeHours,
    overtimeCost,
    otRequiredPerPerson,
    additional3pl,
    activities,
  };
}
