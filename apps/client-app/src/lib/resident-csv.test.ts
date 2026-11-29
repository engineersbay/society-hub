import { describe, expect, it } from "vitest";
import {
  mapAnyResidentCsv,
  mapResidentCsvRows,
  normalizeKhParkingSlot,
  parseCsv,
} from "./resident-csv";

const KH_GOOGLE_FORM_HEADERS = [
  "Timestamp",
  "Email",
  "Flat No.",
  "Owner Name",
  "Owners Contact Number 1",
  "Owners Contact Number 2 (You can mention spouse number)",
  "If flat is given on Rent – Resident Tenant Name",
  "Residents Tenant Contact Number",
  "No. of 4 Wheelers",
  "4 Wheeler Registration Number - 1",
  "Is 4 wheeler parking Allotted by builder?",
  "Parking Number allotted to 4 Wheeler - 1",
  "4 Wheeler Registration Number - 2",
  "Is 4 wheeler parking Allotted by builder?",
  "Parking Number allotted to 4 Wheeler - 2",
  "No. of 2 Wheelers",
  "2 Wheeler Registration Number - 1",
  "2 Wheeler Registration Number - 2",
  "2 Wheeler Registration Number - 3",
  "2 Wheeler Registration Number - 4",
].join(",");

describe("resident-csv", () => {
  it("parses header aliases and validates rows", () => {
    const text = `Name,Mobile,Email,Flat No,Wing,Floor,Parking
Asha,9999999999,asha@example.com,101,A,1,P-1
,8888888888,,102,A,1,
Bad,,x,103,A,2,`;
    const raw = parseCsv(text);
    expect(raw).toHaveLength(3);
    const mapped = mapResidentCsvRows(raw);
    expect(mapped.rows).toHaveLength(1);
    expect(mapped.rows[0]).toMatchObject({
      name: "Asha",
      phone: "9999999999",
      flatNumber: "101",
      wingName: "A",
      floor: 1,
      parkingSlot: "P-1",
    });
    expect(mapped.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("strips punctuation so Flat No. maps like Flat No", () => {
    const text = `name,phone,Flat No.,wing
Asha,9999999999,101,A`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({ flatNumber: "101", wingName: "A" });
  });

  it("normalizes KH parking labels and strips free-text notes", () => {
    expect(normalizeKhParkingSlot("A - 203")).toBe("A-203");
    expect(normalizeKhParkingSlot("A 303")).toBe("A-303");
    expect(normalizeKhParkingSlot("C 609 want to change as there’s issue")).toBe(
      "C-609",
    );
    expect(normalizeKhParkingSlot("")).toBeNull();
  });

  it("maps Email address header from Google Form xlsx/csv export", () => {
    const headers = KH_GOOGLE_FORM_HEADERS.replace("Email,", "Email address,");
    const text = `${headers}
2024-01-01,sso.owner@gmail.com,1204,Asha Patil,9876543210,,,,,,,,,,,,,,`;
    const mapped = mapAnyResidentCsv(text);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({
      email: "sso.owner@gmail.com",
      phone: "9876543210",
      flatNumber: "1204",
      wingName: "C",
    });
  });

  it("maps Keshav Heights Google Form export to owner vehicles and parking", () => {
    const text = `${KH_GOOGLE_FORM_HEADERS}
2024-01-01,owner@example.com,1204,Asha Patil,9876543210,9123456789,,,1,MH12AB1204,Yes,P-1204,,,,,2,MH12TW0001,MH12TW0002,,`;
    const mapped = mapAnyResidentCsv(text);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows).toHaveLength(1);
    expect(mapped.rows[0]).toMatchObject({
      name: "Asha Patil",
      phone: "9876543210",
      email: "owner@example.com",
      flatNumber: "1204",
      wingName: "C",
      isOwner: true,
      residentType: "owner",
      emergencyContact: "9123456789",
      parkingSlot: "P-1204",
    });
    expect(mapped.rows[0]!.vehicles).toEqual([
      {
        kind: "four_wheeler",
        registrationNumber: "MH12AB1204",
        parkingPurchased: true,
        parkingSlot: "P-1204",
      },
      {
        kind: "two_wheeler",
        registrationNumber: "MH12TW0001",
        parkingPurchased: false,
      },
      {
        kind: "two_wheeler",
        registrationNumber: "MH12TW0002",
        parkingPurchased: false,
      },
    ]);
  });

  it("adds a tenant row when Google Form rent fields are filled", () => {
    const text = `${KH_GOOGLE_FORM_HEADERS}
2024-01-01,owner@example.com,502,Owner Name,9988776655,,Tenant Person,8877665544,0,,,,,,0,,,,`;
    const mapped = mapAnyResidentCsv(text);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows).toHaveLength(2);
    expect(mapped.rows[0]).toMatchObject({
      name: "Owner Name",
      phone: "9988776655",
      isOwner: true,
      residentType: "owner",
      flatNumber: "502",
      wingName: "C",
    });
    expect(mapped.rows[1]).toMatchObject({
      name: "Tenant Person",
      phone: "8877665544",
      isOwner: false,
      residentType: "tenant",
      flatNumber: "502",
      wingName: "C",
    });
  });

  it("parses wing from Flat No. like C-1204", () => {
    const text = `${KH_GOOGLE_FORM_HEADERS}
2024-01-01,,C-1204,Wing Owner,9000000001,,,,,,,,,,,,,,,,`;
    const mapped = mapAnyResidentCsv(text);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({
      flatNumber: "1204",
      wingName: "C",
    });
  });

  it("still maps native SocietyHub CSV via mapAnyResidentCsv", () => {
    const text = `name,phone,flatNumber,wingName
Bala,8888888888,202,A`;
    const mapped = mapAnyResidentCsv(text);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({
      name: "Bala",
      phone: "8888888888",
      flatNumber: "202",
      wingName: "A",
    });
  });

  it("maps owner, PNG, and extra two-wheelers", () => {
    const text = `name,phone,flatNumber,isOwner,emergencyContact,twoWheelers,pngGasConnection
Bala,8888888888,202,no,9111111111,MH12TW0001;MH12TW0002;MH12TW0003|purchased,yes`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({
      isOwner: false,
      emergencyContact: "9111111111",
      pngGasConnection: true,
    });
    expect(mapped.rows[0]!.vehicles).toEqual([
      { kind: "two_wheeler", registrationNumber: "MH12TW0001", parkingPurchased: false },
      { kind: "two_wheeler", registrationNumber: "MH12TW0002", parkingPurchased: false },
      { kind: "two_wheeler", registrationNumber: "MH12TW0003", parkingPurchased: true },
    ]);
  });

  it("keeps a third two-wheeler even without a purchased-parking flag", () => {
    const text = `name,phone,flatNumber,twoWheelers
Bala,8888888888,202,MH12TW0001;MH12TW0002;MH12TW0003`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]!.vehicles).toHaveLength(3);
  });

  it("maps two-wheeler and four-wheeler counts without registration numbers", () => {
    const text = `name,phone,flatNumber,twoWheelers,fourWheelers
Bala,8888888888,202,2,1`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]!.vehicles).toEqual([
      { kind: "two_wheeler", registrationNumber: null, parkingPurchased: false },
      { kind: "two_wheeler", registrationNumber: null, parkingPurchased: false },
      { kind: "four_wheeler", registrationNumber: null, parkingPurchased: false },
    ]);
  });

  it("treats count-only extras as purchased parking", () => {
    const text = `name,phone,flatNumber,twoWheelerCount,fourWheelerCount
Bala,8888888888,202,3,2`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    const tw = mapped.rows[0]!.vehicles!.filter((v) => v.kind === "two_wheeler");
    const fw = mapped.rows[0]!.vehicles!.filter((v) => v.kind === "four_wheeler");
    expect(tw).toHaveLength(3);
    expect(tw[2]?.parkingPurchased).toBe(true);
    expect(fw).toHaveLength(2);
    expect(fw[1]?.parkingPurchased).toBe(true);
  });

  it("maps adult, child, and senior citizen counts", () => {
    const text = `name,phone,flatNumber,adults,children,seniorCitizens
Bala,8888888888,202,2,1,1`;
    const mapped = mapResidentCsvRows(parseCsv(text));
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows[0]).toMatchObject({
      adultCount: 2,
      childCount: 1,
      seniorCitizenCount: 1,
    });
  });
});
