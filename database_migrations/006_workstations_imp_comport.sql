-- Migration 006: porta seriale per reader IMPINJ con connessione Serial
ALTER TABLE workstations
  ADD COLUMN IF NOT EXISTS w_imp_comport VARCHAR(50) NULL;
