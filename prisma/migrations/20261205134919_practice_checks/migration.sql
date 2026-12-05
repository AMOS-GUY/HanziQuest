-- CreateTable
CREATE TABLE "PracticeCheck" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "timed" BOOLEAN NOT NULL DEFAULT false,
    "items" JSONB NOT NULL,
    "answers" JSONB,
    "correct" INTEGER,
    "total" INTEGER NOT NULL,
    "overTime" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "PracticeCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PracticeCheck_userId_submittedAt_idx" ON "PracticeCheck"("userId", "submittedAt");

-- CreateIndex
CREATE INDEX "PracticeCheck_userId_createdAt_idx" ON "PracticeCheck"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "PracticeCheck" ADD CONSTRAINT "PracticeCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
