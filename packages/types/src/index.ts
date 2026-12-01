export type Role =
  | "superadmin"
  | "chairperson"
  /** @deprecated Use chairperson — kept for DB/JWT backward compatibility */
  | "admin"
  | "secretary"
  | "treasurer"
  | "cashier"
  | "committee"
  | "security"
  | "resident"
  | "tenant";

export type ComplaintStatus =
  | "open"
  | "assigned"
  | "in_progress"
  | "resolved"
  | "closed";

export type ComplaintType =
  | "electric"
  | "plumbing"
  | "housekeeping"
  | "security"
  | "lift"
  | "other";

export type ApiErrorBody = {
  code: string;
  message: string;
  details?: unknown;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type UserDto = {
  id: string;
  phone: string | null;
  email: string | null;
  name: string | null;
  username: string | null;
  role: Role;
  tenantId: string;
  /** Primary / default flat for JWT + household (is_primary, then newest). */
  flatId: string | null;
  flatNumber: string | null;
  /** All currently occupied flats in this society (multi-flat owners). */
  flatIds: string[];
  flatNumbers: string[];
  hasPin: boolean;
  /** YYYY-MM-DD when set — for future birthday wishes. */
  dateOfBirth?: string | null;
};

export type ComplaintCommentKind = "comment" | "question";

export type ComplaintCommentDto = {
  id: string;
  complaintId: string;
  userId: string;
  authorName: string | null;
  body: string;
  kind: ComplaintCommentKind;
  createdAt: string;
};

export type ComplaintStatusEventDto = {
  id: string;
  fromStatus: ComplaintStatus | null;
  toStatus: ComplaintStatus;
  note: string | null;
  actorName: string | null;
  createdAt: string;
};

export type ComplaintDto = {
  id: string;
  ticketNumber: string;
  title: string;
  type: ComplaintType;
  typeOtherText: string | null;
  description: string;
  status: ComplaintStatus;
  flatId: string;
  flatNumber: string;
  residentName: string | null;
  assignedToUserId: string | null;
  slaDueAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** 1-based position among open/acknowledged tickets (null when not in queue). */
  queuePosition: number | null;
  /** How many tickets are ahead in the open queue. */
  openAheadCount: number | null;
  /** Friendly wait hint for residents (e.g. "About 2 tickets ahead"). */
  queueHint: string | null;
  attachments: ComplaintAttachmentDto[];
  comments: ComplaintCommentDto[];
  statusEvents: ComplaintStatusEventDto[];
  /** Latest resolve/close note from staff, if any. */
  closingNote: string | null;
};

export type ComplaintAttachmentDto = {
  id: string;
  contentKind: "image" | "video";
  contentType: string;
  url: string;
  byteSize: number;
};

export type FlatDto = {
  id: string;
  number: string;
  wingName: string | null;
  wingId?: string;
  buildingId?: string | null;
  buildingName?: string | null;
  floor?: number | null;
  parkingSlot?: string | null;
  pngGasConnection?: boolean;
  twoWheelerCount?: number;
  fourWheelerCount?: number;
  adultCount?: number;
  childCount?: number;
  seniorCitizenCount?: number;
  /** Monthly maintenance in paise; null when not configured. */
  maintenancePaise?: number | null;
  /** Inclusive YYYY-MM prepaid through. */
  maintenancePaidThroughYm?: string | null;
  details?: Record<string, string> | null;
};

/** Included parking per flat until society settings override this (FR-ONB-7). */
export const INCLUDED_TWO_WHEELER_PARKING = 2;
export const INCLUDED_FOUR_WHEELER_PARKING = 1;

export type ResidentVehicleKind = "two_wheeler" | "four_wheeler";

/** Uppercase letters and digits only, so "MH 43-ANB 777" matches "MH43ANB777". */
export function normalizeRegistrationNumber(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export const REGISTRATION_NUMBER_MIN = 4;
export const REGISTRATION_NUMBER_MAX = 16;

/** What the person can keep in a number field: letters and digits, nothing else. */
export function sanitizeRegistrationInput(raw: string): string {
  return normalizeRegistrationNumber(raw).slice(0, REGISTRATION_NUMBER_MAX);
}

/** Empty is allowed. A partial plate, or anything that is not letters and digits, is not. */
export function registrationNumberIssue(raw: string): string | null {
  const plate = normalizeRegistrationNumber(raw);
  if (!plate) return null;
  if (plate.length < REGISTRATION_NUMBER_MIN) {
    return "Enter at least 4 letters or numbers.";
  }
  if (plate.length > REGISTRATION_NUMBER_MAX) {
    return "Use at most 16 letters or numbers.";
  }
  return null;
}

export type VehicleEntry = "allowed" | "denied";

export type VehicleCheckMatchDto = {
  kind: ResidentVehicleKind;
  registrationNumber: string;
  flatNumber?: string;
  wing?: string | null;
  ownerName?: string | null;
  ownerPhone?: string | null;
  parkingSlot?: string | null;
};

export type VehicleCheckDto = {
  registered: boolean;
  entry: VehicleEntry;
  matches: VehicleCheckMatchDto[];
};

export type ResidentVehicleDto = {
  kind: ResidentVehicleKind;
  registrationNumber: string | null;
  parkingPurchased: boolean;
  parkingSlot: string | null;
};

/** Expand a CSV/API count into vehicle rows (no plates). Extras are purchased. */
export function vehiclesFromKindCount(
  kind: ResidentVehicleKind,
  count: number,
): Array<{
  kind: ResidentVehicleKind;
  registrationNumber: null;
  parkingPurchased: boolean;
}> {
  const n = Math.max(0, Math.floor(count));
  const included =
    kind === "two_wheeler"
      ? INCLUDED_TWO_WHEELER_PARKING
      : INCLUDED_FOUR_WHEELER_PARKING;
  return Array.from({ length: n }, (_, i) => ({
    kind,
    registrationNumber: null,
    parkingPurchased: i >= included,
  }));
}

export function vehicleParkingQuotaMessage(
  vehicles: Array<{
    kind: ResidentVehicleKind;
    parkingPurchased?: boolean;
  }>,
): string | null {
  const two = vehicles.filter((v) => v.kind === "two_wheeler");
  const four = vehicles.filter((v) => v.kind === "four_wheeler");
  for (let i = 0; i < two.length; i++) {
    if (i >= INCLUDED_TWO_WHEELER_PARKING && !two[i]!.parkingPurchased) {
      return `Two-wheeler ${i + 1} needs purchased parking (first ${INCLUDED_TWO_WHEELER_PARKING} included)`;
    }
  }
  for (let i = 0; i < four.length; i++) {
    if (i >= INCLUDED_FOUR_WHEELER_PARKING && !four[i]!.parkingPurchased) {
      return `Four-wheeler ${i + 1} needs purchased parking (first ${INCLUDED_FOUR_WHEELER_PARKING} included)`;
    }
  }
  return null;
}

export type Paginated<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
};

export type MembershipDto = {
  tenantId: string;
  societyName: string;
  role: Role;
  canUseAdminMode: boolean;
  suspended?: boolean;
};

export type SocietyDto = {
  id: string;
  name: string;
  slug?: string | null;
  customDomain?: string | null;
  address: string | null;
  city: string | null;
  pincode: string | null;
  chairpersonName: string | null;
  chairpersonEmail: string | null;
  chairpersonPhone: string | null;
  timezone: string;
  status?: "active" | "suspended";
  slaDays?: number;
  featureFlagsJson?: string | null;
  planId?: string | null;
  brandingEnabled?: boolean;
  brandColor?: string | null;
  brandSecondaryColor?: string | null;
  brandTertiaryColor?: string | null;
  brandLogoBlobPath?: string | null;
  brandLogoDarkBlobPath?: string | null;
  brandIconBlobPath?: string | null;
  brandLogoUrl?: string | null;
  createdAt: string;
};

export type BuildingDto = {
  id: string;
  name: string;
  wingCount?: number;
};

export type WingDto = {
  id: string;
  name: string;
  buildingId: string;
  flatCount?: number;
};

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type InvitationDto = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  status: InvitationStatus;
  flatId: string | null;
  flatNumber: string | null;
  residentType: ResidentType | null;
  expiresAt: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  lastSentAt: string | null;
  resendCount: number;
  createdAt: string;
  /** Only present in DEV_AUTH so testers can accept without email/SMS delivery. */
  devToken?: string;
  delivery?: {
    email?: { ok: boolean; error?: string };
    whatsapp?: { ok: boolean; error?: string };
  };
};

