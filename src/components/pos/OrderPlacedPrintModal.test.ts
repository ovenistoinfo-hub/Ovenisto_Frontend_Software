import { describe, it, expect } from "vitest";
import { escapeDeep } from "./OrderPlacedPrintModal";

describe("escapeDeep", () => {
  it("makes a customer's text harmless on the printed page, and leaves numbers alone", () => {
    expect(escapeDeep({ customerName: '<img src=x onerror="a()">', total: 5, items: [{ name: "Mac & Cheese", modifiers: ["<b>"] }], note: null })).toEqual({
      customerName: "&lt;img src=x onerror=&quot;a()&quot;&gt;", total: 5, items: [{ name: "Mac &amp; Cheese", modifiers: ["&lt;b&gt;"] }], note: null,
    });
  });
});
