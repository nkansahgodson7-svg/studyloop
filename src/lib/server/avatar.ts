import type { Client } from '@libsql/client';
import { type } from 'arktype';
import { NextResponse } from 'next/server';
import { AVATARS } from '@/lib/avatars';
import { errorResponse, requireUser } from './auth';

const AvatarBody = type({ avatar: 'string' });

/** PUT /api/me/avatar — picks one of the built-in cartoon avatars. */
export async function avatarPut(db: Client, req: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    const body = AvatarBody(await req.json().catch(() => null));
    if (body instanceof type.errors || !AVATARS.some((a) => a.id === body.avatar)) {
      return NextResponse.json({ error: 'unknown avatar' }, { status: 400 });
    }
    await db.execute({ sql: 'UPDATE users SET avatar = ? WHERE id = ?', args: [body.avatar, user.id] });
    return NextResponse.json({ avatar: body.avatar });
  } catch (error) {
    return errorResponse(error);
  }
}
