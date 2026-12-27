package com.geotrack.mobile.presentation.schedule

import com.geotrack.mobile.domain.model.DailySchedule
import com.geotrack.mobile.domain.model.TodayScheduleState
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarLayoutTest {

    private fun day(date: LocalDate, state: TodayScheduleState = TodayScheduleState.WORKING_DAY, night: Boolean = false) =
        DailySchedule(date = date, state = state, crossesMidnight = night)

    private fun fullMonth(year: Int, month: Int): List<DailySchedule> {
        val first = LocalDate.of(year, month, 1)
        return (0 until first.lengthOfMonth()).map { day(first.plusDays(it.toLong())) }
    }

    @Test
    fun `empty input yields empty list`() {
        assertEquals(emptyList<List<DailySchedule?>>(), buildCalendarWeeks(emptyList()))
    }

    @Test
    fun `december 2026 pads 2 leading nulls (1st is a Tuesday)`() {
        // Dec 1 2026 is a Tuesday -> Sunday-first index 2, so 2 leading blanks.
        val weeks = buildCalendarWeeks(fullMonth(2026, 12))
        assertNull(weeks.first()[0])
        assertNull(weeks.first()[1])
        assertEquals(LocalDate.of(2026, 12, 1), weeks.first()[2]!!.date)
    }

    @Test
    fun `every week has exactly 7 cells and days are in order`() {
        val weeks = buildCalendarWeeks(fullMonth(2026, 12))
        weeks.forEach { assertEquals(7, it.size) }
        val dates = weeks.flatten().filterNotNull().map { it.date }
        assertEquals(dates.sorted(), dates)
        assertEquals(31, dates.size)
    }

    @Test
    fun `gaps within the month become null cells`() {
        // Only day 1 and day 3 present; day 2 should be null, not shifted.
        val d1 = day(LocalDate.of(2026, 12, 1))
        val d3 = day(LocalDate.of(2026, 12, 3))
        val week0 = buildCalendarWeeks(listOf(d1, d3)).first()
        assertEquals(LocalDate.of(2026, 12, 1), week0[2]!!.date) // Tue
        assertNull(week0[3]) // Wed, missing
        assertEquals(LocalDate.of(2026, 12, 3), week0[4]!!.date) // Thu
    }

    @Test
    fun `isNightShift only for working night days`() {
        assertTrue(isNightShift(day(LocalDate.of(2026, 12, 1), night = true)))
        assertFalse(isNightShift(day(LocalDate.of(2026, 12, 1), night = false)))
        assertFalse(isNightShift(day(LocalDate.of(2026, 12, 1), state = TodayScheduleState.OFF_DAY, night = true)))
    }
}
