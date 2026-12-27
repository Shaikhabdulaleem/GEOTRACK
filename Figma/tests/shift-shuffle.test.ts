import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShuffleRoster, type ShuffleCell } from '../src/lib/shift-roster.ts';

// A Sunday..Saturday week (2026-12-20 is a Sunday).
const WEEK = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
const MORNING = 'shift-morning';
const NIGHT = 'shift-night';

/** empId → the single shift id used by its scheduled cells (undefined if no scheduled day). */
function shiftByEmployee(cells: ShuffleCell[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const c of cells) {
    if (c.status === 'scheduled' && !m.has(c.employee_id)) m.set(c.employee_id, c.shift_id);
  }
  return m;
}

function run(employeeIds: string[], over: Partial<Parameters<typeof buildShuffleRoster>[0]> = {}) {
  return buildShuffleRoster({
    employeeIds,
    weekDates: WEEK,
    weeklyOffs: {},
    leaveKeys: new Set(),
    morningShiftId: MORNING,
    nightShiftId: NIGHT,
    priorNight: new Set(),
    priorDay: new Set(),
    changeoverRest: new Set(),
    random: () => 0, // deterministic
    ...over,
  });
}

test('rotation: someone on Night last week flips to Day (Morning)', () => {
  const by = shiftByEmployee(run(['a'], { priorNight: new Set(['a']) }));
  assert.equal(by.get('a'), MORNING);
});

test('rotation: someone on Day last week flips to Night', () => {
  const by = shiftByEmployee(run(['a'], { priorDay: new Set(['a']) }));
  assert.equal(by.get('a'), NIGHT);
});

test('unknown employees (no prior week) split evenly: 4 → 2/2, 5 → 3/2', () => {
  const four = shiftByEmployee(run(['a', 'b', 'c', 'd']));
  assert.equal([...four.values()].filter(s => s === MORNING).length, 2);
  assert.equal([...four.values()].filter(s => s === NIGHT).length, 2);
  const five = shiftByEmployee(run(['a', 'b', 'c', 'd', 'e']));
  const m = [...five.values()].filter(s => s === MORNING).length;
  const n = [...five.values()].filter(s => s === NIGHT).length;
  assert.equal(m, 3);
  assert.equal(n, 2);
  assert.equal(Math.abs(m - n), 1);
});

test('weekly-off day emits an off cell; leave cells are preserved', () => {
  const offDow = new Date(WEEK[5] + 'T00:00:00').getDay();
  const cells = run(['a'], { priorDay: new Set(['a']), weeklyOffs: { a: [offDow] }, leaveKeys: new Set([`a_${WEEK[2]}`]) });
  const offCell = cells.find(c => c.work_date === WEEK[5]);
  assert.equal(offCell?.status, 'off');
  assert.equal(offCell?.shift_id, null);
  assert.equal(cells.some(c => c.work_date === WEEK[2]), false); // leave untouched
  // Remaining 5 days scheduled on Night.
  assert.equal(cells.filter(c => c.status === 'scheduled' && c.shift_id === NIGHT).length, 5);
});

test('safety: every employee keeps ONE shift all week (no intra-week Night→Morning)', () => {
  const cells = run(['a', 'b', 'c', 'd'], { priorNight: new Set(['a', 'b']), priorDay: new Set(['c', 'd']) });
  const perEmp = new Map<string, Set<string | null>>();
  for (const c of cells) {
    if (c.status !== 'scheduled') continue;
    (perEmp.get(c.employee_id) ?? perEmp.set(c.employee_id, new Set()).get(c.employee_id)!).add(c.shift_id);
  }
  for (const [emp, shifts] of perEmp) assert.equal(shifts.size, 1, `${emp} must use a single shift`);
});

test('changeover with a weekly off: Night until the off, then Day, exactly one off (Alal case)', () => {
  const offDow = new Date(WEEK[1] + 'T00:00:00').getDay(); // Monday off
  const cells = run(['a'], { priorNight: new Set(['a']), changeoverRest: new Set(['a']), weeklyOffs: { a: [offDow] } });
  const byDate = new Map(cells.map(c => [c.work_date, c]));
  assert.equal(byDate.get(WEEK[0])?.shift_id, NIGHT, 'Sunday stays on Night');
  assert.equal(byDate.get(WEEK[1])?.status, 'off', 'Monday is their one weekly off');
  for (const d of WEEK.slice(2)) assert.equal(byDate.get(d)?.shift_id, MORNING, `${d} is Day after the off`);
  assert.equal(cells.filter(c => c.status === 'off').length, 1, 'exactly one off in the week');
});

test('changeover with no weekly off: single changeover off on day 1, then Day', () => {
  const cells = run(['a'], { priorNight: new Set(['a']), changeoverRest: new Set(['a']) });
  assert.equal(cells.find(c => c.work_date === WEEK[0])?.status, 'off', 'day 1 is the single changeover off');
  assert.equal(cells.filter(c => c.status === 'off').length, 1, 'exactly one off');
  assert.equal(cells.some(c => c.shift_id === NIGHT), false, 'no night (no gap needed, rested day 1)');
  assert.equal(cells.filter(c => c.shift_id === MORNING).length, WEEK.length - 1);
});
