# Stato sviluppo – punto di ripresa

Ultimo aggiornamento: 02/01/2027. Leggere insieme a `CLAUDE.md` (regole del progetto) e a `C:\_RFID\DATA_BASE\DB_UNIFORMAZIONE.md` (DB condiviso con le altre applicazioni).

## Modifiche recenti (Desktop_RFID, branch main)

| Commit | Area | Cosa è stato fatto |
|---|---|---|
| (02/01) | TAG Info / MOVEMENTS | Create le due pagine delle operazioni, sul modello dell'app Android. Provate con il reader simulato, da provare con un reader vero. PRINT/Encoding ancora da definire. |
| (02/01) | Station / Operazioni / Backup | Pagina `/station` per gli operatori; nuove voci PRINT/Encoding, TAG Info, MOVEMENTS (da definire) e Inventories (vecchia Lettura RFID, ora con RFID_HUB); Jobs Managers nascosto; Backup Data Base in locale. Corretta la registrazione automatica delle funzioni (`menuFunctions.ts`), che falliva dall'introduzione di `fun_platform`. I vecchi backup fatti con pg_dump da Neon contengono l'opzione `pg_attver`, che un PostgreSQL normale rifiuta: vanno tolte quelle righe prima del ripristino. |
| (02/01) | Encoding / Workstations | Encoding usa solo RFID_HUB, il servizio sul PC, al posto di RFID_Manager (tolti `/api/encoding/job` e `/api/encoding/reads`; nessuna migrazione DB). Provato con simulatore e CAEN R1280; provato anche NORDICID Sampo S1, da provare IMPINJ. Scrittura SGTIN-96 (RFID_HUB 0.2.0) provata con il simulatore e su un tag vero con CAEN R1280 e NORDICID Sampo S1; non ancora con IMPINJ. |
| (31/12) | Workstations | Pulsante "i" accanto a ogni parametro con la spiegazione (`src/app/workstations/fieldHelp.tsx`, testi allineati a come RFID_Manager applica i valori): tabelle dBm ↔ mW per IMPINJ (dBm per antenna), CAEN (mW) e NORDICID (TX Level 0-19 invertito, S1 / S1 One); sotto i campi di potenza il valore convertito. Aggiunto il campo Modello Nordic (`w_nor_model`). Segnalati i parametri Nordic che RFID_Manager non applica (link freq, RX decoding, TX modulation, RSSI min/max). |
| (31/12) | Workstation attiva | Record `configurations.DefaultWorkstationId` per ogni utente (script `2026-12-31_config_default_workstation.sql`, valore iniziale = `usr_def_work`). Barra laterale: utente, place / zone, selezione workstation (`id · descrizione`). Encoding usa la stessa workstation (tolta la scelta locale in localStorage). Utenti e cancellazione workstation aggiornano anche il record. RFID_Manager legge `DefaultWorkstationId` dal suo App.config: deve coincidere con la workstation scelta. |
| (31/12) | Encoding / Importers | Encoding a schede (Prodotto, Work Order, Checklist; header invariata, tolta la descrizione). Da WO/Checklist: codice documento con suggerimenti, griglia righe (UPC/ID, descrizione, Attr, Qtà, Encoded, avanzamento), selezione riga → prodotto, START/STOP/CONFIRM come prima; contatore Encoded salvato nel DB (`wor_encoded`, `ckp_encoded`, migrazione `2026-12-31_encoded_counters.sql`), vale sia per Associazione sia per WRITE SGTIN-96. Importers: casella "Genera anche la checklist" = `configurations.WO_Generate_Checklist` dell'utente collegato (default 1). |
| (29/12) | Importers / Checklist | L'import `WO_` crea/aggiorna anche la checklist del WO nella stessa transazione: `chk_code` = wo_number, note = titolo, luogo = luogo di default dell'utente, zona `IMPORT WO`; `checklist_products` = SKU con somma delle quantità (Attr ignorati), righe esistenti aggiornate (qta_exp/unexp/missing mantenute), SKU non più nel WO eliminati. I WO già presenti prima di questa modifica non hanno checklist finché non vengono reimportati. |
| (29/12) | Work Orders / Importers | Campi Attr1-3 (`work_orders_raws.wor_attr1..3`, migrazione `2026-12-29_work_orders_raws_attr.sql`) nella pagina dettaglio WO (griglia, modifica, aggiunta). Importers: sezione Work Orders con template `WO_.csv` e import di testata + dettagli da file piatto (FTP o file locale); pulsante "Da file" per tutte le sezioni; import spostato in `src/lib/importers.ts`. |
| (28/12) | Utenti / Funzioni | Funzioni distinte fra Desktop e Mobile: campo `functions.fun_platform` (migrazione `2026-12-28_functions_platform.sql`), 7 funzioni Android (Locate Tag, Tag Info, Inventario, Letture, Encoding Scan, Encoding Write, Settings) abilitate per tutti gli utenti come oggi; schede Desktop / Mobile in Gestione Funzioni dell'utente con Abilita/Disabilita tutte; colonna Piattaforma nella pagina Funzioni; il menù Desktop usa solo le funzioni desktop. L'app Android filtra i pulsanti dal commit 5d130b0 di Android_RFID (elenco letto al login). |
| (28/12) | Importers FTP | Parametri FTP spostati dal browser alla nuova tabella `app_settings` (migrazione `2026-12-28_app_settings.sql`): condivisi fra le postazioni, modificabili solo dagli admin, password inviata solo agli admin e letta dall'import lato server. I vecchi valori nel browser vengono spostati nel DB al primo accesso di un admin. |
| e5660f9 | Importers FTP | FTPS (automatico se il server lo richiede, oppure esplicito/implicito; opzione certificato non verificato). Cartella `imports` cercata senza distinzione maiuscole nella home FTP; file spostati in `imports/elapsed` (ok) o `imports/failed` (errore), create se mancano. |
| a6b8281 | Importers FTP | Occhio mostra/nascondi sulla password FTP (solo admin). |
| f0ee6fd | DB | Tutte le query su tabelle minuscole (`items`, `products`, `movements`, `people`, `places`, `zones`, `products_labels`). La cascata di cancellazione prodotti non tocca più `Items_Old` / `work_orders_old`. |
| 892d06b | Menù | Campo `functions.fun_group` = sezione del menù (modificabile nella pagina Funzioni insieme a `fun_des`). AppShell rilegge funzioni e gruppi da `/api/auth/me`, quindi non serve rifare il login. |
| 254b764 | Prodotti / Items | Export CSV dei filtrati (`/api/products/export`, `/api/items/export`; `;` + BOM, `src/lib/csv.ts`). Report prodotti `/products/report` con barcode (jsbarcode: EAN13 se valido, altrimenti CODE128; max 2000 righe). |
| cfeb87d | Items | Griglia con carattere più piccolo; ultimo luogo/zona solo codice, descrizione nel tooltip. |
| c0ea100 | Utenti | Password visibili solo agli admin (API filtrata per ruolo, occhio per riga e mostra tutte). Password vuota in modifica = invariata. |
| d92fc47, 5d08aaf | Menù | Funzioni di menù sincronizzate con `functions` / `users_functions` (`src/lib/menuFunctions.ts`). Con funzioni gestite e nessuna abilitata si vede solo la Dashboard. |
| bfe0203 | Jobs / Encoding | Pagina Jobs Managers `/jobs` (filtro data/tutti, eliminazione selezionati solo admin). Encoding con layout compatto. `j_datestart` in ora locale del server. |
| 268f626, 2a6e9c1, 902b383 | Encoding | Encoding Type da `configurations.Encoding_Type` (0 Associazione, 1 SGTIN-96 WRITE). In WRITE: CONFIRM senza letture, START/STOP disattivati, job `WRITE` con `j_param` = codice prodotto, esito da `j_response`/`j_responsetext`, EPC scritto registrato in `items` e mostrato in griglia. Nessun popup di conferma. |