/** Owner / tenant / household family member, per society membership. */
export type ResidentType = "owner" | "tenant" | "family";

/** Membership lifecycle. See docs/implementation/phase-1-domain.md. */
export type ResidentStatus =
  | "invited"
  | "pending_verification"
  | "active"
  | "suspended"
  | "moved_out"
  | "rejected";

export type VerificationStatus =
  | "pending"
  | "under_review"
  | "approved"
  | "rejected";

export type ResidentDocumentType =
  | "identity"
  | "address_proof"
  | "tenant_agreement"
  | "police_verification"
  | "other";

export type FamilyRelationship =
  | "spouse"
  | "child"
  | "parent"
  | "sibling"
  | "other";

/** Derived from active memberships — never stored on `flats`. */
export type FlatOccupancyStatus = "vacant" | "owner_occupied" | "tenant_occupied";

export type CommunicationPreferences = {
  inApp: boolean;
  push: boolean;
  email: boolean;
  whatsapp: boolean;
  sms: boolean;
};

export type ResidentFlatSummaryDto = {
  id: string;
  number: string;
  wingId: string | null;
  wingName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floor: number | null;
  parkingSlot: string | null;
};

/** One row of the Admin resident directory. */
export type ResidentSummaryDto = {
  /** `residents.id` — the membership id, not the user id. */
  id: string;
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  residentType: ResidentType;
  isPrimary: boolean;
  status: ResidentStatus;
  verificationStatus: VerificationStatus;
  moveInDate: string | null;
  moveOutDate: string | null;
  flat: ResidentFlatSummaryDto | null;
  createdAt: string;
};

