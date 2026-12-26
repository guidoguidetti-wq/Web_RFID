'use client';

import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, X } from 'lucide-react';

interface Props {
  onResult: (text: string) => void;
  onClose: () => void;
}

/**
 * Lettura di barcode / QR dalla fotocamera (webcam del PC o fotocamera posteriore di
 * smartphone e tablet). La fotocamera richiede un contesto sicuro: HTTPS oppure localhost.
 */
export default function CameraScanner({ onResult, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const doneRef = useRef(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Fotocamera non disponibile: serve una connessione HTTPS (o localhost) e un browser che la supporti.');
      return;
    }
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();
    const constraints: MediaStreamConstraints = {
      audio: false,
      video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } },
    };
    reader
      .decodeFromConstraints(constraints, videoRef.current!, (result, _err, controls) => {
        if (result && !doneRef.current) {
          doneRef.current = true;
          controls.stop();
          onResult(result.getText().trim());
        }
      })
      .then(async (controls) => {
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        try {
          const list = await BrowserMultiFormatReader.listVideoInputDevices();
          if (!cancelled) setDevices(list);
        } catch {
          /* elenco non disponibile */
        }
      })
      .catch((e: any) => {
        if (!cancelled) setError(e?.name === 'NotAllowedError' ? 'Accesso alla fotocamera negato.' : `Fotocamera non disponibile: ${e?.message ?? e}`);
      });
    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
    // onResult è stabile per la durata dello scanner
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Camera className="size-4" /> Inquadra il codice prodotto
          </h2>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted" title="Chiudi">
            <X className="size-4" />
          </button>
        </div>
        <div className="grid gap-3 p-4">
          {error ? (
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
          ) : (
            <div className="relative overflow-hidden rounded-lg bg-black">
              <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
              <div className="pointer-events-none absolute inset-x-10 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
            </div>
          )}
          {devices.length > 1 && (
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className="rounded-lg border border-input bg-background px-3 py-2 text-sm">
              <option value="">Fotocamera predefinita</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Fotocamera ${i + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </div>
  );
}
