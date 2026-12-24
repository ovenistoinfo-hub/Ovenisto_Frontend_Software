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
  async login(email: string, password: string): Promise<AuthUser | TwoFactorChallenge> {
    const { data } = await api.post<ApiSuccessResponse<Session | TwoFactorChallenge>>('/auth/login', { email, password });
    if ('twoFactor' in data) return data;
    setTokens(data.accessToken, data.refreshToken);
    return data.user;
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
    await api.put('/auth/change-password', { currentPassword, newPassword });
  },

  /**
   * Set own cancellation-authorization PIN
   */
  async setPin(pin: string): Promise<void> {
    await api.put('/auth/pin', { pin });
  },
};
