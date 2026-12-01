import { describe, expect, it } from "vitest";
import {
  canPickComplaintFlat,
  canUseAdminMode,
  isPathAllowedInResidentMode,
  isPlatformRole,
} from "./app-mode";

describe("client app-mode", () => {
  it("society staff can use Admin mode", () => {
    expect(canUseAdminMode("chairperson")).toBe(true);
    expect(canUseAdminMode("secretary")).toBe(true);
  });

  it("Manage platform employees can use Admin mode by default", () => {
    expect(isPlatformRole("superadmin")).toBe(true);
    expect(canUseAdminMode("superadmin")).toBe(true);
  });

  it("residents cannot use Admin mode", () => {
    expect(canUseAdminMode("resident")).toBe(false);
    expect(canUseAdminMode("tenant")).toBe(false);
    expect(canUseAdminMode(null)).toBe(false);
  });

  it("documents that staff with Admin capability may also use Resident mode", () => {
    // UI toggle is shown whenever canUseAdminMode is true; Shell no longer
    // forces platform users back to Admin when they pick Resident.
    expect(canUseAdminMode("chairperson")).toBe(true);
    expect(canUseAdminMode("superadmin")).toBe(true);
  });

  it("only Admin mode may pick a society flat when raising a complaint", () => {
    expect(canPickComplaintFlat("resident", "resident")).toBe(false);
    expect(canPickComplaintFlat("resident", "admin")).toBe(false);
    expect(canPickComplaintFlat("chairperson", "resident")).toBe(false);
    expect(canPickComplaintFlat("chairperson", "admin")).toBe(true);
    expect(canPickComplaintFlat("superadmin", "admin")).toBe(true);
  });

  it("Resident view keeps resident routes and leaves admin-only screens", () => {
    expect(isPathAllowedInResidentMode("/dashboard")).toBe(true);
    expect(isPathAllowedInResidentMode("/complaints/new")).toBe(true);
    expect(isPathAllowedInResidentMode("/funds/report")).toBe(true);
    expect(isPathAllowedInResidentMode("/account")).toBe(true);
    expect(isPathAllowedInResidentMode("/team")).toBe(false);
    expect(isPathAllowedInResidentMode("/residents")).toBe(false);
    expect(isPathAllowedInResidentMode("/detail-changes")).toBe(false);
    expect(isPathAllowedInResidentMode("/audit")).toBe(false);
    expect(isPathAllowedInResidentMode("/settings")).toBe(false);
  });
});
