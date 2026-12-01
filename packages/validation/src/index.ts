import { z } from "zod";
import {
  REGISTRATION_NUMBER_MAX,
  REGISTRATION_NUMBER_MIN,
  normalizeRegistrationNumber,
} from "@society-hub/types";

export const requestOtpSchema = z.object({
  phone: z.string().min(10).max(15),
});

export const verifyOtpSchema = z.object({
  phone: z.string().min(10).max(15),
  code: z.string().min(4).max(8),
});

export const setPinSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/),
});

export const loginPinSchema = z
  .object({
    phone: z.string().min(10).max(15).optional(),
    email: z.string().trim().email().optional(),
    pin: z.string().regex(/^\d{4,6}$/),
  })
  .superRefine((value, ctx) => {
    const phone = value.phone?.trim();
    const email = value.email?.trim();
    if (!phone && !email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Phone or email is required",
        path: ["phone"],
      });
    }
  });

export const loginPasswordSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().max(200),
});

export const resetPasswordSchema = z.object({
  email: z.string().email().max(200),
  code: z.string().min(4).max(8),
  newPassword: z.string().min(8).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(8).max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(10),
});

export const selectTenantSchema = z.object({
  tenantId: z.string().uuid(),
});

export const residentTypeEnum = z.enum(["owner", "tenant", "family"]);
export const residentStatusEnum = z.enum([
  "invited",
  "pending_verification",
  "active",
  "suspended",
  "moved_out",
  "rejected",
]);
export const verificationStatusEnum = z.enum([
  "pending",
  "under_review",
  "approved",
  "rejected",
]);
export const residentDocumentTypeEnum = z.enum([
  "identity",
  "address_proof",
  "tenant_agreement",
  "police_verification",
  "other",
]);
export const familyRelationshipEnum = z.enum([
  "spouse",
  "child",
  "parent",
  "sibling",
  "other",
]);

export const residentVehicleKindEnum = z.enum(["two_wheeler", "four_wheeler"]);

export const residentVehicleSchema = z.object({
  kind: residentVehicleKindEnum,
  registrationNumber: z.preprocess(
    (v) => {
      if (v == null || (typeof v === "string" && v.trim() === "")) return null;
      if (typeof v !== "string") return v;
      const plate = normalizeRegistrationNumber(v);
      return plate.length ? plate : null;
    },
    z
      .string()
      .min(REGISTRATION_NUMBER_MIN, "Enter at least 4 letters or numbers")
      .max(REGISTRATION_NUMBER_MAX, "Use at most 16 letters or numbers")
      .regex(/^[A-Z0-9]+$/, "Use letters and numbers only. No spaces or symbols")
      .nullable(),
  ),
  parkingPurchased: z.boolean().optional().default(false),
  parkingSlot: z.string().max(32).optional().nullable(),
});

export const optionalFamilyCountSchema = z.coerce
  .number()
  .int()
  .min(0)
  .max(50)
  .optional();

/** Optional calendar date YYYY-MM-DD; not in the future; year ≥ 1900. */
export const optionalDateOfBirthSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .nullable()
    .optional()
    .superRefine((val, ctx) => {
      if (val == null) return;
      const [y, m, d] = val.split("-").map(Number);
      const parsed = new Date(Date.UTC(y!, m! - 1, d!));
      if (
        Number.isNaN(parsed.getTime()) ||
        parsed.getUTCFullYear() !== y ||
        parsed.getUTCMonth() !== m! - 1 ||
        parsed.getUTCDate() !== d
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid date" });
        return;
      }
      if (y! < 1900) {
        ctx.addIssue({ code: "custom", message: "Year must be 1900 or later" });
        return;
      }
      const today = new Date();
      const todayUtc = Date.UTC(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
      );
      if (parsed.getTime() > todayUtc) {
        ctx.addIssue({ code: "custom", message: "Date of birth cannot be in the future" });
      }
    }),
);

const startingPinSchema = z.string().regex(/^\d{4,6}$/).optional();