export type ResidentFamilyMemberDto = {
  id: string;
  residentId: string;
  name: string;
  relationship: FamilyRelationship;
  phone: string | null;
  email: string | null;
  /** YYYY-MM-DD when set — for future birthday wishes. */
  dateOfBirth: string | null;
  linkedUserId: string | null;
  createdAt: string;
};

export type ResidentDocumentDto = {
  id: string;
  residentId: string;
  docType: ResidentDocumentType;
  documentNumber: string | null;
  fileName: string;
  contentType: string;
  byteSize: number | null;
  status: VerificationStatus;
  rejectionReason: string | null;
  expiresAt: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
  uploadedAt: string;
  /** Authenticated, tenant-scoped download path — never a public blob URL. */
  downloadPath: string;
};

export type ResidentDetailDto = ResidentSummaryDto & {
  societyName: string | null;
  remarks: string | null;
  moveOutReason: string | null;
  rejectionReason: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
  roles: Role[];
  /** YYYY-MM-DD when set. */
  dateOfBirth: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  vehicleNumber: string | null;
  communicationPreferences: CommunicationPreferences;
  /** Flat registry fields when membership has a flat (for Admin edit). */
  pngGasConnection: boolean | null;
  adultCount: number | null;
  childCount: number | null;
  seniorCitizenCount: number | null;
  family: ResidentFamilyMemberDto[];
  documents: ResidentDocumentDto[];
  vehicles: ResidentVehicleDto[];
  /** Other memberships of the same person in this society (past and present). */
  otherMemberships: ResidentSummaryDto[];
};

export type FlatOccupantDto = {
  residentId: string;
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  residentType: ResidentType;
  isPrimary: boolean;
  status: ResidentStatus;
  verificationStatus: VerificationStatus;
  moveInDate: string | null;
  moveOutDate: string | null;
  familyCount: number;
};

