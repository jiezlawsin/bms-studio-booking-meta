SET search_path TO meta;

-- Facebook vs Instagram split: Meta's publisher_platform breakdown per ad/day and per month.
CREATE TABLE IF NOT EXISTS "ad_insights_platform_daily" (
    "adId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "platform" TEXT NOT NULL,
    "campaignId" TEXT,
    "adsetId" TEXT,
    "spend" DECIMAL(12,2) NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "linkClicks" INTEGER NOT NULL,
    "messagingStarted" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_insights_platform_daily_pkey" PRIMARY KEY ("adId","date","platform")
);

CREATE TABLE IF NOT EXISTS "ad_spend_monthly_platform" (
    "month" DATE NOT NULL,
    "platform" TEXT NOT NULL,
    "spend" DECIMAL(12,2) NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "linkClicks" INTEGER NOT NULL,
    "messagingStarted" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_spend_monthly_platform_pkey" PRIMARY KEY ("month","platform")
);

CREATE INDEX IF NOT EXISTS "ad_insights_platform_daily_date_idx" ON "ad_insights_platform_daily"("date");