export const onboardResidentSchema = z
  .object({
    name: z.string().min(1).max(120),
    phone: z.string().min(10).max(15),
    flatId: z.string().uuid(),
    email: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z.string().email().max(200).optional().nullable(),
    ),
    residentType: residentTypeEnum.optional().default("owner"),
    isPrimary: z.boolean().optional().default(true),
    moveInDate: z.string().max(40).optional().nullable(),
    remarks: z.string().max(500).optional().nullable(),
    floor: z.coerce.number().int().min(0).max(200).optional().nullable(),
    parkingSlot: z.string().max(32).optional().nullable(),
    parkingSlotId: z.string().uuid().optional().nullable(),
    isOwner: z.boolean().optional(),
    editOwner: z.boolean().optional(),
    editUserId: z.string().uuid().optional(),
    emergencyContact: z.string().max(40).optional().nullable(),
    vehicleNumber: z.string().max(32).optional().nullable(),
    vehicles: z.array(residentVehicleSchema).max(50).optional(),
    pngGasConnection: z.boolean().optional(),
    adultCount: optionalFamilyCountSchema,
    childCount: optionalFamilyCountSchema,
    seniorCitizenCount: optionalFamilyCountSchema,
    /** Welcome notify only — does not create an invitation row. */
    channels: z.array(z.enum(["email", "whatsapp"])).optional(),
    /** Optional 4–6 digit PIN so residents without Gmail can sign in. */
    pin: startingPinSchema,
  });

/** Admin-side resident directory query — server-side search/filter/sort/page. */
export const residentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** Matches name, phone, email or flat number. */
  search: z.string().max(120).optional(),
  buildingId: z.string().uuid().optional(),
  wingId: z.string().uuid().optional(),
  flatId: z.string().uuid().optional(),
  residentType: residentTypeEnum.optional(),
  status: residentStatusEnum.optional(),
  verificationStatus: verificationStatusEnum.optional(),
  sort: z.enum(["name", "flat", "createdAt", "status"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
});

/** Admin flat directory query — occupancy is derived and filterable in SQL. */
export const flatListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(64).optional(),
  buildingId: z.string().uuid().optional(),
  wingId: z.string().uuid().optional(),
  occupancy: z.enum(["vacant", "owner_occupied", "tenant_occupied"]).optional(),
});

export const updateResidentSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  phone: z.string().min(10).max(15).optional(),
  email: z.string().email().max(200).optional().nullable(),
  dateOfBirth: optionalDateOfBirthSchema,
  residentType: residentTypeEnum.optional(),
  isPrimary: z.boolean().optional(),
  moveInDate: z.string().max(40).optional().nullable(),
  remarks: z.string().max(500).optional().nullable(),
  /** Staff replace this person's vehicle list immediately (no change-request). */
  vehicles: z.array(residentVehicleSchema).max(50).optional(),
  emergencyContact: z.string().max(40).optional().nullable(),
  emergencyContactName: z.string().max(120).optional().nullable(),
  emergencyContactRelation: z.string().max(40).optional().nullable(),
  emergencyContactPhone: z.string().max(20).optional().nullable(),
  pngGasConnection: z.boolean().optional(),
  adultCount: optionalFamilyCountSchema,
  childCount: optionalFamilyCountSchema,
  seniorCitizenCount: optionalFamilyCountSchema,
  parkingSlot: z.string().max(32).optional().nullable(),
  parkingSlotId: z.string().uuid().optional().nullable(),
});

/** Staff immediate edit of flat registry fields (PNG, ages, parking, maintenance). */
export const updateFlatRegistrySchema = z.object({
  floor: z.coerce.number().int().min(0).max(200).optional().nullable(),
  parkingSlot: z.string().max(32).optional().nullable(),
  parkingSlotId: z.string().uuid().optional().nullable(),
  pngGasConnection: z.boolean().optional(),
  adultCount: optionalFamilyCountSchema,
  childCount: optionalFamilyCountSchema,
  seniorCitizenCount: optionalFamilyCountSchema,
  maintenancePaise: z.number().int().min(1).optional().nullable(),
});

export const rejectResidentSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const suspendResidentSchema = z.object({
  reason: z.string().max(500).optional().nullable(),
});

export const moveOutResidentSchema = z.object({
  moveOutDate: z.string().max(40).optional().nullable(),
  reason: z.string().max(200).optional().nullable(),
  remarks: z.string().max(500).optional().nullable(),
});

export const createFamilyMemberSchema = z.object({
  name: z.string().min(1).max(120),
  relationship: familyRelationshipEnum.default("other"),
  phone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(20).optional().nullable(),
  ),
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().email().max(200).optional().nullable(),
  ),
  dateOfBirth: optionalDateOfBirthSchema,
});

export const updateFamilyMemberSchema = createFamilyMemberSchema.partial();

export const uploadDocumentMetaSchema = z.object({
  docType: residentDocumentTypeEnum.default("other"),
  documentNumber: z.string().max(64).optional().nullable(),
  expiresAt: z.string().max(40).optional().nullable(),
});

export const rejectDocumentSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const addHouseholdMemberSchema = z.object({
  name: z.string().min(1).max(120),
  /** Optional — minors / dependents may have no mobile. */
  phone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().min(10).max(15).optional().nullable(),
  ),
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().email().max(200).optional().nullable(),
  ),
  dateOfBirth: optionalDateOfBirthSchema,
});

