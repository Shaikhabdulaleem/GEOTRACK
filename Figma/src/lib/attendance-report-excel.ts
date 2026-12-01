import ExcelJS from 'exceljs';

export interface AttendanceRawRow {
  employee_id: string;
  employee_code: string;
  employee_name: string;
  department: string;
  site: string;
  attendance_date: string;
  check_in: string;
  check_out: string;
  status: string;
  source: string;
  geofence_validated: boolean | string;
}

export interface AttendanceReportWorkbookInput {
  fromDate: string;
  toDate: string;
  rawRows: AttendanceRawRow[];
  approvedOvertimeMinutesByEmployee: Record<string, number>;
}

const PRESENT_STATUSES = new Set([
  'present',
  'late',
  'missing_check_in',
  'missing_check_out',
  'outside_geofence',
]);

function enumerateDates(fromDate: string, toDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return dates;
  }
  const cur = new Date(start);
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

function toColumnLetter(colNumber: number): string {
  let col = colNumber;
  let letter = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
}

function formatOtHours(minutes: number): string {
  const hours = Math.round((minutes / 60) * 100) / 100;
  return `${hours} Hours`;
}

export async function buildAttendanceReportWorkbook(
  input: AttendanceReportWorkbookInput
): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GeoTrack';
  workbook.created = new Date();

  const reportSheet = workbook.addWorksheet('Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const rawSheet = workbook.addWorksheet('Raw Data', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  // Collect employees present in the attendance records (or with OT), and track present dates per employee
  const employeeMeta = new Map<string, { id: string; name: string; presentDates: Set<string> }>();

  for (const row of input.rawRows) {
    let entry = employeeMeta.get(row.employee_id);
    if (!entry) {
      entry = {
        id: row.employee_id,
        name: row.employee_name || 'Unknown',
        presentDates: new Set<string>(),
      };
      employeeMeta.set(row.employee_id, entry);
    }
    if (PRESENT_STATUSES.has(row.status)) {
      entry.presentDates.add(row.attendance_date);
    }
  }

  // Sort employees by total present days descending, then name ascending
  const employees = Array.from(employeeMeta.values()).sort((a, b) => {
    const diff = b.presentDates.size - a.presentDates.size;
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });

  // Build date list from fromDate..toDate (plus any out-of-range record dates if present)
  const dateSet = new Set(enumerateDates(input.fromDate, input.toDate));
  for (const row of input.rawRows) {
    if (row.attendance_date) dateSet.add(row.attendance_date);
  }
  const dates = Array.from(dateSet).sort();

  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF156082' },
  };
  const headerFont: Partial<ExcelJS.Font> = {
    bold: true,
    color: { argb: 'FFFFFFFF' },
    size: 11,
  };
  const boldFont: Partial<ExcelJS.Font> = {
    bold: true,
    size: 11,
  };
  const thinBorderColor = { argb: 'FFCBD5E1' };
  const totalBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF0F172A' } },
    bottom: { style: 'thin', color: { argb: 'FF0F172A' } },
  };

  // --- Sheet 1: Report ---
  const headers = ['Row Labels', ...employees.map(e => e.name), 'Grand Total'];
  const headerRow = reportSheet.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell, colNumber) => {
    cell.fill = headerFill;
    cell.font = headerFont;
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 1 ? 'left' : 'center',
    };
    cell.border = {
      bottom: { style: 'thin', color: thinBorderColor },
    };
  });

  const firstDataRow = 2;
  const lastEmpColLetter = employees.length > 0 ? toColumnLetter(1 + employees.length) : 'B';
  const grandTotalColIdx = 2 + employees.length;
  const grandTotalColLetter = toColumnLetter(grandTotalColIdx);

  dates.forEach((dateStr, idx) => {
    const rowIdx = firstDataRow + idx;
    const utcDate = new Date(`${dateStr}T00:00:00Z`);
    const rowValues: (Date | number | null | { formula: string; result: number })[] = [utcDate];
    let rowSum = 0;

    for (const emp of employees) {
      if (emp.presentDates.has(dateStr)) {
        rowValues.push(1);
        rowSum += 1;
      } else {
        rowValues.push(null);
      }
    }

    if (employees.length > 0) {
      rowValues.push({
        formula: `SUM(B${rowIdx}:${lastEmpColLetter}${rowIdx})`,
        result: rowSum,
      });
    } else {
      rowValues.push(0);
    }

    const dataRow = reportSheet.addRow(rowValues);
    const dateCell = dataRow.getCell(1);
    dateCell.numFmt = 'dddd, mmmm d, yyyy';
    dateCell.alignment = { vertical: 'middle', horizontal: 'left' };

    for (let c = 2; c <= grandTotalColIdx; c++) {
      dataRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'center' };
    }
  });

  const lastDataRow = firstDataRow + dates.length - 1;

  // Grand Total Row
  const grandTotalRowValues: (string | number | { formula: string; result: number })[] = ['Grand Total'];
  let totalAllDays = 0;
  employees.forEach((emp, idx) => {
    const colLetter = toColumnLetter(2 + idx);
    const empDays = dates.reduce((sum, d) => sum + (emp.presentDates.has(d) ? 1 : 0), 0);
    totalAllDays += empDays;
    if (dates.length > 0) {
      grandTotalRowValues.push({
        formula: `SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
        result: empDays,
      });
    } else {
      grandTotalRowValues.push(0);
    }
  });
  if (dates.length > 0) {
    grandTotalRowValues.push({
      formula: `SUM(${grandTotalColLetter}${firstDataRow}:${grandTotalColLetter}${lastDataRow})`,
      result: totalAllDays,
    });
  } else {
    grandTotalRowValues.push(0);
  }

  const grandTotalRow = reportSheet.addRow(grandTotalRowValues);
  grandTotalRow.height = 20;
  grandTotalRow.eachCell((cell, colNumber) => {
    cell.font = boldFont;
    cell.border = totalBorder;
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 1 ? 'center' : 'center',
    };
  });

  // OT hours Row
  const otRowValues: string[] = ['OT hours'];
  let totalOtMinutes = 0;
  for (const emp of employees) {
    const mins = input.approvedOvertimeMinutesByEmployee[emp.id] ?? 0;
    totalOtMinutes += mins;
    otRowValues.push(formatOtHours(mins));
  }
  otRowValues.push(formatOtHours(totalOtMinutes));

  const otRow = reportSheet.addRow(otRowValues);
  otRow.height = 20;
  otRow.eachCell(cell => {
    cell.font = boldFont;
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FF0F172A' } },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  // Column widths for Report sheet
  reportSheet.getColumn(1).width = 30;
  employees.forEach((emp, idx) => {
    reportSheet.getColumn(2 + idx).width = Math.max(16, emp.name.length + 5);
  });
  reportSheet.getColumn(grandTotalColIdx).width = 15;

  // --- Sheet 2: Raw Data ---
  const rawHeaders = [
    'Employee Code',
    'Employee Name',
    'Department',
    'Site',
    'Attendance Date',
    'Check In',
    'Check Out',
    'Status',
    'Source',
    'Geofence Validated',
  ];
  const rawHeaderRow = rawSheet.addRow(rawHeaders);
  rawHeaderRow.height = 24;
  rawHeaderRow.eachCell(cell => {
    cell.fill = headerFill;
    cell.font = headerFont;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  for (const row of input.rawRows) {
    rawSheet.addRow([
      row.employee_code,
      row.employee_name,
      row.department,
      row.site,
      row.attendance_date,
      row.check_in,
      row.check_out,
      row.status,
      row.source,
      row.geofence_validated,
    ]);
  }

  rawHeaders.forEach((header, idx) => {
    const col = rawSheet.getColumn(idx + 1);
    let maxLen = header.length;
    col.eachCell({ includeEmpty: false }, cell => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(40, Math.max(14, maxLen + 4));
  });

  return workbook;
}
