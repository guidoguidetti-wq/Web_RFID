import { NextRequest, NextResponse } from 'next/server';
import { USER_HEADER } from '@/lib/adminGuard';
import { importFile, importKindOf, type ImportKind } from '@/lib/importers';

const KINDS: ImportKind[] = ['PRO', 'EPC', 'CHK', 'WO'];

/**
 * Import da file locale (pagina Importers): stesso formato e stessa logica dei file letti da FTP.
 * Body: { kind?: 'PRO'|'EPC'|'CHK'|'WO', fileName, content, logUser }. Senza kind il tipo si ricava dal nome del file.
 */
export async function POST(req: NextRequest) {
  try {
    const { kind: k, fileName, content, logUser } = await req.json();
    const kind: ImportKind | null = KINDS.includes(k) ? k : importKindOf(String(fileName ?? ''));
    if (!kind) {
      return NextResponse.json({ error: 'Tipo di file non riconosciuto (prefisso PRO_, EPC_, CHK_ o WO_)' }, { status: 400 });
    }
    if (typeof content !== 'string' || !content.trim()) {
      return NextResponse.json({ error: 'File vuoto' }, { status: 400 });
    }
    const r = await importFile(kind, content.replace(/^\uFEFF/, ''), logUser ?? 'system', parseInt(req.headers.get(USER_HEADER) || '', 10));
    return NextResponse.json({ file: fileName ?? '', kind, ...r });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Errore import' }, { status: 422 });
  }
}