export const createComplaintSchema = z.object({
  title: z.string().min(3).max(200),
  type: z.enum([
    "electric",
    "plumbing",
    "housekeeping",
    "security",
    "lift",
    "other",
  ]),
  typeOtherText: z.string().max(120).optional().nullable(),
  description: z.string().min(3).max(5000),
  /** Required for staff/superadmin without a resident flat link. */
  flatId: z.string().uuid().optional().nullable(),
});

export const updateComplaintStatusSchema = z
  .object({
    status: z.enum(["open", "assigned", "in_progress", "resolved", "closed"]),
    assignedToUserId: z.string().uuid().optional().nullable(),
    note: z.string().max(2000).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (
      (val.status === "resolved" || val.status === "closed") &&
      !(val.note && val.note.trim().length >= 3)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a short closing comment (at least 3 characters)",
      });
    }
  });

export const updateComplaintSchema = createComplaintSchema.omit({ flatId: true }).partial().refine(
  (val) =>
    val.title !== undefined ||
    val.type !== undefined ||
    val.description !== undefined ||
    val.typeOtherText !== undefined,
  { message: "Provide at least one field to update" },
);

export const createComplaintCommentSchema = z.object({
  body: z.string().min(1).max(2000),
  kind: z.enum(["comment", "question"]).optional().default("comment"),
});

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** When true, staff/platform users only see rows they raised (Resident mode). */
  mine: z
    .preprocess(
      (v) => v === true || v === "true" || v === "1" || v === 1,
      z.boolean(),
    )
    .optional()
    .default(false),
});

const roleEnum = z.enum([
  "superadmin",
  "chairperson",
  "admin",
  "secretary",
  "treasurer",
  "cashier",
  "committee",
  "security",
  "resident",
  "tenant",
]);

export const societyStaffRoleEnum = z.enum([
  "chairperson",
  "admin",
  "secretary",
  "treasurer",
  "cashier",
  "committee",
  "security",
]);

export const vehicleCheckQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .transform((value) => normalizeRegistrationNumber(value)),
});

export const addSocietyTeamMemberSchema = z.object({
  email: z.string().email().max(200).optional(),
  phone: z.string().min(10).max(15).optional(),
  name: z.string().min(1).max(120).optional(),
  role: societyStaffRoleEnum.default("chairperson"),
  pin: startingPinSchema,
});

export const updateSocietyTeamMemberSchema = z
  .object({
    email: z.string().email().max(200).optional(),
    phone: z.string().min(10).max(15).optional(),
    name: z.string().min(1).max(120).optional(),
    role: societyStaffRoleEnum.optional(),
  })
  .refine((d) => d.email || d.phone || d.name || d.role, {
    message: "at least one field is required",
  });

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, "Slug must be lowercase letters, numbers, hyphens");

const customDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .transform((v) =>
    v
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/:\d+$/, "")
      .replace(/\.$/, ""),
  )
  .refine((v) => !v || /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(v), "Invalid domain");

export const createSocietySchema = z.object({
  name: z.string().min(1).max(200),
  slug: slugSchema.optional().nullable(),
  customDomain: customDomainSchema.optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  city: z.string().max(120).optional().nullable(),
  pincode: z.string().max(12).optional().nullable(),
  timezone: z.string().max(64).default("Asia/Kolkata").optional(),
  chairpersonName: z.string().max(120).optional().nullable(),
  chairpersonEmail: z.string().email().max(200).optional().nullable(),
  chairpersonPhone: z.string().max(15).optional().nullable(),
  chairpersonPassword: z.string().min(8).max(128).optional(),
});

export const createBuildingSchema = z.object({
  name: z.string().min(1).max(120),
});

export const createWingSchema = z.object({
  name: z.string().min(1).max(120),
});

export const createFlatSchema = z.object({
  number: z.string().min(1).max(32),
  floor: z.number().int().min(0).max(200).optional().nullable(),
  parkingSlot: z.string().max(32).optional().nullable(),
  details: z.record(z.string(), z.string()).optional().nullable(),
});

/** Platform Manage: one flat under a tower (building), wing + floor + number (FR-ONB-3). */
export const createSocietyFlatSchema = z.object({
  /** Existing tower/building id. Prefer this when selecting from the Manage UI. */
  buildingId: z.string().uuid().optional().nullable(),
  /** Create or reuse a tower by name when `buildingId` is omitted. */
  buildingName: z.string().trim().min(1).max(120).optional().nullable(),
  wing: z.string().trim().min(1).max(120),
  floor: z.coerce.number().int().min(0).max(200),
  flatNumber: z.string().trim().min(1).max(32),
});

