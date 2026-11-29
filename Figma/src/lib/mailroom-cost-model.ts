import type {
  EmployeeCompensationRow,
  EmployeeProfileRow,
  MailroomConsumableBillingBasis,
  MailroomConsumableRow,
} from '../types/database.ts';
import { isEmployeeActiveOnDate } from './employee-status.ts';

export interface MailroomConsumableCostItem {
  id: string;
  code: string;
  name: string;
  unitCost: number;
  billingBasis: MailroomConsumableBillingBasis;
  quantity: number;
  totalCost: number;
}

export function getEmployeeDailySalary(
  employee: EmployeeProfileRow,
  workDate: string,
  compensations: EmployeeCompensationRow[],
  monthBasisDays: number,
): number {
  if (!isEmployeeActiveOnDate(employee, workDate)) return 0;
  const matching = compensations
    .filter(c => c.employee_id === employee.id && c.effective_from <= workDate && (!c.effective_to || c.effective_to >= workDate))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  const comp = matching[0];
  if (!comp) return 0;
  return Number(comp.monthly_base_salary) / Math.max(1, monthBasisDays);
}

export function computeDayCostBreakdown(params: {
  workDate: string;
  isFinalized: boolean;
  dayProcessed: number;
  actualOvertimeCost: number;
  employees: EmployeeProfileRow[];
  compensations: EmployeeCompensationRow[];
  monthBasisDays: number;
  activeConsumables: MailroomConsumableRow[];
  getExplicitQuantity: (consumableId: string) => number | undefined;
}): {
  salaryCost: number;
  consumablesCost: number;
  totalOperatingCost: number;
  costPerShipment: number;
  consumableQuantities: Map<string, number>;
} {
  const consumableQuantities = new Map<string, number>();
  const salaryCost = params.isFinalized
    ? params.employees.reduce((sum, employee) => (
      sum + getEmployeeDailySalary(employee, params.workDate, params.compensations, params.monthBasisDays)
    ), 0)
    : 0;

  let consumablesCost = 0;
  if (params.isFinalized) {
    params.activeConsumables.forEach(item => {
      const explicitQty = params.getExplicitQuantity(item.id);
      const quantity = item.billing_basis === 'per_shipment'
        ? (explicitQty != null ? explicitQty : params.dayProcessed)
        : (explicitQty ?? 0);
      if (quantity > 0) {
        consumablesCost += quantity * Number(item.unit_cost);
        consumableQuantities.set(item.id, quantity);
      }
    });
  }

  const totalOperatingCost = salaryCost + params.actualOvertimeCost + consumablesCost;
  const costPerShipment = params.dayProcessed > 0 ? totalOperatingCost / params.dayProcessed : 0;

  return {
    salaryCost,
    consumablesCost,
    totalOperatingCost,
    costPerShipment,
    consumableQuantities,
  };
}
