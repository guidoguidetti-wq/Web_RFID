import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { ensureMenuFunctions } from '@/lib/menuFunctions';

export async function GET() {
  try {
    await ensureMenuFunctions();
    const result = await query('SELECT * FROM functions ORDER BY fun_platform, fun_id ASC');
    return NextResponse.json(result.rows);
  } catch (error) {
    return NextResponse.json({ error: 'Errore nel recupero funzioni' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { fun_label, fun_des, fun_group, fun_platform } = await req.json();
    const result = await query(
      'INSERT INTO functions (fun_label, fun_des, fun_group, fun_platform) VALUES ($1, $2, $3, $4) RETURNING *',
      [fun_label, fun_des || null, fun_group || null, fun_platform === 'mobile' ? 'mobile' : 'desktop']
    );
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella creazione funzione' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { fun_id, fun_label, fun_des, fun_group, fun_platform } = await req.json();
    const result = await query(
      `UPDATE functions SET fun_label = $1, fun_des = $2, fun_group = $3,
         fun_platform = COALESCE($5, fun_platform)
       WHERE fun_id = $4 RETURNING *`,
      [fun_label, fun_des || null, fun_group || null, fun_id,
       fun_platform === 'mobile' || fun_platform === 'desktop' ? fun_platform : null]
    );
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return NextResponse.json({ error: "Errore nell'aggiornamento funzione" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    await query('DELETE FROM functions WHERE fun_id = $1', [id]);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Errore nella cancellazione funzione' }, { status: 500 });
  }
}
