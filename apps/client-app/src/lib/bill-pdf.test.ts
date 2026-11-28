import { describe, expect, it } from "vitest";
import type { BillDto } from "@society-hub/types";
import { buildBillPdf } from "./bill-pdf";

const bill: BillDto = {
  id: "b1",
  flatId: "f1",
  flatNumber: "1301",
  periodYm: "2026-11",
  amountPaise: 250000,
  status: "issued",
  notes: "Monthly maintenance",
  createdAt: "2026-11-28T09:00:00.000Z",
  lineItems: [
    { id: "l1", label: "Monthly maintenance · 2026-11", amountPaise: 250000 },
  ],
  owner: {
    userId: "u1",
    name: "Sandesh Salunke",
    phone: "9999999999",
    email: null,
    residentType: "owner",
    isPrimary: true,
  },
  occupants: [],
  payments: [],
};

describe("bill-pdf", () => {
  it("builds a downloadable PDF that names the flat and period", async () => {
    const blob = buildBillPdf(bill, "Keshav Heights");
    expect(blob.type).toBe("application/pdf");
    const text = await blob.text();
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Keshav Heights");
    expect(text).toContain("1301");
    expect(text).toContain("2026-11");
  });
});
