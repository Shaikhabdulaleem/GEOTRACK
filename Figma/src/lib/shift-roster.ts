// Pure roster logic — no network/React/Supabase, so it is unit-testable in isolation.

/** One cell the shuffle will write. `null` shift_id with status 'off' = a rest/off day. */
export interface ShuffleCell {
  employee_id: string;
  work_date: string;
  shift_id: string | null;
  status: 'scheduled' | 'off';
}

/**
 * Build a conflict-free Morning/Night roster for one week by ROTATING each employee
 * off their most-recent shift: whoever was on Night flips to Day (Morning) and whoever
 * was on Day flips to Night. Employees with no known prior shift are split evenly at
 * random (kept ≤1 apart).
 *
 * Most employees keep a SINGLE shift for the whole week (plus their one weekly off), so an
 * intra-week Night→Morning transition is impossible by construction. The exception is a
 * Night→Day rotator who worked Night on the day right before this week with no rest gap
 * (`changeoverRest`): to avoid a Night→Morning back-to-back WITHOUT adding a second off, they
 * stay on Night up to their weekly off, rest on it, then start Day after it. If they have no
 * weekly off this week, they instead get a single changeover OFF on their first working day.
 * Either way every employee gets exactly one off. Pure & deterministic when `random` is set.
 */
export function buildShuffleRoster(input: {
  employeeIds: string[];
  /** 7 ISO dates, Sunday..Saturday. */
  weekDates: string[];
  /** empId → weekly-off weekdays, dow 0=Sun..6=Sat (same convention as the grid). */
  weeklyOffs: Record<string, number[]>;
  /** `${empId}_${date}` cells currently leave/cancelled — never overwritten. */
  leaveKeys: Set<string>;
  morningShiftId: string;
  nightShiftId: string;
  /** Were on Night most recently → rotate to Day (Morning). */
  priorNight: Set<string>;
  /** Were on Day most recently → rotate to Night. */
  priorDay: Set<string>;
  /** Night→Day rotators who need a changeover rest on their first working day. */
  changeoverRest: Set<string>;
  random?: () => number;
}): ShuffleCell[] {
  const rng = input.random ?? Math.random;

  // 1. Rotation: flip each employee off their most-recent shift.
  const assignedShift = new Map<string, string>();
  for (const id of input.employeeIds) {
    if (input.priorNight.has(id)) assignedShift.set(id, input.morningShiftId);
    else if (input.priorDay.has(id)) assignedShift.set(id, input.nightShiftId);
  }

  // 2. Unknowns (no prior shift to rotate from): split evenly at random.
  const unknown = input.employeeIds.filter(id => !assignedShift.has(id));
  for (let i = unknown.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [unknown[i], unknown[j]] = [unknown[j], unknown[i]];
  }
  const morningCount = Math.ceil(unknown.length / 2); // odd → one extra on Morning
  unknown.forEach((id, i) => assignedShift.set(id, i < morningCount ? input.morningShiftId : input.nightShiftId));

  // 3. Expand to per-day cells.
  const cells: ShuffleCell[] = [];
  for (const employee_id of input.employeeIds) {
    const shiftId = assignedShift.get(employee_id)!;
    const offs = input.weeklyOffs[employee_id] ?? [];
    const dow = (date: string) => new Date(date + 'T00:00:00').getDay();
    const isLeave = (date: string) => input.leaveKeys.has(`${employee_id}_${date}`);
    const isWeeklyOff = (date: string) => offs.includes(dow(date));

    // Changeover rotator (Night→Day, no rest gap): stay on Night until the weekly off,
    // rest on it, then Day after — reusing the existing off so no second off is added. If
    // there is no weekly off this week, fall back to one changeover OFF on the first day.
    const isChangeover = input.changeoverRest.has(employee_id);
    const offDate = isChangeover
      ? input.weekDates.find(d => !isLeave(d) && isWeeklyOff(d))
      : undefined;
    const fallbackRest = isChangeover && !offDate
      ? input.weekDates.find(d => !isLeave(d) && !isWeeklyOff(d))
      : undefined;

    for (const work_date of input.weekDates) {
      if (isLeave(work_date)) continue; // preserve leave
      let cell: ShuffleCell;
      if (isWeeklyOff(work_date) || work_date === fallbackRest) {
        cell = { employee_id, work_date, shift_id: null, status: 'off' };
      } else if (offDate && work_date < offDate) {
        // Before the changeover rest day → keep them on Night.
        cell = { employee_id, work_date, shift_id: input.nightShiftId, status: 'scheduled' };
      } else {
        cell = { employee_id, work_date, shift_id: shiftId, status: 'scheduled' };
      }
      cells.push(cell);
    }
  }
  return cells;
}
