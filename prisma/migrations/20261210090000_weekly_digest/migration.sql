SET search_path TO meta;

-- Weekly digest (src/lib/weekly): one saved week of numbers per Monday (Manila). Ids and counts
-- only, no customer data. About 2 KB a row.
CREATE TABLE IF NOT EXISTS "weekly_digests" (
    "week" DATE NOT NULL,
    "stats" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "weekly_digests_pkey" PRIMARY KEY ("week")
);
