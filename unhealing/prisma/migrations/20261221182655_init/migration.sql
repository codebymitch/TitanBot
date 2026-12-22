-- CreateEnum
CREATE TYPE "TxType" AS ENUM ('START', 'DAILY', 'WORK', 'TRANSFER_IN', 'TRANSFER_OUT', 'CASINO_WIN', 'CASINO_LOSS', 'ADMIN_GRANT', 'ADMIN_REMOVE', 'ADMIN_SET');

-- CreateEnum
CREATE TYPE "CasinoStatus" AS ENUM ('ACTIVE', 'SETTLED');

-- CreateEnum
CREATE TYPE "CaseType" AS ENUM ('BAN', 'UNBAN', 'KICK', 'TIMEOUT', 'UNTIMEOUT', 'WARN', 'PURGE', 'SLOWMODE');

-- CreateTable
CREATE TABLE "GuildConfig" (
    "guildId" TEXT NOT NULL,
    "modLogChannel" TEXT,
    "secLogChannel" TEXT,
    "logChannel" TEXT,
    "security" JSONB NOT NULL DEFAULT '{}',
    "moderation" JSONB NOT NULL DEFAULT '{}',
    "welcome" JSONB NOT NULL DEFAULT '{}',
    "economy" JSONB NOT NULL DEFAULT '{}',
    "casino" JSONB NOT NULL DEFAULT '{}',
    "leveling" JSONB NOT NULL DEFAULT '{}',
    "tickets" JSONB NOT NULL DEFAULT '{}',
    "lockdownUntil" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildConfig_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "balance" BIGINT NOT NULL DEFAULT 0,
    "lastDailyAt" TIMESTAMP(3),
    "lastWorkAt" TIMESTAMP(3),
    "lastBetAt" TIMESTAMP(3),
    "wageredToday" BIGINT NOT NULL DEFAULT 0,
    "wagerDay" TEXT NOT NULL DEFAULT '',
    "breakUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EconomyTransaction" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "TxType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "balance" BIGINT NOT NULL,
    "counterpartyId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EconomyTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CasinoGame" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "wager" BIGINT NOT NULL,
    "payout" BIGINT NOT NULL DEFAULT 0,
    "status" "CasinoStatus" NOT NULL DEFAULT 'SETTLED',
    "outcome" TEXT NOT NULL DEFAULT '',
    "state" JSONB,
    "channelId" TEXT,
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "CasinoGame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModCase" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "caseNumber" INTEGER NOT NULL,
    "type" "CaseType" NOT NULL,
    "targetId" TEXT,
    "moderatorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildCounter" (
    "guildId" TEXT NOT NULL,
    "cases" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "GuildCounter_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "SecurityIncident" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "actorId" TEXT,
    "attributed" BOOLEAN NOT NULL DEFAULT false,
    "evidence" JSONB NOT NULL,
    "response" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrustedUser" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "addedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrustedUser_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "Giveaway" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "hostId" TEXT NOT NULL,
    "prize" TEXT NOT NULL,
    "winnerCount" INTEGER NOT NULL DEFAULT 1,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "requiredRoleId" TEXT,
    "minLevel" INTEGER NOT NULL DEFAULT 0,
    "winners" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Giveaway_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiveawayEntry" (
    "giveawayId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiveawayEntry_pkey" PRIMARY KEY ("giveawayId","userId")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "channelId" TEXT,
    "openerId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "subject" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "transcript" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberLevel" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 0,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "lastXpAt" TIMESTAMP(3),
    "lastHash" TEXT,

    CONSTRAINT "MemberLevel_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "ScheduledTask" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduledTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildBackup" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'scheduled',
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuildBackup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Wallet_guildId_balance_idx" ON "Wallet"("guildId", "balance" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_guildId_userId_key" ON "Wallet"("guildId", "userId");

-- CreateIndex
CREATE INDEX "EconomyTransaction_guildId_userId_createdAt_idx" ON "EconomyTransaction"("guildId", "userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "CasinoGame_guildId_userId_createdAt_idx" ON "CasinoGame"("guildId", "userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "CasinoGame_status_createdAt_idx" ON "CasinoGame"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ModCase_guildId_targetId_type_idx" ON "ModCase"("guildId", "targetId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ModCase_guildId_caseNumber_key" ON "ModCase"("guildId", "caseNumber");

-- CreateIndex
CREATE INDEX "SecurityIncident_guildId_createdAt_idx" ON "SecurityIncident"("guildId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Giveaway_guildId_status_idx" ON "Giveaway"("guildId", "status");

-- CreateIndex
CREATE INDEX "Ticket_guildId_openerId_status_idx" ON "Ticket"("guildId", "openerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_guildId_number_key" ON "Ticket"("guildId", "number");

-- CreateIndex
CREATE INDEX "MemberLevel_guildId_xp_idx" ON "MemberLevel"("guildId", "xp" DESC);

-- CreateIndex
CREATE INDEX "ScheduledTask_status_runAt_idx" ON "ScheduledTask"("status", "runAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduledTask_kind_refId_key" ON "ScheduledTask"("kind", "refId");

-- CreateIndex
CREATE INDEX "GuildBackup_guildId_createdAt_idx" ON "GuildBackup"("guildId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "GiveawayEntry" ADD CONSTRAINT "GiveawayEntry_giveawayId_fkey" FOREIGN KEY ("giveawayId") REFERENCES "Giveaway"("id") ON DELETE CASCADE ON UPDATE CASCADE;
