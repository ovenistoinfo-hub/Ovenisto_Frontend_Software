import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BranchNetworkGuard } from "./BranchNetworkGuard";
import { api, getAccessToken, setTokens, clearTokens } from "@/services/api";

const getSocket = vi.hoisted(() => vi.fn());
vi.mock("@/lib/socket", () => ({ getSocket }));
vi.mock("@/lib/offlineOrderSync", () => ({ flushQueue: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, logout: vi.fn() }) }));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const off = () => json(403, { success: false, error: "Connect to the restaurant Wi-Fi to use Ovenisto.", code: "OFF_BRANCH_NETWORK" });
const show = (path = "/pos") =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><BranchNetworkGuard /></MemoryRouter></QueryClientProvider>);
const covered = () => screen.queryByRole("alertdialog");

describe("branch Wi-Fi guard", () => {
  let answer: (url: string) => Response;
  const fetchMock = vi.fn(async (url: string) => answer(url));
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockClear(); getSocket.mockClear(); setTokens("t", "r"); });
  afterEach(() => { vi.unstubAllGlobals(); clearTokens(); localStorage.clear(); api.clearCache(); });

  it("covers the app off the Wi-Fi, keeps the session, and opens again once back", async () => {
    answer = off;
    show();
    await act(async () => { await expect(api.getFresh("/orders")).rejects.toMatchObject({ code: "OFF_BRANCH_NETWORK" }); });
    await waitFor(() => expect(covered()).toBeTruthy());
    expect(getAccessToken()).toBe("t");
    await screen.findByText("Try again");
    answer = () => json(200, { success: true, data: {} });
    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => expect(covered()).toBeNull());
    expect(getSocket).toHaveBeenCalled();
  });

  it("does not sign out when an expired token is renewed off the Wi-Fi", async () => {
    let first = true;
    answer = (url) => {
      if (url.includes("/auth/refresh")) return json(200, { success: true, data: { accessToken: "t2", refreshToken: "r2" } });
      if (first) { first = false; return json(401, { success: false, error: "Token expired" }); }
      return off();
    };
    show();
    await act(async () => { await expect(api.getFresh("/orders")).rejects.toMatchObject({ status: 403 }); });
    expect(getAccessToken()).toBe("t2");
  });

  it("ignores other 403s and never covers the customer QR page", async () => {
    answer = () => json(403, { success: false, error: "Forbidden" });
    show();
    await act(async () => { await api.getFresh("/users").catch(() => {}); });
    expect(covered()).toBeNull();
    answer = off;
    show("/self-order");
    await act(async () => { await api.getFresh("/orders").catch(() => {}); });
    expect(screen.queryAllByRole("alertdialog")).toHaveLength(1); // only the /pos one
  });

  it("the branch computer reports its address, and stops once another one took over", async () => {
    localStorage.setItem("ovenisto_branch_device", JSON.stringify({ outletId: "o", token: "x".repeat(64) }));
    answer = () => json(200, { success: true, data: { registered: false } });
    show("/login");
    await waitFor(() => expect(localStorage.getItem("ovenisto_branch_device")).toBeNull());
    expect(fetchMock.mock.calls[0][0]).toContain("/branch-network/report");
  });
});