export type FlatDetailDto = {
  id: string;
  number: string;
  wingId: string | null;
  wingName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floor: number | null;
  parkingSlot: string | null;
  pngGasConnection: boolean;
  details: Record<string, string> | null;
  /** Household age-group counts for people living on the flat (FR-ONB-9). */
  adultCount: number;
  childCount: number;
  seniorCitizenCount: number;
  maintenancePaise: number | null;
  maintenancePaidThroughYm: string | null;
  occupancyStatus: FlatOccupancyStatus;
  primaryOwner: FlatOccupantDto | null;
  /** Owner emergency / alternate contact (name · phone when set). */
  ownerEmergencyContact: string | null;
  coOwners: FlatOccupantDto[];
  tenants: FlatOccupantDto[];
  currentOccupants: FlatOccupantDto[];
  vehicles: ResidentVehicleDto[];
  documentCount: number;
};

/** A closed or open occupancy period on a flat, newest first. */
export type FlatOccupancyHistoryEntryDto = {
  residentId: string;
  userId: string;
  name: string | null;
  residentType: ResidentType;
  status: ResidentStatus;
  moveInDate: string | null;
  moveOutDate: string | null;
  moveOutReason: string | null;
  isCurrent: boolean;
};

/** One row of the Admin flat directory. */
export type FlatOccupancySummaryDto = {
  id: string;
  number: string;
  wingId: string | null;
  wingName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floor: number | null;
  parkingSlot: string | null;
  occupantCount: number;
  occupancyStatus: FlatOccupancyStatus;
};

export type OccupancyStatsDto = {
  totalFlats: number;
  occupiedFlats: number;
  vacantFlats: number;
  ownerOccupiedFlats: number;
  tenantOccupiedFlats: number;
  totalResidents: number;
  activeResidents: number;
  pendingVerification: number;
  pendingInvitations: number;
  movedOut: number;
};

export type ProfileChangeRequestKind =
  | "profile"
  | "household_add"
  | "household_update"
  | "household_remove";

export type ProfileChangeRequestStatus = "pending" | "approved" | "rejected";

export type ProfileChangeRequestDto = {
  id: string;
  kind: ProfileChangeRequestKind;
  status: ProfileChangeRequestStatus;
  proposed: Record<string, unknown>;
  /**
   * Live values for keys in `proposed` (staff list only) so reviewers can
   * compare before approve / reject. Null when not loaded or N/A.
   */
  current?: Record<string, unknown> | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  /** Present on staff list rows. */
  userId?: string;
  requesterName?: string | null;
  flatNumber?: string | null;
};

export type ResidentProfileDto = {
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  /** YYYY-MM-DD when set — for future birthday wishes. */
  dateOfBirth: string | null;
  /** @deprecated Legacy free-text field; prefer the structured fields below. */
  emergencyContact: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  vehicleNumber: string | null;
  communicationPreferences: CommunicationPreferences;
  vehicles: ResidentVehicleDto[];
  societyName: string | null;
  /** The signed-in user's active membership in the current society. */
  membership: {
    id: string;
    residentType: ResidentType;
    isPrimary: boolean;
    status: ResidentStatus;
    verificationStatus: VerificationStatus;
    rejectionReason: string | null;
    moveInDate: string | null;
    moveOutDate: string | null;
  } | null;
  family: ResidentFamilyMemberDto[];
  documents: ResidentDocumentDto[];
  flat: {
    id: string;
    number: string;
    wingName: string | null;
    buildingName: string | null;
    floor: number | null;
    parkingSlot: string | null;
    pngGasConnection: boolean;
    adultCount: number;
    childCount: number;
    seniorCitizenCount: number;
    twoWheelerCount: number;
    fourWheelerCount: number;
    maintenancePaise: number | null;
    maintenancePaidThroughYm: string | null;
    isOwner: boolean;
  } | null;
  /** Latest pending registry change for this user, if any. */
  pendingChangeRequest: ProfileChangeRequestDto | null;
};

export type PaymentMethod = "razorpay" | "cash" | "cheque" | "neft" | "upi";
export type PaymentStatus = "pending" | "success" | "failed";

