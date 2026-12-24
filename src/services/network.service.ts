/**
 * Branch Wi-Fi rule: staff use the app only from the branch's own internet (backend modules/network).
 */
import { api, API_BASE } from './api';

export interface BranchNetwork {
  outletId: string;
  enabled: boolean;
  deviceName: string | null;
  /** The branch's internet address, as the branch computer last reported it. */
  address: string | null;
  lastSeenAt: string | null;
  /** The address this browser comes from. */
  yourAddress: string | null;
}

// Set only on the branch computer. Signing out keeps it: the computer reports whoever is signed in, and on the login page.
const DEVICE_KEY = 'ovenisto_branch_device';
const query = (outletId?: string) => (outletId ? `?outletId=${encodeURIComponent(outletId)}` : '');

export const networkService = {
  async get(outletId?: string): Promise<BranchNetwork> {
    return (await api.getFresh<{ data: BranchNetwork }>(`/branch-network${query(outletId)}`)).data;
  },

  async setEnabled(enabled: boolean, outletId?: string): Promise<BranchNetwork> {
    return (await api.put<{ data: BranchNetwork }>(`/branch-network${query(outletId)}`, { enabled })).data;
  },

  async useThisComputer(name: string, outletId?: string): Promise<BranchNetwork> {
    const { deviceToken, ...network } = (await api.post<{ data: BranchNetwork & { deviceToken: string } }>(
      `/branch-network/device${query(outletId)}`, { name })).data;
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ outletId: network.outletId, token: deviceToken }));
    return network;
  },

  /** The branch this browser is the branch computer of, if any. */
  deviceOutletId(): string | null {
    return readDevice()?.outletId ?? null;
  },

  /** Tells the server this branch's current address. Plain fetch: it runs signed out too, and must never sign anyone out. */
  async report(): Promise<void> {
    const device = readDevice();
    if (!device) return;
    try {
      const res = await fetch(`${API_BASE}/branch-network/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceToken: device.token }),
      });
      // Another computer took over. Compare first: this one may have been registered again while the request ran.
      if (res.ok && !(await res.json()).data.registered && readDevice()?.token === device.token) localStorage.removeItem(DEVICE_KEY);
    } catch {
      // No internet: the next report tries again.
    }
  },
};

function readDevice(): { outletId: string; token: string } | null {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_KEY) ?? 'null');
  } catch {
    return null;
  }
}
