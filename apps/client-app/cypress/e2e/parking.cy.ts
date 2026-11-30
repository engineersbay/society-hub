describe("Admin parking assign", () => {
  beforeEach(() => {
    cy.loginAsStaff();
    cy.intercept("GET", "**/v1/admin/parkings", {
      statusCode: 200,
      body: [
        {
          id: "lot-c304",
          kind: "puzzle",
          wing: "C",
          slotNumber: "304",
          flatId: null,
          flatNumber: null,
        },
        {
          id: "lot-a101",
          kind: "puzzle",
          wing: "A",
          slotNumber: "101",
          flatId: "flat-other",
          flatNumber: "A-101",
        },
      ],
    }).as("parkings");
    cy.intercept("GET", "**/v1/admin/flats", {
      statusCode: 200,
      body: [
        { id: "flat-c1301", number: "1301", wingName: "C" },
        { id: "flat-a101", number: "101", wingName: "A" },
      ],
    }).as("flats");
  });

  it("assigns with flat and parking dropdowns (no UUID field)", () => {
    cy.intercept("POST", "**/v1/parking/lot-c304/assign", {
      statusCode: 200,
      body: {
        id: "lot-c304",
        kind: "puzzle",
        wing: "C",
        slotNumber: "304",
        flatId: "flat-c1301",
        flatNumber: "1301",
      },
    }).as("assign");

    cy.visit("/parking");
    cy.wait("@parkings");
    cy.wait("@flats");
    cy.get('[data-testid="parking-assign-form"]').should("be.visible");
    cy.get('[data-testid="parking-assign-flat"]').should("not.contain", "UUID");
    cy.contains("label", /flat id/i).should("not.exist");
    cy.get('[data-testid="parking-assign-flat"]').select("flat-c1301");
    cy.get('[data-testid="parking-assign-lot"]').select("lot-c304");
    cy.get('[data-testid="parking-assign-submit"]').click();
    cy.wait("@assign");
  });

  it("resident view lists only assigned lots", () => {
    cy.intercept("GET", "**/v1/parking?*", {
      statusCode: 200,
      body: {
        items: [
          {
            id: "mine-1",
            kind: "puzzle",
            wing: "C",
            slotNumber: "102",
            flatId: "flat-1",
            flatNumber: "1301",
          },
        ],
        page: 1,
        limit: 50,
        total: 1,
      },
    }).as("mine");
    cy.visit("/parking");
    cy.wait("@parkings");
    cy.get('[data-testid="app-mode-resident"]').click();
    cy.wait("@mine");
    cy.get('[data-testid="parking-mine-table"]').should("contain", "Lot C · 102");
    cy.get('[data-testid="parking-assign-form"]').should("not.exist");
  });
});

describe("Account parking pickable list", () => {
  it("does not list every society lot — only wing-scoped pickable options", () => {
    cy.loginAsResident();
    cy.intercept("GET", "**/v1/profile", {
      statusCode: 200,
      body: {
        userId: "u1",
        emergencyContact: null,
        vehicleNumber: null,
        societyName: "Keshav Heights",
        flat: {
          id: "flat-c",
          number: "1301",
          wingName: "C",
          buildingName: "Tower C",
          floor: 13,
          parkingSlot: null,
          pngGasConnection: false,
          adultCount: 1,
          childCount: 0,
          seniorCitizenCount: 0,
          twoWheelerCount: 0,
          fourWheelerCount: 0,
          isOwner: true,
        },
        vehicles: [],
      },
    }).as("profile");
    cy.intercept("GET", "**/v1/household/members", { statusCode: 200, body: [] });
    cy.intercept("GET", "**/v1/parking/pickable", {
      statusCode: 200,
      body: [
        {
          id: "c304",
          kind: "puzzle",
          wing: "C",
          slotNumber: "304",
          flatId: null,
          flatNumber: null,
        },
        {
          id: "c102",
          kind: "puzzle",
          wing: "C",
          slotNumber: "102",
          flatId: null,
          flatNumber: null,
        },
      ],
    }).as("pickable");

    cy.visit("/account");
    cy.wait("@profile");
    cy.get('[data-testid="account-section-tab-household"]').click();
    cy.get('[data-testid="account-tab-parking"]').click();
    cy.wait("@pickable");
    cy.get('[data-testid="account-parking"] option').then(($opts) => {
      const texts = [...$opts].map((o) => o.textContent ?? "");
      // Wing-scoped Account menu shows numbers only (304), not "Lot A · …".
      expect(texts.some((t) => t.trim() === "304" || t.includes("304"))).to.eq(true);
      expect(texts.some((t) => t.includes("Lot A ·"))).to.eq(false);
      expect(texts.some((t) => t.includes("assigned to"))).to.eq(false);
    });
  });
});