export type PaymentAccountDto = {
  upiId: string | null;
  accountName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  qrUrl: string | null;
  acceptOfflineUpi: boolean;
  acceptBankTransfer: boolean;
  acceptOfficePayment: boolean;
  acceptOnline: boolean;
};

export type PaymentDto = {
  id: string;
  billId: string | null;
  flatId: string;
  flatNumber: string | null;
  amountPaise: number;
  method: PaymentMethod;
  status: PaymentStatus;
  receiptNumber: string | null;
  proofUrl: string | null;
  reviewNote: string | null;
  collectorId: string | null;
  collectorName: string | null;
  createdAt: string;
};

export type BillStatus = "draft" | "issued" | "paid" | "void" | "corrected";

export type BillLineItemDto = {
  id: string;
  label: string;
  amountPaise: number;
};

/** Current flat resident shown on bill detail (owner / occupants). */
export type BillResidentDto = {
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  residentType: ResidentType;
  isPrimary: boolean;
};

export type BillDto = {
  id: string;
  flatId: string;
  flatNumber: string;
  periodYm: string;
  amountPaise: number;
  status: BillStatus;
  notes: string | null;
  createdAt: string;
  /** Advance maintenance covers through this YYYY-MM when paid. */
  coversThroughYm?: string | null;
  /** Null for maintenance; set when the bill belongs to a fund collection. */
  collectionId?: string | null;
  collectionTitle?: string | null;
  /** Present on `GET /v1/bills/:id` — charge breakdown for this bill. */
  lineItems?: BillLineItemDto[];
  /** Present on `GET /v1/bills/:id` — payments linked to this bill. */
  payments?: PaymentDto[];
  /** Present on `GET /v1/bills/:id` — primary owner of the flat, if any. */
  owner?: BillResidentDto | null;
  /** Present on `GET /v1/bills/:id` — other current occupants (excludes owner). */
  occupants?: BillResidentDto[];
};

export type FundChargeStatus = "unpaid" | "awaiting" | "received" | "rejected";

export type FundReductionKind =
  | "security"
  | "team_payment"
  | "amc"
  | "mandir_puja"
  | "pujari_salary"
  | "other";

export type FundCollectionStatus = "open" | "closed";

export type FundCollectorDto = {
  id: string;
  name: string;
  sortOrder: number;
};

export type FundDonorKind = "flat" | "external";

export type FundCollectionCardDto = {
  id: string;
  title: string;
  fyStartYear: number;
  status: FundCollectionStatus;
  perFlatPaise: number | null;
  targetPaise: number | null;
  issuedPaise: number;
  collectedPaise: number;
  awaitingPaise: number;
  outstandingPaise: number;
  donationsPaise: number;
  /** False when bills, donations, or linked reductions exist — blocks edit/delete. */
  hasEntries: boolean;
};

export type FundInflowSliceDto = {
  key: string;
  label: string;
  amountPaise: number;
  targetPaise: number | null;
};

export type FundReductionSliceDto = {
  kind: FundReductionKind | "other_title";
  label: string;
  amountPaise: number;
};

export type FundMonthPointDto = {
  /** YYYY-MM within the FY (April–March). */
  periodYm: string;
  label: string;
  receivedPaise: number;
  reducedPaise: number;
};

export type FundReductionDto = {
  id: string;
  fyStartYear: number;
  collectionId: string | null;
  collectionTitle: string | null;
  kind: FundReductionKind;
  title: string;
  amountPaise: number;
  spentOn: string;
  note: string | null;
  payeeUserId: string | null;
  payeeName: string | null;
  createdAt: string;
};

export type FundReceiptDto = {
  id: string;
  collectionId: string;
  amountPaise: number;
  donorKind: FundDonorKind;
  flatId: string | null;
  flatNumber: string | null;
  donorName: string | null;
  donorLabel: string | null;
  note: string | null;
  receivedOn: string;
  createdAt: string;
};

