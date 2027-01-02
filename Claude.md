# Progetto RFID Management System

## Overview
Sistema di gestione RFID basato su Next.js (App Router), TypeScript, Tailwind CSS e PostgreSQL.
**Versione Corrente:** 2.2.2

## Tecnologie principali
- **Frontend:** Next.js, React, Tailwind CSS, Lucide React (icone).
- **Backend:** Next.js Route Handlers, `pg` (PostgreSQL client).
- **Database:** PostgreSQL (esterno).

**Punto di ripresa:** leggere `STATO_SVILUPPO.md` (modifiche recenti, stato delle altre app, prossimi passi) e aggiornarlo a fine sessione.

## Struttura del Database
**Nomi tabelle solo minuscoli e senza virgolette** (DB uniformato il 27/12/2026, vedi `C:\_RFID\DATA_BASE\DB_UNIFORMAZIONE.md`, condiviso con Android_RFID, RFID_MANAGER, RFID_TOOLS, NFC_Encoder). Le viste `"Items"`, `"Products"`, `"Movements"`, `"People"`, `"Places"`, `"Zones"`, `"Products_labels"` esistono solo per compatibilità temporanea con le altre applicazioni: non usarle nel codice. Modifiche di struttura: script in `C:\_RFID\DATA_BASE\migrations\`.
Tabelle principali:
- `users`: Gestione utenti (`usr_id`, `usr_name`, `usr_pwd`, `usr_def_place`).
- `items`: Tag RFID o prodotti individuali.
- `places` & `zones`: Luoghi fisici e zone logiche.
- `products` (+ `products_labels`): Definizioni dei prodotti.
- `movements`: Tracciamento spostamenti.
- `people`: Tabella per le persone (personale/utenti).
- `inventories`: Sessioni di inventario.
- `app_settings`: impostazioni globali chiave/valore, non legate a un utente (`configurations` è invece per utente). Gruppo `ftp`: parametri del server FTP degli Importers (`src/lib/ftpSettings.ts`, API `/api/settings/ftp`: lettura per tutti con password solo agli admin, modifica solo admin). L'import FTP legge i parametri dal DB lato server.
- Tabelle `notused_*`: dismesse (archivio), non usarle.

## Funzionalità implementate
- **Autenticazione:** Sistema di login con verifica su DB.
- **Menù Principale:** Dashboard di navigazione.
- **Gestione Anagrafiche (CRUD):**
    - **Utenti:** Gestione completa (Inserimento, Modifica, Cancellazione) della tabella `users`.
    - **Places:** Gestione completa della tabella `Places`.
    - **Zones:** Gestione completa della tabella `Zones`.

## Sviluppo
- **Funzioni di menù (OBBLIGATORIO a ogni nuova funzione/pagina):** ogni voce aggiunta in `src/components/shell/nav.ts` deve avere `fn` (= `functions.fun_label`). `src/lib/menuFunctions.ts` (`ensureMenuFunctions`, eseguita al login e da `/api/functions` e `/api/user-functions`) inserisce in `functions` le voci mancanti (con `fun_group` = sezione del menù; un `fun_group` diverso sposta la voce in quella sezione) e le collega a tutti gli utenti in `users_functions` (abilitate per gli admin `usr_role = '0'`, disabilitate per gli altri). Non rinominare un `fn` esistente senza aggiornare `functions.fun_label` e `users_functions.usr_f_label`: il filtro del menù confronta le etichette.
- **Funzioni Desktop e Mobile:** `functions.fun_platform` = `desktop` (voci di `nav.ts`, menù di questa app) o `mobile` (pulsanti della Dashboard dell'app Android, elenco `MOBILE_FUNCTIONS` in `src/lib/menuFunctions.ts`, sezione `Android`). Etichetta unica per piattaforma. Il menù Desktop (`getUserMenu`) considera solo le `desktop`. In Utenti → Gestione Funzioni ci sono le schede Desktop / Mobile. Se l'app Android aggiunge un pulsante, aggiungerlo a `MOBILE_FUNCTIONS`.
- **UI shell:** `src/components/shell/AppShell.tsx` (barra laterale + topbar) avvolge tutte le pagine tranne `/login`, `/qr`, `/bett`. Le voci di menù sono in `src/components/shell/nav.ts` (filtrate per `users_functions`).
- **Tema:** stile ripreso da DBP (palette navy/teal, Inter). Chiaro/scuro/sistema via `src/lib/theme.ts` + `ThemeToggle`. In `globals.css` la classe `.dark` rimappa le variabili Tailwind (grigi, tinte -50/-100/-200, `bg-white`), quindi le pagine con utility gray/white funzionano in entrambi i temi senza modifiche.
- **Dashboard:** `/menu` (dati da `/api/dashboard`).
- **Cancellazioni solo admin** (`usr_role = '0'`): ogni handler di cancellazione chiama `requireAdmin(req)` (`src/lib/adminGuard.ts`), che legge l'id utente dall'header `x-rfid-user`. Il client lo aggiunge a tutte le chiamate `/api` (`src/lib/clientAuth.ts`, importato da AppShell); nelle pagine i pulsanti di cancellazione sono mostrati solo se `useIsAdmin()`. Le pulizie tecniche (es. `items_manager` in Encoding) non sono soggette al controllo.
- **Importers (`/interfacce`):** import da FTP (cartella `imports`, poi `imports/elapsed` o `imports/failed`) o da file locale ("Da file", `/api/import/file`); logica unica in `src/lib/importers.ts` per prefisso del file: `PRO_` prodotti, `EPC_` items, `CHK_` checklist, `WO_` work orders (file piatto: una riga per dettaglio con la testata ripetuta, transazione unica; template `public/Templates/WO_.csv`, righe che iniziano con `#` ignorate).
- **Work Orders:** righe di dettaglio in `work_orders_raws` con attributi di testo `wor_attr1`..`wor_attr3` (Attr1-3). Se il parametro `WO_Generate_Checklist` dell'utente (configurations, default 1; casella nella pagina Importers, API `/api/configurations/user` limitata alle chiavi di `src/lib/userConfig.ts`) è attivo, l'import `WO_` registra ogni WO anche come checklist (`checklist.chk_code` = wo_number, zona `IMPORT WO`, `checklist_products` = somma quantità per SKU; i risultati del controllo delle righe esistenti restano; `checklist_items` non toccata).
- **Workstation attiva:** `configurations.DefaultWorkstationId` (per utente, stessa chiave di RFID_Manager) = id della workstation usata da Encoding (reader `r-{w_id}` in RFID_HUB); tenuta allineata a `users.usr_def_work` (riserva se il record manca), `src/lib/activeWorkstation.ts`, API `/api/workstations/active`. In basso a sinistra (AppShell) utente, place / zone e selezione della workstation; il cambio (anche dall'header di Encoding) passa da `changeActiveWorkstation` (`src/lib/workstationEvents.ts`), che Encoding blocca con il reader attivo.
- **RFID_HUB:** unico manager dei reader per questo progetto dal 02/01/2027 (RFID_Manager non è più usato: niente `jobs` né `items_manager`). È un servizio Windows sul PC a cui sono collegati i reader (`C:\_RFID\RFID_HUB`), WebSocket `ws://127.0.0.1:47800`: si lavora dal browser di quel PC, abbinato, con l'indirizzo del sito ammesso in RFID_HUB. `src/lib/workstationReader.ts` traduce la riga della workstation nei parametri del manager, `src/lib/useLocalReader.ts` gestisce il ciclo setup/connect/read/stop e la scrittura, `src/components/HubNotice.tsx` permesso del browser e abbinamento; `/api/encoding/known` dà il prodotto già associato agli EPC. SGTIN-96 WRITE: `/api/encoding/sgtin` (codifica in `src/lib/sgtin.ts`, `SGTIN_AZIENDA` e progressivi `sgtin_serials` comuni a RFID_MANAGER) assegna l'EPC dopo che il manager ha trovato un solo tag; il manager scrive e verifica.
- **Station (operatori):** `/station`, link da dare agli operatori: riquadri grandi con le sole funzioni della sezione Operazioni abilitate all'utente, senza menù laterale; a sinistra solo utente, place/zone e workstation. La modalità vale per la scheda del browser (sessionStorage) finché non si apre `/menu`; per chi, non admin, ha abilitate solo operazioni vale sempre, anche dopo il login. Regole in `src/lib/station.ts`, applicate da `AppShell`. È una regola del menù, non una protezione delle API.
- **Operazioni:** lettura comune in `src/lib/useOperationReader.ts` (reader della workstation attiva, elaborazione degli EPC ogni secondo) e `OperationReaderBar`; i dati degli EPC arrivano da `/api/operations/lookup`.
  - `/operations/tag-info` (sola lettura): contatori letti / censiti / non censiti; Dettagli con tutti i dati del prodotto, item, work order e pulsante Movimenti (`/api/operations/tag`). Il DB non lega un tag a un work order: si mostrano quelli con `wo_item_id` = EPC, quelli indicati come riferimento in un movimento del tag e quelli che contengono il suo SKU, con la scritta che dice quale caso è.
  - `/operations/movements`: Libero, Da Work Order, Da Checklist (per EPC se la checklist ne ha, altrimenti per SKU e quantità, come Shipping su Android). Place/zone precaricati dall'utente, riferimento (precaricato con il documento) e note. I tag non censiti sono ignorati. La sessione sta nella pagina; la conferma (`POST /api/operations/movements`) scrive `movements` e aggiorna posizione e `date_lastseen` degli item in una transazione.
  - `/operations/print-encoding`: nel menù, ancora da definire (`OperationPlaceholder`).
  - `/operations/inventories` è la vecchia Lettura RFID (`/interfacce/lettura`) collegata a RFID_HUB: tipi 4 (nessuna checklist), 3 (checklist EPC), 2 (checklist SKU: attesi = tutti gli item dei prodotti in checklist, la quantità non è usata). Sessione in `inventory_items_temp` con `int_id = WEB-<id utente>` e `int_inv_id = 0`; non salva ancora in `inventories`.
- **Backup Data Base:** `/backup` (Settings, solo admin con la propria password). `src/lib/dbBackup.ts` genera lato server l'SQL completo dello schema public leggendo i cataloghi (su Vercel non c'è pg_dump); il browser (Chrome/Edge) lo scrive nella cartella scelta sul PC e ne elenca i file `rfid_db_*`. Si ferma con un errore se trova tipi di oggetto che non sa salvare. Ripristino su un DB vuoto: `psql -v ON_ERROR_STOP=1 -d NUOVO_DB -f file.sql`.
- **Voci nascoste:** `hidden: true` in `nav.ts` toglie la voce dal menù lasciando pagina e funzione.
- **Jobs Managers:** `/jobs` (nascosta dal menù): griglia della tabella `jobs` con filtro per data/tutti ed eliminazione dei selezionati (solo admin, `/api/jobs/delete`). `j_datestart` è scritto con l'ora locale del server (il DB è in GMT; RFID_Manager usa `DateTime.Now`). Resta per consultare lo storico: questa app non crea più job.
- **Encoding:** `/encoding` (Operazioni). Comanda il reader della workstation attiva tramite RFID_HUB (vedi sopra); i tag arrivano in diretta alla pagina. CONFIRM registra gli EPC in `Items` con place/zone dell'utente. Encoding Type (header, precaricato da `configurations.Encoding_Type`): 0 = Associazione, 1 = SGTIN-96 WRITE (CONFIRM scrive il tag e registra il nuovo EPC in `Items`). Schede: Encoding da Prodotto, da Work Order, da Checklist: nelle ultime due si carica il documento (`/api/encoding/document`), si seleziona la riga e si usano gli stessi comandi; CONFIRM passa `target` a `/api/encoding/confirm`, che incrementa `work_orders_raws.wor_encoded` / `checklist_products.ckp_encoded` (migrazione `2026-12-31_encoded_counters.sql`) dei soli EPC non già associati al prodotto. Lettura codice da fotocamera con `@zxing/browser` (richiede HTTPS o localhost).
È stato creato un componente riutilizzabile `ManagementTable` per uniformare l'interfaccia di gestione delle varie tabelle del DB.

## Comandi utili
- `npm run dev`: Avvia l'ambiente di sviluppo.
- `npm run build`: Compila il progetto per la produzione.
- `npm start`: Avvia il server in produzione.