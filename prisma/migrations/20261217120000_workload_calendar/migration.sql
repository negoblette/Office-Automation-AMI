-- 2026-12-17: Workload Engineer dari Google Calendar (Tahap 1): akun Google yang dihubungkan Admin, kalender yang dipilih
-- beserta aturannya, dan salinan agenda. Hanya tabel baru; tidak ada data lama yang berubah.

-- CreateEnum
CREATE TYPE "CalendarOwnerRule" AS ENUM ('ATTENDEES', 'CREATOR', 'TITLE', 'FIXED');

-- CreateTable
CREATE TABLE "CalendarConnection" (
    "id" TEXT NOT NULL DEFAULT 'google',
    "email" TEXT,
    "refreshToken" TEXT,
    "connectedById" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "connectingAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),

    CONSTRAINT "CalendarConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkloadCalendar" (
    "id" TEXT NOT NULL,
    "googleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "ownerRule" "CalendarOwnerRule" NOT NULL DEFAULT 'ATTENDEES',
    "ownerUserId" TEXT,
    "showTitle" BOOLEAN NOT NULL DEFAULT true,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkloadCalendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkloadEvent" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "googleId" TEXT NOT NULL,
    "etag" TEXT NOT NULL,
    "title" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "allDay" BOOLEAN NOT NULL,
    "busy" BOOLEAN NOT NULL,
    "isPrivate" BOOLEAN NOT NULL,
    "colorId" TEXT,
    "eventType" TEXT NOT NULL,
    "creatorEmail" TEXT,
    "attendees" JSONB NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkloadEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkloadCalendar_googleId_key" ON "WorkloadCalendar"("googleId");

-- CreateIndex
CREATE INDEX "WorkloadEvent_startAt_idx" ON "WorkloadEvent"("startAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkloadEvent_calendarId_googleId_key" ON "WorkloadEvent"("calendarId", "googleId");

-- AddForeignKey
ALTER TABLE "WorkloadEvent" ADD CONSTRAINT "WorkloadEvent_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "WorkloadCalendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

