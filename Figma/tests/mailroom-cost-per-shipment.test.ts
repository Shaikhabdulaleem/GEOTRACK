import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeDayCostBreakdown,
  getEmployeeDailySalary,
} from '../src/lib/mailroom-cost-model.ts';
import type {
  EmployeeCompensationRow,
  EmployeeProfileRow,
  MailroomConsumableRow,
} from '../src/types/database.ts';

const baseEmployee = {
  id: 'emp-1',
  organization_id: 'org-1',
  employee_code: 'MR-001',
  full_name: 'Ali Hassan',
  branch_id: 'br-1',
  department_id: 'dept-1',
  job_title: 'Mailroom Operator',
  employment_status: 'active',
  joining_date: '2026-01-01',
  status_effective_date: '2026-01-01',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as EmployeeProfileRow;

const baseCompensations: EmployeeCompensationRow[] = [
  {
    id: 'comp-1',
    organization_id: 'org-1',
    employee_id: 'emp-1',
    monthly_base_salary: 3000,
    currency_code: 'SAR',
    effective_from: '2026-01-01',
    effective_to: '2026-11-15',
    notes: null,
    created_by: null,
    updated_by: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'comp-2',
    organization_id: 'org-1',
    employee_id: 'emp-1',
    monthly_base_salary: 3600,
    currency_code: 'SAR',
    effective_from: '2026-11-16',
    effective_to: null,
    notes: null,
    created_by: null,
    updated_by: null,
    created_at: '2026-11-16T00:00:00Z',
    updated_at: '2026-11-16T00:00:00Z',
  },
];

const consumables: MailroomConsumableRow[] = [
  {
    id: 'c-xs',
    organization_id: 'org-1',
    branch_id: 'br-1',
    code: 'COURIER_BAG_XS',
    name: 'Courier bag – extra small',
    unit_cost: 0.05,
    billing_basis: 'manual_qty',
    status: 'active',
    sort_order: 1,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c-sm',
    organization_id: 'org-1',
    branch_id: 'br-1',
    code: 'COURIER_BAG_SM',
    name: 'Courier bag – small',
    unit_cost: 0.08,
    billing_basis: 'manual_qty',
    status: 'active',
    sort_order: 2,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c-md',
    organization_id: 'org-1',
    branch_id: 'br-1',
    code: 'COURIER_BAG_MD',
    name: 'Courier bag – medium',
    unit_cost: 0.14,
    billing_basis: 'manual_qty',
    status: 'active',
    sort_order: 3,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c-lg',
    organization_id: 'org-1',
    branch_id: 'br-1',
    code: 'COURIER_BAG_LG',
    name: 'Courier bag – large',
    unit_cost: 0.31,
    billing_basis: 'manual_qty',
    status: 'active',
    sort_order: 4,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c-lbl',
    organization_id: 'org-1',
    branch_id: 'br-1',
    code: 'ZEBRA_LABEL_ROLL',
    name: 'Zebra label roll (per shipment)',
    unit_cost: 0.012,
    billing_basis: 'per_shipment',
    status: 'active',
    sort_order: 5,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  },
];

test('getEmployeeDailySalary respects active dates and mid-month compensation changes', () => {
  assert.equal(getEmployeeDailySalary(baseEmployee, '2026-11-10', baseCompensations, 30), 100);
  assert.equal(getEmployeeDailySalary(baseEmployee, '2026-11-20', baseCompensations, 30), 120);

  const inactiveEmp = { ...baseEmployee, employment_status: 'inactive' as const, status_effective_date: '2026-11-05' };
  assert.equal(getEmployeeDailySalary(inactiveEmp, '2026-11-10', baseCompensations, 30), 0);
});

test('computeDayCostBreakdown combines Salaries + OT + Consumables per shipment', () => {
  const explicit = new Map<string, number>([
    ['c-xs', 40],
    ['c-md', 60],
  ]);

  const result = computeDayCostBreakdown({
    workDate: '2026-11-10',
    isFinalized: true,
    dayProcessed: 100,
    actualOvertimeCost: 50,
    employees: [baseEmployee],
    compensations: baseCompensations,
    monthBasisDays: 30,
    activeConsumables: consumables,
    getExplicitQuantity: id => explicit.get(id),
  });

  // Salaries: 3000 / 30 = 100
  assert.equal(result.salaryCost, 100);
  // Consumables: (40 * 0.05) + (60 * 0.14) + (100 * 0.012 auto) = 2 + 8.4 + 1.2 = 11.6
  assert.ok(Math.abs(result.consumablesCost - 11.6) < 1e-6);
  // Total: 100 + 50 + 11.6 = 161.6 across 100 processed shipments => 1.616
  assert.ok(Math.abs(result.totalOperatingCost - 161.6) < 1e-6);
  assert.ok(Math.abs(result.costPerShipment - 1.616) < 1e-6);
});

test('computeDayCostBreakdown returns 0 costPerShipment when processed shipments are 0', () => {
  const result = computeDayCostBreakdown({
    workDate: '2026-11-10',
    isFinalized: true,
    dayProcessed: 0,
    actualOvertimeCost: 25,
    employees: [baseEmployee],
    compensations: baseCompensations,
    monthBasisDays: 30,
    activeConsumables: consumables,
    getExplicitQuantity: () => undefined,
  });

  assert.equal(result.costPerShipment, 0);
  assert.equal(result.consumablesCost, 0);
});
