import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getUserMenu } from '@/lib/menuFunctions';

export async function POST(req: NextRequest) {
  try {
    console.log('Login attempt - checking database connection...');

    const { username, password } = await req.json();
    console.log('Login attempt for username:', username);

    if (!process.env.DATABASE_URL) {
      console.error('DATABASE_URL not configured!');
      return NextResponse.json({
        success: false,
        message: 'Database non configurato'
      }, { status: 500 });
    }

    const result = await query(
      'SELECT * FROM users WHERE usr_name = $1 AND usr_pwd = $2',
      [username, password]
    );

    console.log('Query executed, rows found:', result.rows.length);

    if (result.rows.length > 0) {
      const user = result.rows[0];
      console.log('Login successful for user:', user.usr_name);

      // Allinea functions / users_functions alle voci di menù, poi legge le funzioni abilitate
      // (functionsManaged = l'utente ha righe in users_functions: il menù mostra solo le abilitate, anche nessuna)
      let functions: string[] = [];
      let functionsManaged = false;
      let groups: Record<string, string> = {};
      try {
        ({ functions, functionsManaged, groups } = await getUserMenu(user.usr_id));
      } catch (fnError) {
        console.warn('Could not fetch user functions:', fnError);
      }

      return NextResponse.json({
        success: true,
        user: {
          id: user.usr_id,
          name: user.usr_name,
          place: user.usr_def_place,
          role: user.usr_role,
          functions,
          functionsManaged,
          groups,
        }
      });
    } else {
      console.log('Invalid credentials for username:', username);
      return NextResponse.json({ success: false, message: 'Credenziali non valide' }, { status: 401 });
    }
  } catch (error: any) {
    console.error('Login error details:', {
      message: error.message,
      code: error.code,
      stack: error.stack
    });
    return NextResponse.json({
      success: false,
      message: 'Errore interno del server',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    }, { status: 500 });
  }
}