export type FundChargeRowDto = {
  billId: string;
  flatId: string;
  flatNumber: string;
  wingName: string | null;
  periodYm: string;
  amountPaise: number;
  status: FundChargeStatus;
  pendingPaymentId: string | null;
  collectionId: string | null;
  collectionTitle: string | null;
  residentName: string | null;
  reviewNote: string | null;
  /** Method of the pending or latest relevant payment, when known. */
  paymentMethod: PaymentMethod | null;
  collectorName: string | null;
};

export type FundSummaryDto = {
  fyStartYear: number;
  fyLabel: string;
  openingBalancePaise: number;
  maintenanceCollectedPaise: number;
  collectionsCollectedPaise: number;
  receiptsPaise: number;
  collectedPaise: number;
  awaitingPaise: number;
  reductionsPaise: number;
  closingBalancePaise: number;
  collections: FundCollectionCardDto[];
  inflows: FundInflowSliceDto[];
  reductionsByKind: FundReductionSliceDto[];
  months: FundMonthPointDto[];
  yourDuesPaise: number;
  paidToYouPaise: number;
};

export type FundReportDto = FundSummaryDto & {
  reductions: FundReductionDto[];
  flatAppendix: FundChargeRowDto[] | null;
  yourCharges: FundChargeRowDto[];
  paidToYou: FundReductionDto[];
};

export type FundCollectionDetailDto = {
  id: string;
  title: string;
  notes: string | null;
  fyStartYear: number;
  status: FundCollectionStatus;
  perFlatPaise: number | null;
  targetPaise: number | null;
  acceptGpay: boolean;
  acceptCash: boolean;
  collectors: FundCollectorDto[];
  issuedPaise: number;
  collectedPaise: number;
  awaitingPaise: number;
  outstandingPaise: number;
  donationsPaise: number;
  receipts: FundReceiptDto[];
  reductions: FundReductionDto[];
  /** Staff: all flats. Resident: only own flat when billed. */
  charges: FundChargeRowDto[];
};

export type FundMaintenanceDto = {
  fyStartYear: number;
  billedPaise: number;
  collectedPaise: number;
  awaitingPaise: number;
  outstandingPaise: number;
  charges: FundChargeRowDto[];
};

export type FundImportRowDto = {
  fy: number;
  rowType: "collection" | "reduction";
  wing: string;
  flatNumber: string;
  residentName: string;
  phone: string;
  kind: string;
  title: string;
  amountRupees: string;
  date: string;
  note: string;
  payeeName: string;
};

export type FundImportResultDto = {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
};

export type ReceiptDto = {
  receiptNumber: string;
  paymentId: string;
  flatNumber: string;
  amountPaise: number;
  method: PaymentMethod;
  paidAt: string;
};

export type NoticeAudience = "all" | "wing" | "flat";

export type NoticeAttachmentDto = {
  id: string;
  contentKind: "image" | "video";
  contentType: string;
  url: string;
  byteSize: number;
};

export type NoticeDto = {
  id: string;
  title: string;
  body: string;
  audience: NoticeAudience;
  wingId: string | null;
  flatId: string | null;
  publishedAt: string | null;
  unpublishedAt: string | null;
  createdAt: string;
  attachments: NoticeAttachmentDto[];
};

export type NotificationDto = {
  id: string;
  title: string;
  body: string;
  kind: string;
  readAt: string | null;
  linkPath: string | null;
  createdAt: string;
};

export type AuditLogDto = {
  id: string;
  actorUserId: string;
  actorName: string | null;
  action: string;
  message?: string | null;
  entityType: string;
  entityId: string;
  meta: string | null;
  createdAt: string;
};

/** Fassport-style activity event (platform / entity history). */
export type ActivityEventDto = {
  id: string;
  tenantId: string;
  societyName: string | null;
  actorUserId: string;
  actorName: string | null;
  action: string;
  message: string | null;
  entityType: string;
  entityId: string;
  meta: string | null;
  createdAt: string;
};

export type PlatformUserMembershipDto = {
  tenantId: string;
  societyName: string;
  role: Role;
};

