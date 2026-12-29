'use client';

import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';

/** EAN-13 valido (13 cifre con check digit corretto). */
export function isEan13(v: string) {
  if (!/^\d{13}$/.test(v)) return false;
  const d = v.split('').map(Number);
  const sum = d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
}

/** Codice rappresentabile in Code 128: solo caratteri ASCII stampabili (spazio … ~), lunghezza 1-80. */
export function isCode128Compatible(v: string) {
  return /^[\x20-\x7E]{1,80}$/.test(v);
}

interface BarcodeProps {
  value: string;
  /** auto = EAN-13 se il codice è un EAN valido, altrimenti Code 128 */
  format?: 'auto' | 'CODE128';
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
}

/** Barcode grafico (SVG). Se il codice non è rappresentabile mostra un avviso. */
export default function Barcode({ value, format = 'auto', height = 34, width = 1.4, fontSize = 11, displayValue = true }: BarcodeProps) {
  const ref = useRef<SVGSVGElement>(null);
  const [error, setError] = useState(false);
  const compatible = !!value && (format === 'auto' ? isEan13(value) || isCode128Compatible(value) : isCode128Compatible(value));

  useEffect(() => {
    if (!ref.current || !compatible) return;
    try {
      JsBarcode(ref.current, value, {
        format: format === 'auto' && isEan13(value) ? 'EAN13' : 'CODE128',
        height,
        width,
        fontSize,
        margin: 2,
        displayValue,
      });
      setError(false);
    } catch {
      setError(true);
    }
  }, [value, format, height, width, fontSize, displayValue, compatible]);

  if (!value) return null;
  if (!compatible || error) return <span className="text-[10px] text-gray-400">non compatibile</span>;
  return <svg ref={ref} className="max-w-full" />;
}
