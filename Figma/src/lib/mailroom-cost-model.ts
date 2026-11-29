import type {
  EmployeeCompensationRow,
  EmployeeProfileRow,
  MailroomClientRow,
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

export interface MailroomClientCostSummary {
  clientId: string;
  clientName: string;
  processed: number;
  bagName: string | null;
  bagUnitCost: number;
  labelUnitCost: number;
  bagCost: number;
  labelCost: number;
  consumablesCost: number;
  allocatedLaborCost: number;
  totalCost: number;
  consumablesPerShipment: number;
  costPerShipment: number;
}

export interface DayClientProcessedInput {
  clientId: string;
  processed: number;
  defaultConsumableId?: string | null;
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
  clientProcessed?: DayClientProcessedInput[];
}): {
  salaryCost: number;
  consumablesCost: number;
  totalOperatingCost: number;
  costPerShipment: number;
  consumableQuantities: Map<string, number>;
} {
  const consumableQuantities = new Map<string, number>();
  const consumableById = new Map(params.activeConsumables.map(item => [item.id, item]));

  const salaryCost = params.isFinalized
    ? params.employees.reduce((sum, employee) => (
      sum + getEmployeeDailySalary(employee, params.workDate, params.compensations, params.monthBasisDays)
    ), 0)
    : 0;

  let consumablesCost = 0;
  if (params.isFinalized) {
    // 1. Client-assigned bag quantities (processed count * client's assigned bag)
    const clientBagTotals = new Map<string, number>();
    (params.clientProcessed ?? []).forEach(entry => {
      if (entry.processed <= 0 || !entry.defaultConsumableId) return;
      const item = consumableById.get(entry.defaultConsumableId);
      if (!item || item.billing_basis !== 'manual_qty') return;
      clientBagTotals.set(item.id, (clientBagTotals.get(item.id) ?? 0) + entry.processed);
    });

    params.activeConsumables.forEach(item => {
      const explicitQty = params.getExplicitQuantity(item.id);
      let quantity = 0;
      if (item.billing_basis === 'per_shipment') {
        quantity = explicitQty != null ? explicitQty : params.dayProcessed;
      } else {
        const clientQty = clientBagTotals.get(item.id) ?? 0;
        quantity = explicitQty != null && explicitQty > 0 ? explicitQty : clientQty;
      }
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

export function buildClientCostBreakdown(params: {
  clients: MailroomClientRow[];
  processedByClientId: Map<string, number>;
  activeConsumables: MailroomConsumableRow[];
  totalLaborCost: number;
  totalProcessed: number;
}): MailroomClientCostSummary[] {
  const consumableById = new Map(params.activeConsumables.map(item => [item.id, item]));
  const perShipmentLabelCost = params.activeConsumables
    .filter(item => item.billing_basis === 'per_shipment')
    .reduce((sum, item) => sum + Number(item.unit_cost), 0);

  return params.clients
    .filter(client => client.status === 'active')
    .map(client => {
      const processed = params.processedByClientId.get(client.id) ?? 0;
      const bag = client.default_consumable_id ? consumableById.get(client.default_consumable_id) : undefined;
      const bagUnitCost = bag && bag.billing_basis === 'manual_qty' ? Number(bag.unit_cost) : 0;
      const bagCost = processed * bagUnitCost;
      const labelCost = processed * perShipmentLabelCost;
      const consumablesCost = bagCost + labelCost;
      const allocatedLaborCost = params.totalProcessed > 0
        ? params.totalLaborCost * (processed / params.totalProcessed)
        : 0;
      const totalCost = allocatedLaborCost + consumablesCost;
      return {
        clientId: client.id,
        clientName: client.name,
        processed,
        bagName: bag ? bag.name : null,
        bagUnitCost,
        labelUnitCost: perShipmentLabelCost,
        bagCost,
        labelCost,
        consumablesCost,
        allocatedLaborCost,
        totalCost,
        consumablesPerShipment: processed > 0 ? consumablesCost / processed : 0,
        costPerShipment: processed > 0 ? totalCost / processed : 0,
      };
    });
}