export const importSocietyFlatsSchema = z.object({
  /** Tower for the whole CSV batch — required in Manage UI (select or create). */
  buildingId: z.string().uuid().optional().nullable(),
  buildingName: z.string().trim().min(1).max(120).optional().nullable(),
  rows: z
    .array(
      z.object({
        wing: z.string().trim().min(1).max(120),
        floor: z.coerce.number().int().min(0).max(200),
        flatNumber: z.string().trim().min(1).max(32),
      }),
    )
    .min(1)
    .max(2000),
});

export const createSocietyBuildingSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export const createSocietyWingSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export const updateSocietyBasicsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema.optional().nullable(),
  customDomain: customDomainSchema.optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  pincode: z.string().trim().max(20).optional().nullable(),
});

export const PARKING_KINDS = ["puzzle", "open"] as const;

/** Platform Manage: puzzle (wing + number) or open (number) — FR-ONB-3b. */
export const createSocietyParkingSchema = z
  .object({
    kind: z.enum(PARKING_KINDS),
    wing: z.string().trim().max(32).optional().nullable(),
    floor: z.coerce.number().int().min(0).max(200).optional().nullable(),
    slotNumber: z.string().trim().min(1).max(32),
  })
  .superRefine((val, ctx) => {
    if (val.kind !== "puzzle") return;
    if (!val.wing) {
      ctx.addIssue({
        code: "custom",
        path: ["wing"],
        message: "Wing is required for puzzle parking",
      });
    }
  });

export const importSocietyParkingsSchema = z.object({
  rows: z.array(createSocietyParkingSchema).min(1).max(2000),
});

export const residentImportRowSchema = z
  .object({
    name: z.string().min(1).max(120),
    phone: z.string().min(10).max(15),
    email: z.string().email().max(200).optional().nullable(),
    flatNumber: z.string().min(1).max(32),
    wingName: z.string().min(1).max(120).optional().nullable(),
    floor: z.coerce.number().int().min(0).max(200).optional().nullable(),
    parkingSlot: z.string().max(32).optional().nullable(),
    isOwner: z.boolean().optional().default(true),
    residentType: residentTypeEnum.optional(),
    emergencyContact: z.string().max(40).optional().nullable(),
    vehicleNumber: z.string().max(32).optional().nullable(),
    vehicles: z.array(residentVehicleSchema).max(50).optional(),
    pngGasConnection: z.boolean().optional(),
    adultCount: optionalFamilyCountSchema,
    childCount: optionalFamilyCountSchema,
    seniorCitizenCount: optionalFamilyCountSchema,
    sendInvite: z.boolean().optional().default(false),
  });

export const residentImportSchema = z.object({
  rows: z.array(residentImportRowSchema).min(1).max(500),
  /** Send invite for newly created residents (and forceInvite updates). */
  sendInvites: z.boolean().optional().default(false),
  /** Re-send invites even when the resident already exists. */
  forceInvite: z.boolean().optional().default(false),
  /** Update floor / parking on matched flats from CSV columns. */
  updateFlats: z.boolean().optional().default(true),
  /** Create flat under an existing wing when flatNumber is missing. */
  createMissingFlats: z.boolean().optional().default(false),
  /**
   * Import the valid rows even when others fail validation. Off by default so
   * a bad file is rejected whole rather than half-applied.
   */
  allowPartial: z.boolean().optional().default(false),
});

export const createInvitationSchema = z.object({
  name: z.string().max(120).optional().nullable(),
  email: z.string().email().max(200).optional().nullable(),
  phone: z.string().max(15).optional().nullable(),
  role: roleEnum.default("resident"),
  flatId: z.string().uuid().optional().nullable(),
  residentType: residentTypeEnum.optional().nullable(),
  /** Days until the invite expires; defaults to 14. */
  expiresInDays: z.coerce.number().int().min(1).max(90).optional().default(14),
  channels: z
    .array(z.enum(["email", "whatsapp"]))
    .optional()
    .default(["email"]),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(8).max(128),
  name: z.string().min(1).max(120).optional(),
  /** Required when the invite carries no phone (OTP identity is phone-based). */
  phone: z.string().min(10).max(15).optional(),
  email: z.string().email().max(200).optional().nullable(),
});

export const invitationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(120).optional(),
  status: z.enum(["pending", "accepted", "revoked", "expired"]).optional(),
  role: roleEnum.optional(),
});

const communicationPreferencesSchema = z.object({
  inApp: z.boolean().optional(),
  push: z.boolean().optional(),
  email: z.boolean().optional(),
  whatsapp: z.boolean().optional(),
  sms: z.boolean().optional(),
});

