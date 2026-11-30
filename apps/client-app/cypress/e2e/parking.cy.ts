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
  it("lists free lots from every parking wing (not only the flat building wing)", () => {
    cy.loginAsResident();
    cy.intercept("GET", "**/v1/profile", {
      statusCode: 200,
      body: {
        userId: "u1",
        emergencyContact: null,
        vehicleNumber: null,
        societyName: "Demo Society",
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
          id: "a102",
          kind: "puzzle",
          wing: "A",
          slotNumber: "102",
          flatId: null,
          flatNumber: null,
        },
        {
          id: "b201",
          kind: "puzzle",
          wing: "B",
          slotNumber: "201",
          flatId: null,
          flatNumber: null,
        },
      ],
    }).as("pickable");

    cy.visit("/account");
    cy.wait("@profile");
    cy.get('[data-testid="account-wing-name"]').should("contain", "C");
    cy.contains("Flat wing").should("exist");
    cy.contains("Parking lot").should("exist");
    cy.get('[data-testid="account-section-tab-household"]').click();
    cy.get('[data-testid="account-tab-parking"]').click();
    cy.wait("@pickable");
    cy.get('[data-testid="account-parking"] option').then(($opts) => {
      const texts = [...$opts].map((o) => o.textContent ?? "");
      expect(texts.some((t) => t.includes("304"))).to.eq(true);
      expect(texts.some((t) => t.includes("Lot A"))).to.eq(true);
      expect(texts.some((t) => t.includes("Lot B"))).to.eq(true);
      expect(texts.some((t) => t.includes("assigned to"))).to.eq(false);
    });
    cy.get('[data-testid="account-parking-hint"]').should(
      "contain",
      "Parking wing is not the same as flat wing",
    );
  });
});
