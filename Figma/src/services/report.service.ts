import ExcelJS from 'exceljs';
import { getSupabaseClient } from '../lib/supabase';
import { buildAttendanceReportWorkbook, type AttendanceRawRow } from '../lib/attendance-report-excel';
import { shiftService } from './shift.service';

export interface ReportFilters {
  fromDate: string;
  toDate: string;
  branchId?: string;
  departmentId?: string;
  departmentIds?: string[];
  shiftId?: string;
  managerId?: string;
  employeeId?: string;
}

export type ReportFormat = 'CSV' | 'Excel' | 'PDF';

/**
 * Converts a JSON array of objects to a CSV string.
 */
function jsonToCsv(items: any[]): string {
  if (!items || items.length === 0) return '';
  const headers = Object.keys(items[0]);
  const rows = items.map(item => 
    headers.map(header => {
      const val = item[header];
      if (val === null || val === undefined) return '""';
      // Escape quotes
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    }).join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

/**
 * Triggers a browser download of the given content.
 */
function downloadFile(content: BlobPart, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

export const reportService = {
  /**
   * Generates and downloads the requested report.
   * Utilizes the database efficiently by filtering at the query level.
   */
  async generateReport(organizationId: string, reportId: string, filters: ReportFilters, format: ReportFormat) {
    const client = getSupabaseClient();
    
    // Step 1: Pre-resolve valid employee IDs based on HR filters (Manager, Dept, Site)
    // This allows us to efficiently query the transactional tables (attendance, etc) 
    // without loading the entire DB.
    let empQuery = client
      .from('employee_profiles')
      .select('id, full_name, employee_code, department:departments(name), branch:branches(name)')
      .eq('organization_id', organizationId);
      
    if (filters.branchId) empQuery = empQuery.eq('branch_id', filters.branchId);
    if (filters.departmentId) {
      empQuery = empQuery.eq('department_id', filters.departmentId);
    } else if (filters.departmentIds && filters.departmentIds.length > 0) {
      empQuery = empQuery.in('department_id', filters.departmentIds);
    }
    if (filters.managerId) empQuery = empQuery.eq('manager_user_id', filters.managerId);
    if (filters.employeeId) empQuery = empQuery.eq('id', filters.employeeId);
    
    const { data: empsData, error: empErr } = await empQuery;
    if (empErr) throw empErr;
    
    const emps = (empsData as any[]) || [];
    if (!emps || emps.length === 0) {
      throw new Error('No employees matched the selected filters.');
    }
    
    const empIds = emps.map(e => e.id);
    const empMap = new Map(emps.map(e => [e.id, e]));

    // Helper to merge employee details into a record
    const enrich = (record: any) => {
      const e = empMap.get(record.employee_id) as any;
      return {
        'Employee Code': e?.employee_code || '',
        'Employee Name': e?.full_name || 'Unknown',
        'Department': Array.isArray(e?.department) ? e.department[0]?.name : e?.department?.name || '',
        'Site': Array.isArray(e?.branch) ? e.branch[0]?.name : e?.branch?.name || '',
        ...record
      };
    };

    let reportData: any[] = [];
    const batchSize = 100;
    const queryBatched = async <T,>(runBatch: (batchIds: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
      const rows: T[] = [];
      for (let i = 0; i < empIds.length; i += batchSize) {
        const { data, error } = await runBatch(empIds.slice(i, i + batchSize));
        if (error) throw error;
        if (data) rows.push(...data);
      }
      return rows;
    };
    
    // Build efficient queries based on the requested report type
    switch (reportId) {
      case 'attendance_report':
      case 'employee_attendance_history': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_records')
          .select('id, employee_id, attendance_date, check_in_at, check_out_at, status, source, geofence_validated')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds)
          .order('attendance_date', { ascending: false }));

        if (reportId === 'attendance_report' && format === 'Excel') {
          if (data.length === 0) {
            throw new Error('No data found for the selected filters.');
          }
          const attendanceIds = data.map(r => r.id).filter(Boolean) as string[];
          const approvedOvertimeMinutesByEmployee: Record<string, number> = {};
          for (let i = 0; i < attendanceIds.length; i += batchSize) {
            const { data: otData, error: otErr } = await client
              .from('overtime_records')
              .select('employee_id, approved_minutes, status')
              .eq('organization_id', organizationId)
              .eq('status', 'approved')
              .in('attendance_record_id', attendanceIds.slice(i, i + batchSize));
            if (otErr) throw otErr;
            for (const ot of (otData as any[]) || []) {
              approvedOvertimeMinutesByEmployee[ot.employee_id] =
                (approvedOvertimeMinutesByEmployee[ot.employee_id] ?? 0) + (ot.approved_minutes ?? 0);
            }
          }

          const rawRows: AttendanceRawRow[] = data.map(r => {
            const e = empMap.get(r.employee_id) as any;
            return {
              employee_id: r.employee_id,
              employee_code: e?.employee_code || '',
              employee_name: e?.full_name || 'Unknown',
              department: Array.isArray(e?.department) ? e.department[0]?.name : e?.department?.name || '',
              site: Array.isArray(e?.branch) ? e.branch[0]?.name : e?.branch?.name || '',
              attendance_date: r.attendance_date,
              check_in: r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString() : '',
              check_out: r.check_out_at ? new Date(r.check_out_at).toLocaleTimeString() : '',
              status: r.status || '',
              source: r.source || '',
              geofence_validated: r.geofence_validated ?? '',
            };
          });

          const workbook = await buildAttendanceReportWorkbook({
            fromDate: filters.fromDate,
            toDate: filters.toDate,
            rawRows,
            approvedOvertimeMinutesByEmployee,
          });
          const buffer = await workbook.xlsx.writeBuffer();
          const filename = `${reportId}_${filters.fromDate}_${filters.toDate}`;
          downloadFile(
            buffer,
            `${filename}.xlsx`,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
          return;
        }
          
        reportData = data.map(r => {
          const { id: _id, ...rest } = r;
          const base = enrich(rest);
          delete base.employee_id;
          return {
            ...base,
            'Check In': r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString() : '',
            'Check Out': r.check_out_at ? new Date(r.check_out_at).toLocaleTimeString() : '',
          };
        });
        break;
      }
      
      case 'late_attendance': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_records')
          .select('employee_id, attendance_date, check_in_at, late_minutes')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds)
          .gt('late_minutes', 0)
          .order('late_minutes', { ascending: false }));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return {
            ...base,
            'Late Minutes': r.late_minutes,
            'Check In': r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString() : '',
          };
        });
        break;
      }
      
      case 'absence': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_records')
          .select('employee_id, attendance_date, status')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds)
          .eq('status', 'absent'));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return base;
        });
        break;
      }
      
      case 'missing_attendance': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_records')
          .select('employee_id, attendance_date, status, missing_minutes')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds)
          .in('status', ['missing_check_in', 'missing_check_out']));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return base;
        });
        break;
      }
      
      case 'employee_working_hours': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_records')
          .select('employee_id, attendance_date, worked_minutes')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds)
          .gt('worked_minutes', 0));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return {
            ...base,
            'Worked Hours': (r.worked_minutes / 60).toFixed(2),
            'Worked Minutes': r.worked_minutes,
          };
        });
        break;
      }
      
      case 'overtime_report': {
        const attendanceRows = await queryBatched<{ id: string; attendance_date: string }>(batchIds => client
          .from('attendance_records')
          .select('id, attendance_date')
          .eq('organization_id', organizationId)
          .gte('attendance_date', filters.fromDate)
          .lte('attendance_date', filters.toDate)
          .in('employee_id', batchIds));

        const attDateMap = new Map(attendanceRows.map(a => [a.id, a.attendance_date]));
        const attIds = attendanceRows.map(a => a.id);
        const otRows: any[] = [];
        for (let i = 0; i < attIds.length; i += batchSize) {
          const { data, error } = await client
            .from('overtime_records')
            .select('employee_id, attendance_record_id, requested_minutes, approved_minutes, status, reason')
            .eq('organization_id', organizationId)
            .in('attendance_record_id', attIds.slice(i, i + batchSize));
          if (error) throw error;
          if (data) otRows.push(...data);
        }

        reportData = otRows.map(r => {
          const base = enrich({
            employee_id: r.employee_id,
            work_date: attDateMap.get(r.attendance_record_id) ?? '',
            requested_minutes: r.requested_minutes,
            approved_minutes: r.approved_minutes,
            status: r.status,
            reason: r.reason,
          });
          delete base.employee_id;
          return base;
        });
        break;
      }
      
      case 'productivity_report': {
        const data = await queryBatched<any>(batchIds => client
          .from('productivity_records')
          .select('employee_id, work_date, metric_code, target_units, actual_units, productivity_percent, productive_hours')
          .eq('organization_id', organizationId)
          .gte('work_date', filters.fromDate)
          .lte('work_date', filters.toDate)
          .in('employee_id', batchIds));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return base;
        });
        break;
      }
      
      case 'geofence_exceptions': {
        const data = await queryBatched<any>(batchIds => client
          .from('attendance_events')
          .select('employee_id, event_at, event_type, inside_geofence, distance_meters, source')
          .eq('organization_id', organizationId)
          .gte('event_at', `${filters.fromDate}T00:00:00+03:00`)
          .lte('event_at', `${filters.toDate}T23:59:59.999+03:00`)
          .in('employee_id', batchIds)
          .eq('inside_geofence', false));
          
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return {
            ...base,
            'Event Time': new Date(r.event_at).toLocaleString(),
            'Distance (m)': typeof r.distance_meters === 'number' ? Math.round(r.distance_meters) : 'Unknown'
          };
        });
        break;
      }
      
      case 'shift_report': {
        const data = (await Promise.all(empIds.map(async employeeId =>
          (await shiftService.resolveSchedule(employeeId, filters.fromDate, filters.toDate)).map(row => ({ ...row, employee_id: employeeId }))
        ))).flat();
        reportData = data.map(r => {
          const base = enrich(r);
          delete base.employee_id;
          return {
            ...base,
            'Shift Name': r.shift_name || r.state,
            'Schedule Source': r.source,
          };
        });
        break;
      }

      default:
        throw new Error('Unsupported report type: ' + reportId);
    }
    
    if (reportData.length === 0) {
      throw new Error('No data found for the selected filters.');
    }

    const filename = `${reportId}_${filters.fromDate}_${filters.toDate}`;

    if (format === 'CSV') {
      const csvStr = jsonToCsv(reportData);
      const bom = '\uFEFF';
      downloadFile(bom + csvStr, `${filename}.csv`, 'text/csv;charset=utf-8;');
    } else if (format === 'Excel') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Report', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      const headers = Object.keys(reportData[0]);
      const headerRow = sheet.addRow(headers);
      headerRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF156082' } };
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      });
      for (const row of reportData) {
        sheet.addRow(headers.map(h => row[h] ?? ''));
      }
      headers.forEach((h, idx) => {
        const col = sheet.getColumn(idx + 1);
        let maxLen = h.length;
        col.eachCell({ includeEmpty: false }, cell => {
          const len = String(cell.value ?? '').length;
          if (len > maxLen) maxLen = len;
        });
        col.width = Math.min(40, Math.max(14, maxLen + 4));
      });
      const buffer = await workbook.xlsx.writeBuffer();
      downloadFile(
        buffer,
        `${filename}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    } else if (format === 'PDF') {
      // PDF export framework stub (could use jsPDF or backend PDF generation)
      throw new Error('PDF export is structurally supported but requires a PDF rendering library.');
    }
  }
};
