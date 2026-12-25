-- Migration 005: Default Place per Zones, Default Zone per users
-- Zones.zone_def_place -> Places.place_id
-- users.usr_def_zone   -> Zones.zone_id (filtrata per zone_def_place = usr_def_place)

ALTER TABLE "Zones"
  ADD COLUMN IF NOT EXISTS zone_def_place VARCHAR(50) NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS usr_def_zone VARCHAR(50) NULL;