## Uniformazione DB (27/12/2026)

- **Backup** pre-migrazione: `C:\_RFID\DATA_BASE\backups\rfid_db_20261227_170722.dump` (+ `.sql`). Contiene password: non metterlo in git.
- **Script eseguito:** `C:\_RFID\DATA_BASE\migrations\2026-12-27_uniformazione_db.sql`.
- Tabelle rinominate in minuscolo; i duplicati piccoli `items`/`products` (dati di test) sono stati eliminati.
- Dismesse con prefisso `notused_`: `notused_items_old`, `notused_work_orders_old`, `notused_readers`, `notused_v_configurations`.
- Viste di compatibilità con i vecchi nomi tra virgolette (`"Items"`, `"Products"`, …), da eliminare quando tutte le app sono aggiornate. Il comando è nel documento condiviso.
- Aggiunte chiavi primarie e indici (dettaglio nel documento condiviso).

### Stato delle applicazioni

| Applicazione | Stato |
|---|---|
| Desktop_RFID | aggiornata (f0ee6fd) |
| RFID_MANAGER | codice aggiornato (commit 9668de0 su `master`, compilazione OK). **Da ricompilare in Release e reinstallare sulle workstation.** |
| Android_RFID | **da aggiornare** (12 file in `backend/src`, elenco nel documento condiviso) |
| RFID_TOOLS | **da aggiornare** (MovementsForm, RFIDEncodingForm, EncodingForm, PrinterForm) |
| NFC_Encoder | **da aggiornare** (`DatabaseHelper.vb`, compreso `ALTER TABLE ""Items""`, che sulle viste fallisce) |

## Prossimi passi

0. ~~Android_RFID: nascondere i pulsanti della Dashboard non abilitati per l'utente (funzioni `mobile`, istruzioni in `DB_UNIFORMAZIONE.md`).~~ Fatto il 28/12/2026 (Android_RFID 5d130b0).

1. Aggiornare Android_RFID, RFID_TOOLS e NFC_Encoder seguendo `C:\_RFID\DATA_BASE\DB_UNIFORMAZIONE.md`, segnando ciascuna come aggiornata nella tabella di stato.
2. Ricompilare e reinstallare RFID_MANAGER (e poi le altre app desktop) sulle workstation.
3. Quando tutte le app sono aggiornate e reinstallate, eliminare le viste di compatibilità (`DROP VIEW IF EXISTS "Items", "Products", "Movements", "People", "Places", "Zones", "Products_labels";`), dopo un nuovo backup.
4. Valutare in seguito l'archiviazione o l'eliminazione definitiva delle tabelle `notused_*` e l'aggiunta di una PK a `inventory_items_temp`.

## Promemoria operativi

- A fine attività: commit e push su `main`.
- Ogni nuova voce di menù deve avere `fn` in `nav.ts` (sincronizzazione automatica in `functions` / `users_functions`).
- Cancellazioni solo admin (`requireAdmin`, header `x-rfid-user`).
- Nomi tabelle sempre minuscoli e senza virgolette. Modifiche di struttura solo tramite script in `C:\_RFID\DATA_BASE\migrations\`, preceduti da un backup (`pg_dump` in `C:\Program Files\PostgreSQL\18\bin\`).
