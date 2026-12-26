/**
 * Auth Service - API calls for authentication
 */

import { api, setTokens, clearTokens, type ApiError } from './api';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  branch?: string | null;
  avatar?: string | null;
  outletId?: string | null;
  outlet?: { id: string; name: string; code: string } | null;
  /** Away from the branch Wi-Fi: the server answers only for the person's own schedule and leave. */
  offNetwork?: boolean;
}

interface Session {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  /** Only right after a first setup; shown once. */
  backupCodes?: string[];
}

/** Super Admin and Admin: the password was right, now a code is needed. `setup` also carries the QR code to scan. */
export interface TwoFactorChallenge {
  twoFactor: 'setup' | 'code';
  challenge: string;
  secret?: string;
  otpauthUrl?: string;
}

/** The password was right but temporary: the person chooses their own first. */
export interface PasswordStep { passwordStep: true; challenge: string }

export type SignInResult = AuthUser | TwoFactorChallenge | PasswordStep;

/** Keeps the tokens when the sign-in is complete; otherwise hands back the next step. */
function signedIn(data: Session | TwoFactorChallenge | PasswordStep): SignInResult {
  if (!('accessToken' in data)) return data;
  setTokens(data.accessToken, data.refreshToken);
  return data.user;
}

interface MeResponse {
  success: boolean;
  data: AuthUser & {
    status: string;
    lastLogin: string | null;
    createdAt: string;
  };
}

interface ApiSuccessResponse<T = null> {
  success: boolean;
  data: T;
  message?: string;
}

export const authService = {
  /**
   * Login with email and password
   */
  async login(email: string, password: string): Promise<SignInResult> {
    return signedIn((await api.post<ApiSuccessResponse<Session | TwoFactorChallenge | PasswordStep>>('/auth/login', { email, password, setPassword: true })).data);
  },

  /** The first sign-in with a temporary password. The path keeps /auth/login, see verifyLogin. */
  async setFirstPassword(challenge: string, password: string): Promise<SignInResult> {
    return signedIn((await api.post<ApiSuccessResponse<Session | TwoFactorChallenge>>('/auth/login/password', { challenge, password })).data);
  },

  /** Emails a code; returns what resetForgotten needs. The same answer whether or not the email has an account. */
  async forgotPassword(email: string): Promise<string> {
    return (await api.post<ApiSuccessResponse<{ challenge: string }>>('/auth/forgot', { email })).data.challenge;
  },

  async resetForgotten(challenge: string, code: string, password: string): Promise<void> {
    await api.post('/auth/forgot/reset', { challenge, code, password });
  },

  /** The authenticator or backup code. The path keeps /auth/login so api.ts doesn't treat a wrong code as an expired session. */
  async verifyLogin(challenge: string, code: string): Promise<{ user: AuthUser; backupCodes?: string[] }> {
    const { data } = await api.post<ApiSuccessResponse<Session>>('/auth/login/verify', { challenge, code });
    setTokens(data.accessToken, data.refreshToken);
    return { user: data.user, backupCodes: data.backupCodes };
  },

  /** Forget your own phone; the next sign-in shows a new QR code. */
  async resetTwoFactor(password: string, code: string): Promise<void> {
    await api.post('/auth/two-factor/reset', { password, code });
  },

  /**
   * Logout (clears tokens)
   */
  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } catch {
      // Always clear tokens even if API call fails
    }
    clearTokens();
  },

  /**
   * Get current authenticated user
   */
  async getMe(): Promise<AuthUser> {
    const res = await api.get<MeResponse>('/auth/me');
    return res.data;
  },

  /**
   * Update own profile
   */
  async updateProfile(data: { name?: string; phone?: string | null; avatar?: string | null }): Promise<AuthUser> {
    const res = await api.put<ApiSuccessResponse<AuthUser>>('/auth/me', data);
    return res.data;
  },

  /**
   * Change own password
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    // Every other device is signed out; this one goes on with the new tokens.
    const { data } = await api.put<ApiSuccessResponse<{ accessToken: string; refreshToken: string }>>('/auth/change-password', { currentPassword, newPassword });
    setTokens(data.accessToken, data.refreshToken);
  },

  /**
   * Set own cancellation-authorization PIN
   */
  async setPin(pin: string): Promise<void> {
    await api.put('/auth/pin', { pin });
  },
};
