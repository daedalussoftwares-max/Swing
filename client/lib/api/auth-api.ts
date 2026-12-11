import { authedFetch } from '@/lib/api/authed-fetch';
import { apiFetch } from '@/lib/api/client';
import type {
  AuthSessionResponse,
  AuthUser,
  MeResponse,
  ProfilePatchBody,
  UsernameAvailableResponse,
} from '@/lib/api/auth-types';

import { refillAtFromSeconds } from '@/lib/plane-refill';

export type {
  AuthSessionResponse,
  AuthUser,
  MeResponse,
  ProfilePatchBody,
} from '@/lib/api/auth-types';

/** Pin server-relative times (plane refill) to the local clock on receipt. */
function withLocalUserTimes(user: AuthUser): AuthUser {
  if (!user) return user;
  return { ...user, planesRefillAt: refillAtFromSeconds(user.planesRefillInSec) };
}

function withLocalTimes(res: AuthSessionResponse): AuthSessionResponse {
  return res?.user ? { ...res, user: withLocalUserTimes(res.user) } : res;
}

export async function register(
  email: string,
  password: string,
): Promise<AuthSessionResponse> {
  return withLocalTimes(
    await apiFetch<AuthSessionResponse>('/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  );
}

export async function login(
  email: string,
  password: string,
): Promise<AuthSessionResponse> {
  return withLocalTimes(
    await apiFetch<AuthSessionResponse>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  );
}

export async function loginWithGoogle(
  idToken: string,
): Promise<AuthSessionResponse> {
  return withLocalTimes(
    await apiFetch<AuthSessionResponse>('/v1/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),
  );
}

/** Emails a 6-digit code. Same answer whether or not the email exists. */
export async function requestPasswordReset(
  email: string,
): Promise<{ ok: boolean; expiresInSeconds: number }> {
  return apiFetch('/v1/auth/password/forgot', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

/** Sets a new password with the emailed code; returns a fresh session. */
export async function resetPassword(
  email: string,
  code: string,
  newPassword: string,
): Promise<AuthSessionResponse> {
  return withLocalTimes(
    await apiFetch<AuthSessionResponse>('/v1/auth/password/reset', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword }),
    }),
  );
}

export async function refresh(refreshToken: string): Promise<AuthSessionResponse> {
  return withLocalTimes(
    await apiFetch<AuthSessionResponse>('/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),
  );
}

export async function logout(refreshToken: string): Promise<void> {
  await apiFetch<void>('/v1/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ refreshToken }),
  });
}

/** GET /v1/me with the current session (auto-refresh + 401 retry). */
export async function getMe(): Promise<AuthUser> {
  const res = await authedFetch<MeResponse>('/v1/me');
  return withLocalUserTimes(res.user);
}

export async function updateProfile(patch: ProfilePatchBody): Promise<AuthUser> {
  const res = await authedFetch<MeResponse>('/v1/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return withLocalUserTimes(res.user);
}

export async function deleteAccount(): Promise<void> {
  await authedFetch<void>('/v1/me', { method: 'DELETE' });
}

export async function checkUsernameAvailable(
  username: string,
): Promise<boolean> {
  const norm = username.trim().toLowerCase();
  const res = await apiFetch<UsernameAvailableResponse>(
    `/v1/usernames/${encodeURIComponent(norm)}/available`,
  );
  return res.available;
}
