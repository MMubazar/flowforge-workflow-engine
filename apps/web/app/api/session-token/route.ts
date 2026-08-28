import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';

/**
 * Hands the browser the raw session token so it can call the NestJS API and open the
 * Socket.IO connection.
 *
 * Why this route exists: the session cookie is httpOnly (correctly — JS must not be able
 * to read it at rest), but the API lives on another origin and authenticates from an
 * `Authorization` header rather than a cookie, which is what keeps it free of a CSRF
 * surface. So the token is handed over deliberately, once, to code that already has the
 * user's session.
 *
 * The trade-off, stated plainly: the token is then reachable from JavaScript, so an XSS
 * bug could exfiltrate it. The hardening step is a BFF — proxying every API call through
 * Next.js route handlers so the token never leaves the server. That is a bigger change
 * (it also has to tunnel the WebSocket) and is noted as a follow-up rather than pretended
 * away.
 */
export async function GET(): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }

  const store = await cookies();
  // Auth.js prefixes the cookie with __Secure- when running over HTTPS.
  const token =
    store.get('authjs.session-token')?.value ??
    store.get('__Secure-authjs.session-token')?.value ??
    null;

  if (!token) {
    return NextResponse.json({ error: 'No session token' }, { status: 401 });
  }

  return NextResponse.json(
    {
      token,
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        organizationId: session.user.organizationId,
        organizationName: session.user.organizationName,
        role: session.user.role,
      },
    },
    // Never cached: it is a credential.
    { headers: { 'cache-control': 'no-store' } },
  );
}
