/**
 * SGTIN-96 (GS1 EPC Tag Data Standard). Stesse regole di Sgtin96.vb di RFID_MANAGER:
 * header 0x30 (8) | filter (3) | partition (3) | company prefix + item reference (44) | serial (38)
 */

const HEADER = 0x30;
const FILTER_POS_ITEM = 1;
export const MAX_SERIAL = 274877906943; // 38 bit

/** Indice = partition: il company prefix GS1 ha da 12 a 6 cifre. */
const PREFIX_DIGITS = [12, 11, 10, 9, 8, 7, 6];
const ITEM_BITS = [4, 7, 10, 14, 17, 20, 24];

const isDigits = (s: string) => /^\d+$/.test(s);

/** Cifra di controllo GS1 (mod 10) delle prime 13 cifre di un GTIN-14. */
function checkDigit(first13: string) {
  const sum = Array.from(first13).reduce((n, c, i) => n + Number(c) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

/** EAN-8, UPC-A, EAN-13 o GTIN-14 → GTIN-14, con controllo della cifra finale. */
export function normalizeGtin14(code: string): string {
  const c = code.trim().replace(/[ -]/g, '');
  if (!c) throw new Error('Codice prodotto mancante');
  if (!isDigits(c)) throw new Error(`Il codice ${code} non è numerico: SGTIN-96 richiede un UPC/EAN`);
  if (![8, 12, 13, 14].includes(c.length)) throw new Error(`Il codice ${code} ha ${c.length} cifre: attese 8 (EAN-8), 12 (UPC-A), 13 (EAN-13) o 14 (GTIN-14)`);
  const gtin = c.padStart(14, '0');
  const expected = checkDigit(gtin.slice(0, 13));
  if (expected !== Number(gtin[13])) throw new Error(`Il codice ${code} ha la cifra di controllo errata (attesa ${expected})`);
  return gtin;
}

/** EPC di 24 cifre esadecimali. Il prodotto deve appartenere al company prefix (UPC: anche senza lo 0 iniziale). */
export function encodeSgtin96(companyPrefix: string, productCode: string, serial: number): string {
  let cp = companyPrefix.trim();
  if (!isDigits(cp)) throw new Error(`Company prefix "${companyPrefix}" non numerico`);
  if (!Number.isInteger(serial) || serial < 0 || serial > MAX_SERIAL) throw new Error(`Seriale ${serial} fuori dai limiti (0 - ${MAX_SERIAL})`);

  const gtin = normalizeGtin14(productCode);
  const body = gtin.slice(1, 13); // company prefix + item reference
  if (!body.startsWith(cp)) {
    if (!body.startsWith(`0${cp}`)) throw new Error(`Il codice ${productCode} non appartiene al company prefix ${companyPrefix}`);
    cp = `0${cp}`;
  }
  const partition = PREFIX_DIGITS.indexOf(cp.length);
  if (partition < 0) throw new Error(`Company prefix ${cp} di ${cp.length} cifre: SGTIN-96 ne ammette da 6 a 12`);
  const itemRef = gtin[0] + body.slice(cp.length); // cifra indicatore + resto

  const bits = (v: string | number, n: number) => BigInt(v).toString(2).padStart(n, '0');
  const all =
    bits(HEADER, 8) + bits(FILTER_POS_ITEM, 3) + bits(partition, 3) +
    bits(cp, 44 - ITEM_BITS[partition]) + bits(itemRef, ITEM_BITS[partition]) + bits(serial, 38);
  return BigInt(`0b${all}`).toString(16).toUpperCase().padStart(24, '0');
}
