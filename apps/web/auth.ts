import { ORG_ROLE_VALUES, jwtClaimsSchema, type OrgRole } from '@repo/shared';
import { SignJWT, jwtVerify } from 'jose';
import NextAuth, { type DefaultSession } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';

/**
 * Auth.js v5 configuration.
 *
 * The important, non-obvious part is `jwt.encode` / `jwt.decode`.
 *
 * By default Auth.js stores an **encrypted** JWE in the session cookie. That is a good
 * default for a Next-only app, but this system has a separate NestJS API that must
 * authenticate the same session — and a JWE it cannot decrypt is useless to it. So the
 * session is encoded as a plain HS256 JWT signed with `AUTH_SECRET`, which the API
 * verifies with the identical secret and the identical claim schema from @repo/shared.
 * One session, two processes, no second auth system.
 *
 * Passwords are never handled here: the Credentials provider forwards them to the API,
 * which owns the user table and the scrypt hashes.
 */

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
/*
 * This file only ever runs on the server, so it prefers `API_URL` when set. In a container
 * the browser-facing URL (NEXT_PUBLIC_API_URL) is frequently not reachable from inside the
 * network — `http://localhost:4000` means the *web* container there — and sign-in would
 * fail with a connection error that looks like a wrong password.
 */
const API_URL =
  process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

declare module 'next-auth' {
  interface Session {
    user: DefaultSession['user'] & {
      id: string;
      organizationId: string;
      organizationName: string;
      role: OrgRole;
    };
  }

  interface User {
    id?: string;
    organizationId: string;
    organizationName: string;
    role: OrgRole;
  }
}

const loginResponseSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string() }),
  organization: z.object({ id: z.string(), name: z.string() }),
  role: z.enum(ORG_ROLE_VALUES),
});

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'AUTH_SECRET is missing or too short (needs 32+ characters) and must match the API. ' +
        'Generate one with: openssl rand -base64 32',
    );
  }
  return new TextEncoder().encode(secret);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SECONDS },
  pages: { signIn: '/sign-in' },

  jwt: {
    async encode({ token }) {
      const claims = token ?? {};
      return new SignJWT({
        email: String(claims.email ?? ''),
        name: String(claims.name ?? ''),
        orgId: String(claims.orgId ?? ''),
        orgName: String(claims.orgName ?? ''),
        role: String(claims.role ?? 'viewer'),
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(String(claims.sub ?? ''))
        .setIssuedAt()
        .setExpirationTime(Math.floor(Date.now() / 1_000) + SESSION_MAX_AGE_SECONDS)
        .sign(secretKey());
    },

    async decode({ token }) {
      if (!token) return null;
      try {
        const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'] });
        // Parsed, not cast: a token that no longer matches the contract is treated as no
        // session at all rather than producing a half-populated one.
        const claims = jwtClaimsSchema.safeParse(payload);
        return claims.success ? claims.data : null;
      } catch {
        return null;
      }
    },
  },

  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },

      /**
       * Delegates verification to the API. Returning null produces Auth.js's generic
       * "CredentialsSignin" error, which is exactly the non-committal message we want —
       * the API already refuses to distinguish a wrong password from an unknown account.
       */
      async authorize(raw) {
        const parsed = z
          .object({ email: z.string().min(1), password: z.string().min(1) })
          .safeParse(raw);
        if (!parsed.success) return null;

        const response = await fetch(`${API_URL}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(parsed.data),
          cache: 'no-store',
        }).catch(() => null);

        if (!response || !response.ok) return null;

        const body = loginResponseSchema.safeParse((await response.json()) as unknown);
        if (!body.success) return null;

        return {
          id: body.data.user.id,
          email: body.data.user.email,
          name: body.data.user.name,
          organizationId: body.data.organization.id,
          organizationName: body.data.organization.name,
          role: body.data.role,
        };
      },
    }),
  ],

  callbacks: {
    jwt({ token, user }) {
      // `user` is only present on the sign-in call; afterwards the claims round-trip.
      if (user) {
        token.sub = user.id ?? token.sub;
        token.email = user.email ?? '';
        token.name = user.name ?? '';
        token.orgId = user.organizationId;
        token.orgName = user.organizationName;
        token.role = user.role;
      }
      return token;
    },

    session({ session, token }) {
      session.user = {
        ...session.user,
        id: String(token.sub ?? ''),
        email: String(token.email ?? ''),
        name: String(token.name ?? ''),
        organizationId: String(token.orgId ?? ''),
        organizationName: String(token.orgName ?? ''),
        role: (token.role as OrgRole) ?? 'viewer',
      };
      return session;
    },
  },
});
