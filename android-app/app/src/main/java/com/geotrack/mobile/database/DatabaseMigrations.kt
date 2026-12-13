package com.geotrack.mobile.database

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

object DatabaseMigrations {
    val MIGRATION_4_5: Migration = object : Migration(4, 5) {
        override fun migrate(db: SupportSQLiteDatabase) {
            // Preserve every payroll-relevant outbox event while separating
            // bounded transport retries from permanent/reviewable failures.
            db.execSQL("ALTER TABLE offline_attendance_events ADD COLUMN nextAttemptAtEpochMillis INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE offline_attendance_events ADD COLUMN lastAttemptAtEpochMillis INTEGER")
            db.execSQL("ALTER TABLE offline_attendance_events ADD COLUMN failureClass TEXT")

            // Version 4 used SYNC_FAILED for both temporary and permanent
            // failures. Never replay those ambiguous events automatically;
            // surface them for a person to review instead.
            db.execSQL(
                """
                UPDATE offline_attendance_events
                SET syncStatus = 'REQUIRES_REVIEW',
                    failureClass = 'legacy_sync_failed'
                WHERE syncStatus = 'SYNC_FAILED'
                """.trimIndent(),
            )
        }
    }

    // One-time recovery for events stranded by the missing prod
    // sync_offline_attendance_event(…p_device_hash) overload: every offline
    // replay 404'd, exhausted its retries, and was pinned to REQUIRES_REVIEW
    // with failureClass 'retry_exhausted' — the exact and only signature of
    // that bug. The server overload is now fixed, so requeue just those rows.
    // 'retry_exhausted' is the complete signature; a null failureClass means a
    // genuine server REVIEW_REQUIRED, so it is left untouched alongside
    // review_required/permanent/reauthentication/legacy_sync_failed.
    val MIGRATION_5_6: Migration = object : Migration(5, 6) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL(
                """
                UPDATE offline_attendance_events
                SET syncStatus = 'RETRYABLE_FAILURE',
                    retryCount = 0,
                    nextAttemptAtEpochMillis = 0,
                    lastError = NULL
                WHERE syncStatus = 'REQUIRES_REVIEW'
                  AND failureClass = 'retry_exhausted'
                """.trimIndent(),
            )
        }
    }
}
