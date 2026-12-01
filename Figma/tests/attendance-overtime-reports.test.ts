import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { buildAttendanceReportWorkbook } from '../src/lib/attendance-report-excel.ts';

test('buildAttendanceReportWorkbook creates Report and Raw Data sheets matching pivot layout', async () => {
  const workbook = await buildAttendanceReportWorkbook({
    fromDate: '2026-11-01',
    toDate: '2026-11-03',
    rawRows: [
      {
        employee_id: 'emp-1',
        employee_code: 'E001',
        employee_name: 'Tarek',
        department: 'Operations',
        site: 'Main',
        attendance_date: '2026-11-01',
        check_in: '08:00:00',
        check_out: '17:00:00',
        status: 'present',
        source: 'automatic_geofence',
        geofence_validated: true,
      },
      {
        employee_id: 'emp-1',
        employee_code: 'E001',
        employee_name: 'Tarek',
        department: 'Operations',
        site: 'Main',
        attendance_date: '2026-11-02',
        check_in: '08:05:00',
        check_out: '17:00:00',
        status: 'late',
        source: 'automatic_geofence',
        geofence_validated: true,
      },
      {
        employee_id: 'emp-1',
        employee_code: 'E001',
        employee_name: 'Tarek',
        department: 'Operations',
        site: 'Main',
        attendance_date: '2026-11-03',
        check_in: '',
        check_out: '',
        status: 'absent',
        source: 'admin',
        geofence_validated: false,
      },
      {
        employee_id: 'emp-2',
        employee_code: 'E002',
        employee_name: 'Likhon',
        department: 'Operations',
        site: 'Main',
        attendance_date: '2026-11-01',
        check_in: '08:00:00',
        check_out: '17:00:00',
        status: 'present',
        source: 'automatic_geofence',
        geofence_validated: true,
      },
    ],
    approvedOvertimeMinutesByEmployee: {
      'emp-1': 720, // 12 hours
      'emp-2': 360, // 6 hours
    },
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(buffer);

  assert.deepEqual(
    parsed.worksheets.map(s => s.name),
    ['Report', 'Raw Data']
  );

  const report = parsed.getWorksheet('Report')!;
  // Header row
  assert.equal(report.getRow(1).getCell(1).value, 'Row Labels');
  assert.equal(report.getRow(1).getCell(2).value, 'Tarek');
  assert.equal(report.getRow(1).getCell(3).value, 'Likhon');
  assert.equal(report.getRow(1).getCell(4).value, 'Grand Total');

  // Row 2: 2026-11-01 -> Tarek=1, Likhon=1, Grand Total=2
  assert.equal(report.getRow(2).getCell(1).numFmt, 'dddd, mmmm d, yyyy');
  assert.equal(report.getRow(2).getCell(2).value, 1);
  assert.equal(report.getRow(2).getCell(3).value, 1);
  assert.deepEqual(report.getRow(2).getCell(4).value, { formula: 'SUM(B2:C2)', result: 2 });

  // Row 3: 2026-11-02 -> Tarek=1 (late), Likhon=blank, Grand Total=1
  assert.equal(report.getRow(3).getCell(2).value, 1);
  assert.equal(report.getRow(3).getCell(3).value, null);
  assert.deepEqual(report.getRow(3).getCell(4).value, { formula: 'SUM(B3:C3)', result: 1 });

  // Row 4: 2026-11-03 -> Tarek=blank (absent), Likhon=blank, Grand Total=0
  assert.equal(report.getRow(4).getCell(2).value, null);
  assert.equal(report.getRow(4).getCell(3).value, null);
  assert.equal((report.getRow(4).getCell(4).value as { formula: string }).formula, 'SUM(B4:C4)');
  assert.equal((report.getRow(4).getCell(4).value as { result?: number }).result ?? 0, 0);

  // Row 5: Grand Total -> 2, 1, 3
  assert.equal(report.getRow(5).getCell(1).value, 'Grand Total');
  assert.deepEqual(report.getRow(5).getCell(2).value, { formula: 'SUM(B2:B4)', result: 2 });
  assert.deepEqual(report.getRow(5).getCell(3).value, { formula: 'SUM(C2:C4)', result: 1 });
  assert.deepEqual(report.getRow(5).getCell(4).value, { formula: 'SUM(D2:D4)', result: 3 });

  // Row 6: OT hours -> 12 Hours, 6 Hours, 18 Hours
  assert.equal(report.getRow(6).getCell(1).value, 'OT hours');
  assert.equal(report.getRow(6).getCell(2).value, '12 Hours');
  assert.equal(report.getRow(6).getCell(3).value, '6 Hours');
  assert.equal(report.getRow(6).getCell(4).value, '18 Hours');

  const raw = parsed.getWorksheet('Raw Data')!;
  assert.equal(raw.getRow(1).getCell(1).value, 'Employee Code');
  assert.equal(raw.rowCount, 5); // 1 header + 4 raw rows
});

test('report.service.ts does not query non-existent overtime_records.work_date', async () => {
  const src = await readFile(new URL('../src/services/report.service.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.from\('overtime_records'\)[^;]*work_date/);
  assert.match(src, /\.from\('overtime_records'\)[^;]*attendance_record_id/);
});