export type PlatformUserDto = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  username: string | null;
  memberships: PlatformUserMembershipDto[];
  createdAt: string;
  lastActivityAt: string | null;
};

export type ResidentImportRowError = {
  row: number;
  /** Flat number from the offending row, when it could be read. */
  flatNumber?: string | null;
  field?: string | null;
  message: string;
};

export type ResidentImportResultDto = {
  total: number;
  created: number;
  updated: number;
  invited: number;
  skipped: number;
  unchanged: number;
  errors: ResidentImportRowError[];
};

export type ResidentImportPreviewRowDto = {
  row: number;
  name: string;
  phone: string;
  email: string | null;
  flatNumber: string;
  wingName: string | null;
  residentType: ResidentType;
  /** What the import will do to this row if confirmed. */
  action: "create" | "update" | "unchanged" | "skip";
  flatExists: boolean;
  errors: string[];
  warnings: string[];
};

export type ResidentImportPreviewDto = {
  total: number;
  valid: number;
  invalid: number;
  willCreate: number;
  willUpdate: number;
  willSkip: number;
  unchanged: number;
  rows: ResidentImportPreviewRowDto[];
};

export type SocietyFlatInput = {
  wing: string;
  floor: number;
  flatNumber: string;
};

export type ParkingKind = "puzzle" | "open";

export type SocietyParkingInput = {
  kind: ParkingKind;
  wing: string | null;
  floor: number | null;
  slotNumber: string;
};

export type SocietyFlatImportResultDto = {
  created: number;
  updated: number;
  skipped: number;
  errors: ResidentImportRowError[];
};

export type TeamMemberDto = {
  userId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
};

export type SocietyResidentDto = {
  userId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  /** YYYY-MM-DD when set. */
  dateOfBirth?: string | null;
  flatId: string;
  flatNumber: string;
  wingName: string | null;
  isOwner: boolean;
};

export type VisitorPassStatus = "none" | "issued" | "used" | "expired" | "revoked";

export type VisitorDto = {
  id: string;
  flatId: string;
  flatNumber: string | null;
  visitorName: string;
  phone: string | null;
  purpose: string | null;
  expectedAt: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  passStatus: VisitorPassStatus;
  passToken: string | null;
  expiresAt: string | null;
  passIssuedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
};

export type VisitorPassIssueDto = {
  visitor: VisitorDto;
  qrPayload: string;
  otp: string;
  expiresAt: string;
};

export type GatePassPreviewDto = {
  passToken: string;
  visitorName: string;
  flatNumber: string | null;
  purpose: string | null;
  expiresAt: string | null;
  passStatus: VisitorPassStatus;
  phone: string | null;
};

export type ParkingSlotDto = {
  id: string;
  flatId: string | null;
  flatNumber: string | null;
  slotNumber: string;
  vehicleNumber: string | null;
  type: string;
  kind: ParkingKind;
  wing: string | null;
  floor: number | null;
  createdAt: string;
};

export type BookingStatus = "pending" | "confirmed" | "cancelled";

export type BookingDto = {
  id: string;
  facilityName: string;
  flatId: string;
  startAt: string;
  endAt: string;
  status: BookingStatus;
  createdAt: string;
};

export type AssetDto = {
  id: string;
  name: string;
  category: string | null;
  location: string | null;
  purchaseDate: string | null;
  nextServiceAt?: string | null;
  value: number | null;
  notes: string | null;
  createdAt: string;
};

export type VendorDto = {
  id: string;
  name: string;
  category: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  createdAt: string;
};

export type EventDto = {
  id: string;
  title: string;
  description: string | null;
  startAt: string | null;
  endAt: string | null;
  location: string | null;
  capacity?: number | null;
  rsvpCount?: number;
  iAmGoing?: boolean;
  createdAt: string;
};

export type PlatformPlanDto = {
  id: string;
  code: string;
  name: string;
  monthlyFeePaise: number;
  modulesJson: string | null;
  flatHint: number | null;
};

export type PlatformSubscriptionDto = {
  id: string;
  tenantId: string;
  planId: string;
  planName?: string;
  cycle: "monthly" | "yearly";
  status: "active" | "cancelled" | "expired";
  startsAt: string;
  endsAt: string | null;
};

