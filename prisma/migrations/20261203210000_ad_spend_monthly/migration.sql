-- Monthly account-level ad spend (up to 37 months), for ads-vs-bookings history. meta schema only.
SET search_path TO meta;

-- CreateTable
CREATE TABLE "ad_spend_monthly" (
    "month" DATE NOT NULL,
    "spend" DECIMAL(12,2) NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "linkClicks" INTEGER NOT NULL,
    "messagingStarted" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_spend_monthly_pkey" PRIMARY KEY ("month")
);