/**
 * Self-service profile edit. Deliberately excludes flat, resident type,
 * membership status and verification status — those require an Admin.
 */
export const updateResidentProfileSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    dateOfBirth: optionalDateOfBirthSchema,
    emergencyContact: z.string().max(40).optional().nullable(),
    emergencyContactName: z.string().max(120).optional().nullable(),
    emergencyContactRelation: z.string().max(40).optional().nullable(),
    emergencyContactPhone: z.string().max(20).optional().nullable(),
    vehicleNumber: z.string().max(32).optional().nullable(),
    communicationPreferences: communicationPreferencesSchema.optional(),
    vehicles: z.array(residentVehicleSchema).max(50).optional(),
    pngGasConnection: z.boolean().optional(),
    adultCount: optionalFamilyCountSchema,
    childCount: optionalFamilyCountSchema,
    seniorCitizenCount: optionalFamilyCountSchema,
    parkingSlot: z.string().max(32).optional().nullable(),
    parkingSlotId: z.string().uuid().optional().nullable(),
    /** Monthly maintenance ₹ for this flat (stored as paise). */
    maintenancePaise: z.number().int().min(1).optional().nullable(),
  });

export const listProfileChangeRequestsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["pending", "approved", "rejected"]).default("pending"),
});

export const reviewProfileChangeRequestSchema = z.object({
  note: z.string().max(500).optional().nullable(),
});

/** Society-admin team management (distinct from the platform-only Manage flow). */
export const addTeamMemberSchema = z
  .object({
    userId: z.string().uuid().optional(),
    name: z.string().min(1).max(120).optional(),
    email: z.string().email().max(200).optional().nullable(),
    phone: z.string().min(10).max(15).optional().nullable(),
    role: societyStaffRoleEnum,
    pin: startingPinSchema,
  })
  .superRefine((val, ctx) => {
    if (!val.userId && !val.email && !val.phone) {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "Provide a userId, an email or a phone",
      });
    }
  });

export const changeTeamRoleSchema = z.object({
  fromRole: societyStaffRoleEnum,
  toRole: societyStaffRoleEnum,
});

export const generateBillsSchema = z.object({
  periodYm: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Expected YYYY-MM"),
  /**
   * Fallback when a flat has no maintenancePaise set.
   * For Monthly maintenance, prefer each flat's configured amount.
   */
  amountPaise: z.number().int().min(1).optional(),
  /** Short charge label shown on the bill (e.g. Monthly maintenance). */
  reason: z.string().trim().min(1).max(200),
  notes: z.string().max(1000).optional().nullable(),
  /** When omitted or empty, bills are generated for every flat in the society. */
  flatIds: z.array(z.string().uuid()).optional(),
  /** When true (default for Monthly maintenance), use flat.maintenancePaise first. */
  useFlatMaintenance: z.boolean().optional(),
});

/** Advance maintenance for 6 or 12 months for one flat. */
export const createAdvanceMaintenanceSchema = z.object({
  flatId: z.string().uuid(),
  months: z.union([z.literal(6), z.literal(12)]),
  /** First month covered (YYYY-MM). Defaults to current month. */
  startYm: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Expected YYYY-MM")
    .optional(),
  notes: z.string().max(1000).optional().nullable(),
});

export const voidBillSchema = z.object({
  reason: z.string().max(500).optional().nullable(),
});

export const recordPaymentSchema = z.object({
  billId: z.string().uuid().optional().nullable(),
  flatId: z.string().uuid(),
  amountPaise: z.number().int().min(1),
  method: z.enum(["razorpay", "cash", "cheque", "neft", "upi"]),
  receiptNumber: z.string().max(64).optional().nullable(),
  collectorId: z.string().uuid().optional().nullable(),
});

export const updatePaymentAccountSchema = z.object({
  upiId: z.string().max(80).optional().nullable(),
  accountName: z.string().max(120).optional().nullable(),
  accountNumber: z.string().max(40).optional().nullable(),
  ifsc: z.string().max(20).optional().nullable(),
  acceptOfflineUpi: z.boolean().optional(),
  acceptBankTransfer: z.boolean().optional(),
  acceptOfficePayment: z.boolean().optional(),
  acceptOnline: z.boolean().optional(),
});

export const fundFyQuerySchema = z.object({
  fy: z.coerce.number().int().min(2000).max(2100),
});

