import { NextResponse } from 'next/server';
import { auth } from '@/auth';

/**
 * Route protection.
 *
 * Authenticated-by-default, with an explicit allow-list — the same posture as the API's
 * global guard. A new page is protected the moment it is added.
 */
const PUBLIC_PREFIXES = ['/sign-in', '/sign-up'];

export default auth((request) => {
  const { pathname } = request.nextUrl;

  const isPublic = PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const isSignedIn = Boolean(request.auth?.user?.id);

  if (!isSignedIn && !isPublic) {
    const target = new URL('/sign-in', request.nextUrl.origin);
    // Come back to where they were trying to go after signing in.
    target.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(target);
  }

  if (isSignedIn && isPublic) {
    return NextResponse.redirect(new URL('/', request.nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  /*
   * Everything except Next internals, the Auth.js routes and static assets. The
   * session-token route authenticates itself, so it is excluded here to avoid a redirect
   * loop when the session has expired.
   */
  matcher: ['/((?!api/auth|api/session-token|_next/static|_next/image|icon.svg|favicon.ico).*)'],
};
