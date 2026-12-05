import { NextResponse, type NextRequest } from 'next/server';
import {
  signSessionCookie,
  verifySessionCookie,
  type SessionCookie
} from './lib/server/session-cookie';

const SESSION_COOKIE = 'sl_session';
const FORCE_CHANGE_PATH = '/change-password';
const PUBLIC_PATHS = new Set(['/login', '/signup', '/account-disabled']);
// Mirrors SESSION_TTL_DAYS / SESSION_RENEW_WITHIN_MS in repo.ts, which this
// edge module cannot import. The database session is extended by the API.
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 3600;
const RENEW_WITHIN_MS = 3 * 24 * 3600 * 1000;

interface SessionState {
  valid: boolean;
  mustChangePassword: boolean;
  session?: SessionCookie;
}

/**
 * Sliding expiry: re-sign a valid cookie that is close to expiring so an
 * active user is not signed out every seven days.
 */
async function renewIfExpiring(res: NextResponse, session: SessionCookie | undefined) {
  if (!session || session.expiresAt - Date.now() >= RENEW_WITHIN_MS) return res;
  const value = await signSessionCookie({
    ...session,
    expiresAt: Date.now() + SESSION_MAX_AGE_SECONDS * 1000
  });
  if (value) {
    res.cookies.set({
      name: SESSION_COOKIE,
      value,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_MAX_AGE_SECONDS
    });
  }
  return res;
}

/**
 * A cookie only proves a session *was* issued. Disabled accounts and expired
 * sessions keep their cookie until it is cleared, so validate before treating
 * the visitor as signed in. Otherwise `/login` bounces them back to `/`, the
 * page's 401 handler sends them to `/login`, and the app flickers on skeletons
 * forever.
 *
 * The cookie is signed, so this check needs no network call. Revocation and
 * disabled accounts are still enforced by the API layer on every data request,
 * which is what the pages ultimately depend on.
 */
async function sessionState(req: NextRequest): Promise<SessionState> {
  const value = req.cookies.get(SESSION_COOKIE)?.value;
  if (!value) return { valid: false, mustChangePassword: false };
  const session = await verifySessionCookie(value);
  if (!session) return { valid: false, mustChangePassword: false };
  return { valid: true, mustChangePassword: session.mustChangePassword, session };
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);

  if (PUBLIC_PATHS.has(pathname)) {
    if (!hasSession) {
      return NextResponse.next();
    }
    const state = await sessionState(req);
    if (state.valid) {
      return NextResponse.redirect(
        new URL(state.mustChangePassword ? FORCE_CHANGE_PATH : '/', req.url)
      );
    }
    const res = NextResponse.next();
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  if (!hasSession) {
    return NextResponse.redirect(new URL('/login', req.url));
  }
  const state = await sessionState(req);
  if (!state.valid) {
    const res = NextResponse.redirect(new URL('/login', req.url));
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }
  if (state.mustChangePassword && pathname !== FORCE_CHANGE_PATH) {
    return NextResponse.redirect(new URL(FORCE_CHANGE_PATH, req.url));
  }
  return renewIfExpiring(NextResponse.next(), state.session);
}

export const config = {
  // Skip API routes, Next internals and any path with a file extension
  // (sw.js, offline.html, manifest.webmanifest, icons, the PDF worker) so
  // logged-out visitors can still load them. In the source string `\\.` is a
  // regex-escaped dot; a doubled escape would match a literal backslash instead.
  matcher: ['/((?!api|_next|icon|favicon.ico|.*\\.).*)']
};
