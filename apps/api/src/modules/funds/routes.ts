import { Elysia } from "elysia";
import {
  createFundCashClaimSchema,
  createFundCollectionSchema,
  createFundReceiptSchema,
  createFundReductionSchema,
  fundFyQuerySchema,
  fundImportSchema,
  issueFundCollectionSchema,
  setFundOpeningBalanceSchema,
  updateFundCollectionSchema,
} from "@society-hub/validation";
import {
  authPlugin,
  isStaffRole,
  requireAuth,
  requireSocietyStaff,
} from "../../lib/auth-context";
import {
  addReceipt,
  addReduction,
  buildFundReport,
  buildFundSummary,
  buildImportTemplateCsv,
  closeCollection,
  createCollection,
  deleteCollection,
  getCollectionDetail,
  getMaintenanceLedger,
  importFundRows,
  issueCollection,
  listMyReductions,
  setOpeningBalance,
  submitCashClaim,
  updateCollection,
  voidReduction,
} from "./service";

export const fundRoutes = new Elysia({ prefix: "/v1/funds" })
  .use(authPlugin)
  .get("/summary", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    const { fy } = fundFyQuerySchema.parse(query);
    return buildFundSummary(claims.tenantId, fy, {
      flatId: claims.flatId,
      userId: claims.sub,
    });
  })
  .get("/report", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    const { fy } = fundFyQuerySchema.parse(query);
    const staff = isStaffRole(claims.role);
    return buildFundReport(claims.tenantId, fy, {
      includeFlatAppendix: staff,
      flatId: claims.flatId,
      userId: claims.sub,
    });
  })
  .get("/maintenance", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    const { fy } = fundFyQuerySchema.parse(query);
    const staff = isStaffRole(claims.role);
    return getMaintenanceLedger(
      claims.tenantId,
      fy,
      staff ? null : claims.flatId,
    );
  })
  .post("/collections", async ({ auth, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = createFundCollectionSchema.parse(body);
    return createCollection(claims.tenantId, claims.sub, parsed);
  })
  .get("/collections/:id", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    const staff = isStaffRole(claims.role);
    return getCollectionDetail(claims.tenantId, params.id, {
      isStaff: staff,
      flatId: claims.flatId,
    });
  })
  .patch("/collections/:id", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = updateFundCollectionSchema.parse(body);
    return updateCollection(claims.tenantId, claims.sub, params.id, parsed);
  })
  .delete("/collections/:id", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    return deleteCollection(claims.tenantId, claims.sub, params.id);
  })
  .post("/collections/:id/issue", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = issueFundCollectionSchema.parse(body ?? {});
    return issueCollection(
      claims.tenantId,
      claims.sub,
      params.id,
      parsed.flatIds,
    );
  })
  .post("/collections/:id/receipts", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = createFundReceiptSchema.parse(body);
    return addReceipt(claims.tenantId, claims.sub, params.id, parsed);
  })
  .post("/collections/:id/cash-claims", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    const parsed = createFundCashClaimSchema.parse(body);
    return submitCashClaim(
      claims.tenantId,
      claims.sub,
      claims.flatId,
      params.id,
      parsed.collectorId,
    );
  })
  .post("/collections/:id/close", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    return closeCollection(claims.tenantId, claims.sub, params.id);
  })
  .post("/reductions", async ({ auth, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = createFundReductionSchema.parse(body);
    return addReduction(claims.tenantId, claims.sub, {
      ...parsed,
      kind: parsed.kind,
    });
  })
  .delete("/reductions/:id", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    return voidReduction(claims.tenantId, claims.sub, params.id);
  })
  .get("/reductions/mine", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    const { fy } = fundFyQuerySchema.parse(query);
    return listMyReductions(claims.tenantId, claims.sub, fy);
  })
  .put("/years/:fy", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const fy = Number(params.fy);
    const parsed = setFundOpeningBalanceSchema.parse(body);
    return setOpeningBalance(
      claims.tenantId,
      claims.sub,
      fy,
      parsed.openingBalancePaise,
    );
  })
  .get("/import/template", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const { fy } = fundFyQuerySchema.parse(query);
    const csv = await buildImportTemplateCsv(claims.tenantId, fy);
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="funds-fy-${fy}.csv"`,
      },
    });
  })
  .post("/import", async ({ auth, body }) => {
    const claims = requireAuth(auth);
    requireSocietyStaff(claims);
    const parsed = fundImportSchema.parse(body);
    return importFundRows(claims.tenantId, claims.sub, parsed.rows);
  });
