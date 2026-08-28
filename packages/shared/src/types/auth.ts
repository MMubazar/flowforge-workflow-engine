import type { OrgRole } from '../constants/auth';

export interface UserDto {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface MemberDto {
  userId: string;
  email: string;
  name: string;
  role: OrgRole;
  joinedAt: string;
}

/**
 * What the web app needs after a successful sign-in, and what `GET /auth/me` returns.
 * Note there is no token in here: the token is issued by Auth.js, not by the API.
 */
export interface AuthSessionDto {
  user: UserDto;
  organization: OrganizationDto;
  role: OrgRole;
}