export type PlatformDiscountDto = {
  id: string;
  tenantId: string | null;
  subscriptionId: string | null;
  code: string | null;
  percentOff: number | null;
  flatOffPaise: number | null;
  startsAt: string | null;
  endsAt: string | null;
};

export type PlatformBillDto = {
  id: string;
  tenantId: string;
  societyName?: string;
  periodYm: string;
  amountPaise: number;
  status: "issued" | "paid" | "void";
  notes: string | null;
  createdAt: string;
};

export type PlatformAnnouncementDto = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "tenants";
  publishedAt: string | null;
  createdAt: string;
};

export type SupportTicketDto = {
  id: string;
  tenantId: string;
  societyName?: string;
  subject: string;
  body: string;
  status: "open" | "closed";
  reply: string | null;
  openedByUserId: string;
  createdAt: string;
};

export type SocietyOnboardingDto = {
  id: string;
  status: "started" | "payment_pending" | "paid" | "provisioned" | "failed";
  name: string;
  slug: string;
  customDomain: string | null;
  planId: string;
  originalAmountPaise: number;
  dueAmountPaise: number;
  discountCode: string | null;
  currency: "INR";
  societyId: string | null;
  clientAppUrl: string | null;
  resumeToken?: string;
  razorpayConfigured: boolean;
  keyId: string | null;
  offlineOnly: boolean;
};

export type IntegrationHealthDto = {
  otpConfigured: boolean;
  emailConfigured: boolean;
  storageLocal: boolean;
  razorpayWebhookConfigured: boolean;
  googleSsoConfigured: boolean;
};

export type WhatsAppIntegrationDto = {
  provider: "stub" | "twilio" | "gupshup" | "meta";
  dailySendCap: number;
  statusCallbackBaseUrl: string;
  twilio: {
    accountSid: string;
    apiKeySid: string;
    whatsappFrom: string;
    apiKeySecretSet: boolean;
    authTokenSet: boolean;
    contentSids: Record<string, string>;
  };
  gupshup: {
    source: string;
    appName: string;
    apiKeySet: boolean;
    templateIds: Record<string, string>;
  };
  meta: {
    phoneNumberId: string;
    tokenSet: boolean;
    appSecretSet: boolean;
    verifyTokenSet: boolean;
    templateNames: Record<string, string>;
  };
};

export type CommunicationListItemDto = {
  id: string;
  communicationReference: string;
  correlationId: string;
  userId: string | null;
  channel: string;
  provider: string;
  templateKey: string;
  status: string;
  providerMessageId: string | null;
  businessEntityType: string;
  businessEntityId: string;
  businessEventType: string;
  recipientMasked: string;
  errorCategory: string | null;
  requestedAt: string;
  createdAt: string;
};

export type CommunicationTimelineDto = CommunicationListItemDto & {
  events: Array<{
    at: string;
    kind: string;
    status: string;
    detail: string | null;
  }>;
};

export type DashboardStatsDto = {
  openComplaints: number;
  totalComplaints: number;
  duesOutstandingPaise: number;
  upcomingBookings: number;
  publishedNotices: number;
  unreadNotifications: number;
  /** Society-wide occupancy roll-up; null in Resident mode. */
  occupancy: OccupancyStatsDto | null;
  /** Current Indian FY fund snapshot (society-wide for both modes). */
  fundFyStartYear: number;
  fundFyLabel: string;
  fundClosingBalancePaise: number;
  fundCollectedPaise: number;
  fundReductionsPaise: number;
  fundAwaitingPaise: number;
  fundYourDuesPaise: number;
  fundPaidToYouPaise: number;
};

/** Staff checklist before sharing the Client App with a larger audience. */
export type PilotReadinessDto = {
  flatCount: number;
  activeResidentCount: number;
  vehicleWithPlateCount: number;
  securityRoleCount: number;
  residentsWithoutPinOrEmail: number;
  ready: boolean;
  blockers: string[];
};