export const createFundCollectionSchema = z
  .object({
    fy: z.number().int().min(2000).max(2100),
    title: z.string().trim().min(1).max(200),
    notes: z.string().max(2000).optional().nullable(),
    perFlatPaise: z.number().int().min(1).optional().nullable(),
    targetPaise: z.number().int().min(1).optional().nullable(),
    acceptGpay: z.boolean().optional().default(true),
    acceptCash: z.boolean().optional().default(false),
    collectors: z.array(z.string().trim().min(1).max(120)).optional().default([]),
  })
  .superRefine((val, ctx) => {
    if (!val.acceptGpay && !val.acceptCash) {
      ctx.addIssue({
        code: "custom",
        path: ["acceptGpay"],
        message: "Turn on Google Pay and/or Cash",
      });
    }
    const names = (val.collectors ?? [])
      .map((n) => n.trim())
      .filter(Boolean);
    if (val.acceptCash && names.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectors"],
        message: "Add at least one cash collector name",
      });
    }
    if (!val.acceptCash && names.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectors"],
        message: "Collectors are only used when Cash is on",
      });
    }
  });

export const updateFundCollectionSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    notes: z.string().max(2000).optional().nullable(),
    perFlatPaise: z.number().int().min(1).optional().nullable(),
    targetPaise: z.number().int().min(1).optional().nullable(),
    acceptGpay: z.boolean().optional().default(true),
    acceptCash: z.boolean().optional().default(false),
    collectors: z.array(z.string().trim().min(1).max(120)).optional().default([]),
  })
  .superRefine((val, ctx) => {
    if (!val.acceptGpay && !val.acceptCash) {
      ctx.addIssue({
        code: "custom",
        path: ["acceptGpay"],
        message: "Turn on Google Pay and/or Cash",
      });
    }
    const names = (val.collectors ?? [])
      .map((n) => n.trim())
      .filter(Boolean);
    if (val.acceptCash && names.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectors"],
        message: "Add at least one cash collector name",
      });
    }
    if (!val.acceptCash && names.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectors"],
        message: "Collectors are only used when Cash is on",
      });
    }
  });

export const issueFundCollectionSchema = z.object({
  flatIds: z.array(z.string().uuid()).optional(),
});

export const createFundCashClaimSchema = z.object({
  collectorId: z.string().uuid(),
});

export const createFundReceiptSchema = z
  .object({
    amountPaise: z.number().int().min(1),
    donorKind: z.enum(["flat", "external"]).optional().default("external"),
    flatId: z.string().uuid().optional().nullable(),
    donorName: z.string().trim().max(200).optional().nullable(),
    donorLabel: z.string().trim().max(80).optional().nullable(),
    note: z.string().max(500).optional().nullable(),
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  })
  .superRefine((val, ctx) => {
    const kind = val.donorKind ?? "external";
    if (kind === "flat") {
      if (!val.flatId) {
        ctx.addIssue({
          code: "custom",
          path: ["flatId"],
          message: "Pick a flat for a flat-owner donation",
        });
      }
    } else {
      if (!val.donorName?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["donorName"],
          message: "Donor name is required",
        });
      }
      if (!val.donorLabel?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["donorLabel"],
          message: "Say who they are (Politician, Builder, or other)",
        });
      }
    }
  });

export const fundReductionKindEnum = z.enum([
  "security",
  "team_payment",
  "amc",
  "mandir_puja",
  "pujari_salary",
  "other",
]);

export const createFundReductionSchema = z
  .object({
    fy: z.number().int().min(2000).max(2100),
    kind: fundReductionKindEnum,
    title: z.string().trim().max(200).optional().nullable(),
    amountPaise: z.number().int().min(1),
    spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    note: z.string().max(500).optional().nullable(),
    collectionId: z.string().uuid().optional().nullable(),
    payeeUserId: z.string().uuid().optional().nullable(),
    payeeName: z.string().trim().max(200).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === "other" && !val.title?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["title"],
        message: "Title is required for Other reductions",
      });
    }
  });

export const setFundOpeningBalanceSchema = z.object({
  openingBalancePaise: z.number().int(),
});

export const fundImportRowSchema = z.object({
  fy: z.coerce.number().int().min(2000).max(2100),
  rowType: z.enum(["collection", "reduction"]),
  wing: z.string().optional().default(""),
  flatNumber: z.string().optional().default(""),
  residentName: z.string().optional().default(""),
  phone: z.string().optional().default(""),
  kind: z.string().optional().default(""),
  title: z.string().optional().default(""),
  amountRupees: z.string().optional().default(""),
  date: z.string().optional().default(""),
  note: z.string().optional().default(""),
  payeeName: z.string().optional().default(""),
});

export const fundImportSchema = z.object({
  rows: z.array(fundImportRowSchema).min(1),
});

