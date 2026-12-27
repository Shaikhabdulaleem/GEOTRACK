package com.geotrack.mobile.presentation.schedule

import com.geotrack.mobile.domain.model.DailySchedule
import com.geotrack.mobile.domain.model.TodayScheduleState

/**
 * Lay a month's days out into Sunday-first weeks for a calendar grid.
 *
 * Returns a list of 7-element rows (Sun..Sat). Cells before the 1st of the month and
 * after the last day are `null` (blank). Robust to gaps: any missing date within the
 * month maps to `null`. Pure — no Compose — so it is JVM-unit-testable.
 */
fun buildCalendarWeeks(days: List<DailySchedule>): List<List<DailySchedule?>> {
    if (days.isEmpty()) return emptyList()

    val monthFirst = days.minOf { it.date }.withDayOfMonth(1)
    val byDate = days.associateBy { it.date }

    // Java DayOfWeek: MONDAY=1 .. SUNDAY=7. Sunday-first column index = value % 7.
    val leadingBlanks = monthFirst.dayOfWeek.value % 7

    val cells = buildList<DailySchedule?> {
        repeat(leadingBlanks) { add(null) }
        for (day in 1..monthFirst.lengthOfMonth()) {
            add(byDate[monthFirst.withDayOfMonth(day)])
        }
        while (size % 7 != 0) add(null) // trailing blanks to complete the last week
    }
    return cells.chunked(7)
}

/** True when the day is a worked night shift (crosses midnight). */
fun isNightShift(day: DailySchedule): Boolean =
    day.state == TodayScheduleState.WORKING_DAY && day.crossesMidnight
