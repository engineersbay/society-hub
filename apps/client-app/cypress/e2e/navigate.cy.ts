describe("Resident sidebar navigation", () => {
  beforeEach(() => {
    // Any list endpoint we haven't explicitly mocked should degrade gracefully to empty.
    // Registered first so more specific intercepts below (and inside loginAsResident) take
    // priority — Cypress resolves overlapping intercepts last-registered-first.
    cy.intercept("GET", "**/v1/**", { statusCode: 200, body: [] });
    cy.loginAsResident();
    cy.intercept("GET", "**/v1/complaints*", {
      statusCode: 200,
      body: { items: [], page: 1, limit: 4, total: 0 },
    });
    cy.intercept("GET", "**/v1/dashboard/stats*", {
      statusCode: 200,
      body: {
        openComplaints: 1,
        totalComplaints: 3,
        duesOutstandingPaise: 250000,
        upcomingBookings: 0,
        publishedNotices: 2,
        unreadNotifications: 1,
        occupancy: null,
        fundFyStartYear: 2025,
        fundFyLabel: "FY 2025–26",
        fundClosingBalancePaise: 100000,
        fundCollectedPaise: 200000,
        fundReductionsPaise: 100000,
        fundAwaitingPaise: 0,
        fundYourDuesPaise: 5000,
        fundPaidToYouPaise: 0,
      },
    });
    cy.intercept("GET", "**/v1/funds/summary*", {
      statusCode: 200,
      body: {
        fyStartYear: 2025,
        fyLabel: "FY 2025–26",
        openingBalancePaise: 0,
        maintenanceCollectedPaise: 200000,
        collectionsCollectedPaise: 0,
        receiptsPaise: 0,
        collectedPaise: 200000,
        awaitingPaise: 0,
        reductionsPaise: 100000,
        closingBalancePaise: 100000,
        collections: [],
        inflows: [{ key: "maintenance", label: "Maintenance", amountPaise: 200000, targetPaise: null }],
        reductionsByKind: [],
        months: Array.from({ length: 12 }, (_, i) => ({
          periodYm: `2025-04`,
          label: ["Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec","Jan","Feb","Mar"][i],
          receivedPaise: 0,
          reducedPaise: 0,
        })),
        yourDuesPaise: 5000,
        paidToYouPaise: 0,
      },
    });
    cy.intercept("GET", "**/v1/funds/reductions/mine*", {
      statusCode: 200,
      body: [],
    });
  });

  it("loads Dashboard, Bills, Payments, Funds and Notices from the sidebar", () => {
    cy.visit("/dashboard");
    cy.contains("h1", "Hello").should("be.visible");
    cy.get('[data-testid="dashboard-fund-strip"]').should("be.visible");

    cy.get('nav a[href="/bills"]').click();
    cy.url().should("include", "/bills");
    cy.contains("h1", "Bills").should("be.visible");

    cy.get('nav a[href="/payments"]').click();
    cy.url().should("include", "/payments");
    cy.contains("h1", "Payments").should("be.visible");

    cy.get('nav a[href="/funds"]').click();
    cy.url().should("include", "/funds");
    cy.contains("h1", "Funds").should("be.visible");
    cy.get('[data-testid="funds-closing"]').should("be.visible");
    cy.get('[data-testid="funds-start-collection"]').should("not.exist");
    cy.get('[data-testid="funds-add-reduction"]').should("not.exist");
    cy.get('[data-testid="funds-your-dues"]').should("contain", "Your dues");

    cy.get('nav a[href="/notices"]').click();
    cy.url().should("include", "/notices");
    cy.contains("h1", "Notices").should("be.visible");
  });
});