export const reviewPaymentSchema = z.object({
  note: z.string().max(500).optional().nullable(),
});

export const razorpayWebhookSchema = z.object({
  orderId: z.string().min(1),
  paymentId: z.string().min(1),
  status: z.enum(["success", "failed"]).default("success"),
});

export const createNoticeSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  audience: z.enum(["all", "wing", "flat"]).default("all"),
  wingId: z.string().uuid().optional().nullable(),
  flatId: z.string().uuid().optional().nullable(),
  publishNow: z.boolean().optional(),
});

export const updateNoticeSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  body: z.string().min(1).max(5000).optional(),
});

/** Notices list — server-side search / sort / page. */
export const noticeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** Matches title or body. */
  search: z.string().max(120).optional(),
  /** Staff only: filter by publish state. Residents always see published. */
  status: z.enum(["published", "draft"]).optional(),
  sort: z.enum(["createdAt", "publishedAt", "title"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export const createVisitorSchema = z.object({
  flatId: z.string().uuid().optional(),
  visitorName: z.string().min(1).max(120),
  phone: z.string().max(20).optional().nullable(),
  purpose: z.string().max(200).optional().nullable(),
  expectedAt: z.string().optional().nullable(),
});

export const issueVisitorPassSchema = z.object({
  expiresAt: z.string().optional().nullable(),
  channels: z
    .array(z.enum(["sms", "whatsapp"]))
    .min(1)
    .default(["sms", "whatsapp"]),
});

export const gateVerifySchema = z
  .object({
    qrPayload: z.string().min(8).optional(),
    passToken: z.string().uuid().optional(),
    otp: z.string().regex(/^\d{4,8}$/).optional(),
  })
  .refine((v) => Boolean(v.qrPayload || v.passToken), {
    message: "qrPayload or passToken is required",
  });

export const createParkingSlotSchema = z.object({
  flatId: z.string().uuid().optional().nullable(),
  slotNumber: z.string().min(1).max(32),
  vehicleNumber: z.string().max(32).optional().nullable(),
  type: z.string().max(32).default("car").optional(),
});

export const createBookingSchema = z.object({
  facilityName: z.string().min(1).max(120),
  flatId: z.string().uuid().optional(),
  startAt: z.string(),
  endAt: z.string(),
});

export const createAssetSchema = z.object({
  name: z.string().min(1).max(200),
  category: z.string().max(80).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  nextServiceAt: z.string().optional().nullable(),
  value: z.number().int().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const updateAssetSchema = createAssetSchema.partial();

export const createVendorSchema = z.object({
  name: z.string().min(1).max(200),
  category: z.string().max(80).optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  email: z.string().email().max(200).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const updateVendorSchema = createVendorSchema.partial();

export const createEventSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  startAt: z.string().optional().nullable(),
  endAt: z.string().optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  capacity: z.number().int().min(1).optional().nullable(),
});

export const updateEventSchema = createEventSchema.partial();

export const updateBookingStatusSchema = z.object({
  status: z.enum(["pending", "confirmed", "cancelled"]),
});

export const updateSocietySettingsSchema = z.object({
  slaDays: z.number().int().min(1).max(90).optional(),
  billingDefaults: z.string().max(2000).optional().nullable(),
  status: z.enum(["active", "suspended"]).optional(),
  featureFlagsJson: z.string().max(4000).optional().nullable(),
  planId: z.string().uuid().optional().nullable(),
  slug: slugSchema.optional().nullable(),
  customDomain: customDomainSchema.optional().nullable(),
  brandingEnabled: z.boolean().optional(),
  brandColor: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Use a hex color like #1A3A65")
    .optional()
    .nullable(),
  brandSecondaryColor: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Use a hex color like #C4A880")
    .optional()
    .nullable(),
  brandTertiaryColor: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Use a hex color like #616161")
    .optional()
    .nullable(),
  brandLogoBlobPath: z.string().max(500).optional().nullable(),
  brandLogoContentType: z.string().max(120).optional().nullable(),
  brandLogoDarkBlobPath: z.string().max(500).optional().nullable(),
  brandIconBlobPath: z.string().max(500).optional().nullable(),
});

export const applyPlatformCouponSchema = z.object({
  billId: z.string().uuid(),
  code: z.string().trim().min(1).max(40),
});

export const startSocietyOnboardingSchema = z.object({
  name: z.string().min(1).max(200),
  slug: slugSchema.optional().nullable(),
  customDomain: customDomainSchema.optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  city: z.string().max(120).optional().nullable(),
  pincode: z.string().max(12).optional().nullable(),
  chairpersonName: z.string().min(1).max(120),
  chairpersonEmail: z.string().email().max(200),
  chairpersonPhone: z.string().min(10).max(15),
  chairpersonPassword: z.string().min(8).max(128),
  planId: z.string().uuid(),
});

export const applyOnboardingCouponSchema = z.object({
  resumeToken: z.string().min(16).max(128),
  code: z.string().trim().min(1).max(40),
});

export const markOnboardingOfflineSchema = z.object({
  resumeToken: z.string().min(16).max(128),
});

export const createOnboardingOrderSchema = z.object({
  resumeToken: z.string().min(16).max(128),
});

export const verifyOnboardingPaymentSchema = z.object({
  resumeToken: z.string().min(16).max(128),
  paymentReference: z.string().min(1).max(64),
  razorpayOrderId: z.string().min(1).max(120),
  razorpayPaymentId: z.string().min(1).max(120),
  razorpaySignature: z.string().min(1).max(256),
});

export const createPlatformPaymentOrderSchema = z.object({
  billId: z.string().uuid(),
  discountCode: z.string().trim().max(40).optional().nullable(),
});

export const verifyPlatformPaymentSchema = z.object({
  paymentReference: z.string().min(1).max(64),
  razorpayOrderId: z.string().min(1).max(120),
  razorpayPaymentId: z.string().min(1).max(120),
  razorpaySignature: z.string().min(1).max(256),
});

export const markPlatformBillOfflineSchema = z.object({
  billId: z.string().uuid(),
  discountCode: z.string().trim().max(40).optional().nullable(),
  note: z.string().max(500).optional().nullable(),
});

export const assignSubscriptionSchema = z.object({
  tenantId: z.string().uuid(),
  planId: z.string().uuid(),
  cycle: z.enum(["monthly", "yearly"]).default("monthly"),
});

export const createDiscountSchema = z.object({
  tenantId: z.string().uuid().optional().nullable(),
  subscriptionId: z.string().uuid().optional().nullable(),
  code: z.string().max(40).optional().nullable(),
  percentOff: z.number().int().min(1).max(100).optional().nullable(),
  flatOffPaise: z.number().int().min(1).optional().nullable(),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
});

export const generatePlatformBillSchema = z.object({
  tenantId: z.string().uuid(),
  periodYm: z.string().regex(/^\d{4}-\d{2}$/),
  amountPaise: z.number().int().min(1).optional(),
  notes: z.string().max(1000).optional().nullable(),
});

export const createAnnouncementSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  audience: z.enum(["all", "tenants"]).default("all"),
  tenantIds: z.array(z.string().uuid()).optional(),
  publishNow: z.boolean().optional(),
});

export const createSupportTicketSchema = z.object({
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
});

export const replySupportTicketSchema = z.object({
  reply: z.string().min(1).max(5000),
  close: z.boolean().optional(),
});

const templateSidMap = z.record(z.string().max(80)).optional();

export const updateWhatsAppIntegrationSchema = z.object({
  provider: z.enum(["stub", "twilio", "gupshup", "meta"]).optional(),
  dailySendCap: z.number().int().min(1).max(100_000).optional(),
  statusCallbackBaseUrl: z.string().max(300).nullable().optional(),
  twilio: z
    .object({
      accountSid: z.string().max(40).nullable().optional(),
      apiKeySid: z.string().max(40).nullable().optional(),
      apiKeySecret: z.string().max(200).nullable().optional(),
      authToken: z.string().max(200).nullable().optional(),
      whatsappFrom: z.string().max(32).nullable().optional(),
      contentSids: templateSidMap,
    })
    .optional(),
  gupshup: z
    .object({
      source: z.string().max(20).nullable().optional(),
      appName: z.string().max(80).nullable().optional(),
      apiKey: z.string().max(200).nullable().optional(),
      templateIds: templateSidMap,
    })
    .optional(),
  meta: z
    .object({
      phoneNumberId: z.string().max(40).nullable().optional(),
      token: z.string().max(500).nullable().optional(),
      appSecret: z.string().max(200).nullable().optional(),
      verifyToken: z.string().max(200).nullable().optional(),
      templateNames: templateSidMap,
    })
    .optional(),
});

export const communicationListQuerySchema = listQuerySchema.extend({
  reference: z.string().max(40).optional(),
  correlationId: z.string().max(64).optional(),
  userId: z.string().uuid().optional(),
  businessEntityId: z.string().max(64).optional(),
  providerMessageId: z.string().max(128).optional(),
  provider: z.enum(["stub", "twilio", "gupshup", "meta"]).optional(),
  status: z.string().max(32).optional(),
  templateKey: z.string().max(80).optional(),
  phone: z.string().max(20).optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
});
