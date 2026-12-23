import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GeneralSettingsTab } from "./GeneralSettingsTab";
import { settingsService } from "@/services/settings.service";

vi.mock("@/services/settings.service", () => ({ settingsService: { getMySettings: vi.fn(), updateSettings: vi.fn() } }));
vi.mock("@/services/mealType.service", () => ({ mealTypeService: { getAll: vi.fn().mockResolvedValue([]) } }));
vi.mock("@/contexts/DataContext", () => ({ useData: () => ({ updateSettings: vi.fn() }) }));

const row = {
  restaurantName: "ZZTEST", phone: "03001234567", email: "", currency: "Rs.", taxName: "GST", taxRate: 16,
  paymentMethods: ["Cash"], tableManagement: true, onlineOrders: true, graceMinutes: 15, discountAlertPercent: null, websiteConfig: null,
};
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const open = async (over = {}) => {
  vi.mocked(settingsService.getMySettings).mockResolvedValue({ ...row, ...over } as never);
  render(<QueryClientProvider client={new QueryClient()}><GeneralSettingsTab /></QueryClientProvider>);
  return (await screen.findByLabelText("Phone")) as HTMLInputElement;
};

describe("GeneralSettingsTab", () => {
  beforeEach(() => vi.mocked(settingsService.updateSettings).mockReset().mockResolvedValue(row as never));

  it("puts the hyphen after 4 digits, drops letters and stops at 11 digits", async () => {
    const phone = await open();
    expect(phone.value).toBe("0300-1234567");
    type(phone, "0321abc76543219999");
    expect(phone.value).toBe("0321-7654321");
  });

  it("does not save a short phone number, and saves an empty one", async () => {
    const phone = await open();
    type(phone, "0300-123");
    expect(screen.getByText(/Enter 11 digits/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    expect(settingsService.updateSettings).not.toHaveBeenCalled();
    type(phone, "");
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(settingsService.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ phone: null })));
  });

  it("shows an odd stored number as wrong instead of cutting it", async () => {
    const phone = await open({ phone: "0300-12345678" });
    expect(phone.value).toBe("0300-12345678");
    expect(screen.getByText(/Enter 11 digits/)).toBeTruthy();
  });

  it("only takes 0 to 99 in the discount alert", async () => {
    await open();
    const alert = screen.getByLabelText("Discount alert (%)") as HTMLInputElement;
    type(alert, "54");
    for (const bad of ["544", "5444", "100", "-5", "5.5"]) type(alert, bad);
    expect(alert.value).toBe("54");
  });
});
