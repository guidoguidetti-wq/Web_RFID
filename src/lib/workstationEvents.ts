'use client';

/** Stato restituito da /api/workstations/active. */
export interface ActiveWsState {
  place: string | null;
  zone: string | null;
  workstationId: number | null;
  workstation: { w_id: number; w_description: string; w_reader: string | null; w_connection: string | null; w_active: boolean | null; w_job_polling_interval: number | null } | null;
  list: { w_id: number; w_description: string; w_reader: string | null; w_connection: string | null; w_active: boolean | null; w_job_polling_interval: number | null }[];
}

/** Richiesta di cambio (annullabile: la pagina Encoding la blocca con il reader attivo). */
export const WS_REQUEST_EVENT = 'rfid:workstation-request';
/** Cambio avvenuto: detail = ActiveWsState. */
export const WS_CHANGED_EVENT = 'rfid:workstation-changed';

/**
 * Cambia la workstation attiva dell'utente (configurations.DefaultWorkstationId).
 * Ritorna lo stato nuovo, oppure null se una pagina ha bloccato il cambio.
 */
export async function changeActiveWorkstation(wsId: number): Promise<ActiveWsState | null> {
  const allowed = window.dispatchEvent(new CustomEvent(WS_REQUEST_EVENT, { cancelable: true, detail: { wsId } }));
  if (!allowed) return null;
  const r = await fetch('/api/workstations/active', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wsId }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Errore cambio workstation');
  window.dispatchEvent(new CustomEvent(WS_CHANGED_EVENT, { detail: d }));
  return d;
}
