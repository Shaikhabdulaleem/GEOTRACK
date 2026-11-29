export interface OperationalOutputMetric {
  work_date: string;
  labor_date?: string;
  shipment_count: number;
}

export interface OperationalLaborAllocation {
  laborDate: string;
  share: number;
  outputUnits: number;
}

export function buildOperationalLaborAllocations(
  metrics: OperationalOutputMetric[],
  workDates: string[],
): Record<string, OperationalLaborAllocation[]> {
  const requested = new Set(workDates);
  const outputByWorkLaborDate = new Map<string, number>();
  const outputByLaborDate = new Map<string, number>();

  metrics.forEach(metric => {
    if (!requested.has(metric.work_date)) return;
    const laborDate = metric.labor_date ?? metric.work_date;
    const output = Math.max(0, Number(metric.shipment_count) || 0);
    const pairKey = `${metric.work_date}:${laborDate}`;
    outputByWorkLaborDate.set(pairKey, (outputByWorkLaborDate.get(pairKey) ?? 0) + output);
    outputByLaborDate.set(laborDate, (outputByLaborDate.get(laborDate) ?? 0) + output);
  });

  return Object.fromEntries(workDates.map(workDate => {
    const allocations = [...outputByWorkLaborDate.entries()]
      .filter(([key]) => key.startsWith(`${workDate}:`))
      .map(([key, outputUnits]) => {
        const laborDate = key.slice(workDate.length + 1);
        const laborOutput = outputByLaborDate.get(laborDate) ?? outputUnits;
        return { laborDate, share: laborOutput > 0 ? outputUnits / laborOutput : 0, outputUnits };
      })
      .filter(item => item.share > 0);
    return [workDate, allocations.length > 0
      ? allocations
      : [{ laborDate: workDate, share: 1, outputUnits: 0 }]];
  }));
}

export function allocateLaborValue(
  allocations: OperationalLaborAllocation[],
  valueForLaborDate: (laborDate: string) => number,
): number {
  return allocations.reduce(
    (total, allocation) => total + valueForLaborDate(allocation.laborDate) * allocation.share,
    0,
  );
}
