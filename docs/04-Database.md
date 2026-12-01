# Database

**Document:** 04-Database  
**Product:** SocietyHub  
**Version:** 1.0  
**Related:** [Architecture](03-Architecture.md), [PRD](02-PRD.md)

## 1. Principles

- **MySQL 8** via **Drizzle ORM** (lightweight locally via Docker; Azure Database for MySQL in cloud)
- **Multi-tenant:** every business table has `tenant_id`
- **Soft delete:** `is_deleted` (default queries exclude deleted)
- **Audit columns** on all tables (below)
- No cross-tenant foreign keys that leak data across societies

## 2. Standard columns (all tables)

| Column | Notes |
|--------|--------|
| `id` | CHAR(36) UUID string primary key |
| `tenant_id` | Society tenant; indexed; required on business tables (`users` may be global with membership via roles/residents) |
| `created_at` | DATETIME(3) UTC |
| `created_by` | user id nullable for system |
| `updated_at` | DATETIME(3) UTC |
| `updated_by` | user id nullable |
| `is_deleted` | boolean default false |

> Platform-level `users` may omit society-only semantics; membership and roles always carry `tenant_id`.

## 3. Core tables

### Hierarchy and tenancy

| Table | Purpose |
|-------|---------|
| `societies` | Tenant root (id often equals or maps to `tenant_id`) |
| `buildings` | Buildings within society |
| `wings` | Wings within building |
| `flats` | Flats within wing |
| `parking_slots` | Society parking inventory: puzzle (wing + number) or open (number). Optional link to a flat. |
| `resident_vehicles` | Registered two-wheelers / four-wheelers per resident (parking included vs purchased) |
| `society_settings` | SLA days, billing defaults, notification prefs |

### Identity and residents

| Table | Purpose |
|-------|---------|
| `users` | Login identity (phone, email, google subject). **Global — no `tenant_id`.** |
| `otp_challenges` | OTP request/verify records |
| `user_roles` | Role per user per tenant |
| `residents` | **Society membership + flat occupancy period** — see §5. One active owner per flat (`is_owner`). |
| `resident_profiles` | Per-society profile: emergency contact, vehicle note, channel preferences |
| `profile_change_requests` | Resident-submitted registry edits awaiting staff approve/reject |
| `resident_family_members` | Household members of a membership (may have no login) |
| `verification_documents` | Metadata + blob path + review state for verification docs |
| `invitations` | Pending/accepted/revoked/expired invitations, with flat and resident type |

> The name `resident_documents` used by earlier drafts of this document is **not** a table —
> `verification_documents` is the implementation.

### Complaints

| Table | Purpose |
|-------|---------|
| `complaints` | Ticket, status, assignee, SLA due |
| `complaint_comments` | Thread (`kind` = `comment` or `question`) |
| `complaint_attachments` | Blob references |

### Billing and payments

| Table | Purpose |
|-------|---------|
| `bills` | Period bill per flat; optional `collection_id` for a fund collection (null = maintenance) |
| `bill_line_items` | Line amounts/descriptions |
| `payments` | Offline UPI proof (pending review), resident cash claim (pending), or staff-recorded cash/cheque/NEFT; optional `import_key` for fund CSV; optional `collector_id` / `collector_name` when paid to a named cash collector |

### Society funds (financial year book)

Indian FY starts 1 April. `fy_start_year` 2025 means FY 2025–26.

| Table | Purpose |
|-------|---------|
| `fund_collections` | Named collection thread (annual fund, sports, festival) for a FY; `accept_gpay` / `accept_cash` method flags |
| `fund_collection_collectors` | Named people who may receive cash for a collection (`collection_id`, `name`, `sort_order`) |
| `fund_receipts` | Extra / donation receipts against a collection (staff-entered; counts as received); `donor_kind` flat\|external, optional `flat_id`, `donor_label` |
| `fund_reductions` | Money out: security pay, team payment, AMC, mandir puja, pujari salary, or `other` with typed title; optional payee |
| `fund_years` | One row per society per FY — opening balance on 1 April |

Society payment method flags on `societies`: `accept_offline_upi`, `accept_bank_transfer`, `accept_office_payment` (default true), `accept_online` (default false; reserved).

### Notices and notifications

| Table | Purpose |
|-------|---------|
| `notices` | Published content + targeting |
| `notice_attachments` | Image/video blob refs for notices |
| `notice_reads` | User/notice read receipts |
| `notifications` | In-app notification inbox |
| `communication_transactions` | Outbound WhatsApp ledger (reference, idempotency, status). Not SMS. |
| `communication_attempts` | One row per provider HTTP call. No message body or secrets. |
| `communication_provider_events` | Status callbacks, deduped by provider + message id + status + timestamp. |
| `platform_integration_config` | Platform WhatsApp provider and encrypted credentials. No `tenant_id`. |
| `complaint_status_events` | Status transition history on a complaint |

### Audit

| Table | Purpose |
|-------|---------|
| `audit_logs` | Actor, entity, action, payload/diff, timestamp |

## 4. Relationships

### 4.1 How relations build (setup order)

Physical inventory is created **before** people attach to it. Occupancy is **derived** from `residents` rows (`active_key IS NOT NULL`); it is never stored on `flats`.

```text
1. societies                          tenant root (tenant_id ≈ society id)
2. buildings → wings → flats          physical units (CSV / Setup)
3. parking_slots                      lot inventory; optional flat_id when assigned
4. users                              global login identity (no tenant_id)
5. user_roles                         staff/resident role inside a society
6. residents                          membership + occupancy period (user ↔ flat)
7. invitations / onboard CSV          create or link people onto flats
8. complaints, bills, notices…        day-to-day ops hang off flats / users / society
```

**Mental model**

| Layer | Tables | Meaning |
|-------|--------|---------|
| Tenancy | `societies` | One society = one `tenant_id` scope |
| Structure | `buildings` → `wings` → `flats` | Where units sit |
| Parking inventory | `parking_slots` | Puzzle/open lots; assign to a flat later |
| Identity | `users`, `user_roles` | Who can sign in; role per society |
| Occupancy | `residents` | Who lives where, for which period |
| Household extras | `resident_family_members`, `resident_vehicles`, `verification_documents`, `resident_profiles` | Attached to membership / user |
| Ops | `complaints`, `bills`/`payments`, `notices`, … | Scoped by tenant (+ flat or user) |

### 4.2 ER diagram (core)

```mermaid
erDiagram
  societies ||--o{ buildings : "has"
  buildings ||--o{ wings : "has"
  wings ||--o{ flats : "has"
  societies ||--o{ parking_slots : "inventory"
  flats ||--o{ parking_slots : "may_use"
  societies ||--o| society_settings : "has"

  users ||--o{ user_roles : "roles_in"
  societies ||--o{ user_roles : "grants"
  users ||--o{ residents : "member"
  flats ||--o{ residents : "occupied_by"
  users ||--o| resident_profiles : "profile_per_society"
  users ||--o{ resident_vehicles : "registers"
  residents ||--o{ resident_family_members : "household"
  residents ||--o{ verification_documents : "submits"
  flats ||--o{ invitations : "invites_to"
  users ||--o{ invitations : "accepted_by"

  flats ||--o{ complaints : "about"
  users ||--o{ complaints : "raised_by"
  complaints ||--o{ complaint_comments : "thread"
  complaints ||--o{ complaint_attachments : "media"
  complaints ||--o{ complaint_status_events : "history"

  flats ||--o{ bills : "billed"
  bills ||--o{ bill_line_items : "lines"
  bills ||--o{ payments : "settled_by"

  societies ||--o{ notices : "publishes"
  notices ||--o{ notice_attachments : "media"
  notices ||--o{ notice_reads : "tracked"
  users ||--o{ notice_reads : "reader"
  users ||--o{ notifications : "inbox"
  societies ||--o{ audit_logs : "tracks"
  users ||--o{ audit_logs : "actor"

  flats ||--o{ visitors : "hosts"
  flats ||--o{ bookings : "books"
```

`visitors` pass fields (Phase 2 gate): `pass_token` (unique when set), `otp_hash`, `otp_expires_at`, `expires_at`, `pass_issued_at`, `pass_status` (`none`|`issued`|`used`|`expired`|`revoked`), `verified_by_user_id`, `verified_at`. OTP plaintext is never stored; QR payload is `shv1.{tenantId}.{passToken}.{hmac}`.

### 4.3 Key join paths (how queries hang together)

| Need | Join path |
|------|-----------|
| Flat label `A-101` | `flats` → `wings` → `buildings` (all same `tenant_id`) |
| Who lives in a flat now | `residents` where `flat_id = ?` and `active_key IS NOT NULL` |
| Occupancy status | Derived from active `residents` (`owner` / `tenant` / vacant) — not a column on `flats` |
| Assign parking lot | `parking_slots.flat_id` → `flats.id` (inventory row owns the link) |
| Raise complaint | `complaints.flat_id` + `raised_by` → `users`; household mates share flat scope |
| Bill a flat | `bills.flat_id` → `flats`; `payments.bill_id` → `bills` |
| Notice audience | `notices` + optional `wing_id` / `flat_id`; reads via `notice_reads` |
| Staff vs resident | `user_roles` for `(tenant_id, user_id)` — not stored on `residents` |
## 5. Field-level notes (critical paths)

### residents — membership and occupancy

`residents` is **one person's membership of one society, occupying one flat, over one period**.
The same person may hold **several concurrent** live rows (different flats) in one society —
e.g. owns A-101 and A-102. Full rationale in
[implementation/phase-1-domain.md](implementation/phase-1-domain.md).

- `resident_type`: `owner` | `tenant` | `family`; `is_primary` separates the primary owner/tenant
  from co-owners and additional occupants
- `is_owner` is kept as a **derived mirror** of `resident_type = 'owner'` for backward compatibility.
  **One active owner per flat:** `is_owner` is true for exactly one currently occupying row per flat.
- `status`: `invited` | `pending_verification` | `active` | `suspended` | `moved_out` | `rejected`
  — transitions are enforced in `apps/api/src/lib/resident-lifecycle.ts`; `moved_out` is terminal
- `verification_status`: `pending` | `under_review` | `approved` | `rejected`, plus `verified_by`,
  `verified_at`, `rejection_reason`
- `move_in_date`, `move_out_date`, `move_out_reason`, `remarks`
- `active_key`: `'Y'` while the membership occupies the flat, `NULL` once it does not

**Occupancy history is never destroyed.** Move-out closes a row; move-in inserts a new one.

**Uniqueness.** MySQL has no partial unique indexes, so
`UNIQUE (tenant_id, user_id, flat_id, active_key)` combined with the nullable `active_key` gives
"at most one *active* membership per person per flat per society" while leaving any number of
historical rows unconstrained (MySQL allows repeated `NULL`s in a unique index). `active_key IS NOT
NULL` is the single predicate for "currently occupies".

Indexes: `(tenant_id)`, `(tenant_id, user_id)`, `(tenant_id, flat_id, active_key)`,
`(tenant_id, status)`, `(tenant_id, verification_status)`.

Login identity is **mobile**; `users.email` is optional and unique when set.

### resident_family_members

Household members attached to a membership. `user_id` cannot represent them because a family member
may have **no SocietyHub account** — `linked_user_id` is nullable and set only when they do.
`relationship`: `spouse` | `child` | `parent` | `sibling` | `other`.
Optional `email` and `date_of_birth` (DATE, YYYY-MM-DD) for contact and future birthday wishes.

### verification_documents

- `doc_type`: `identity` | `address_proof` | `tenant_agreement` | `police_verification` | `other`
- `status`: `pending` | `under_review` | `approved` | `rejected` with `verified_by`, `verified_at`,
  `rejection_reason`, `expires_at`
- `document_number` is for a masked/partial reference only — never a full sensitive number
- `blob_path` is **server-only**; files are served exclusively through the authenticated,
  tenant-checked, audited download routes

### invitations

- `status`: `pending` | `accepted` | `revoked` | `expired`
- `flat_id` + `resident_type` let an invitation pre-bind the invitee to a flat
- `expires_at` (default +14 days), `accepted_at`, `accepted_by_user_id`, `revoked_at`,
  `last_sent_at`, `resend_count`
- `active_key` = `lower(email|phone|role)` **only while pending**, with
  `UNIQUE (tenant_id, active_key)` — blocks a second live invitation for the same recipient while
  leaving revoked/accepted history unconstrained

### resident_profiles

Per-society profile for a user: structured emergency contact
(`emergency_contact_name/relation/phone`), `vehicle_number`, and `communication_prefs_json`
(`{"inApp":true,"push":true,"email":true,"whatsapp":false,"sms":false}`). The older free-text
`emergency_contact` column is deprecated but retained.

`resident_profiles.vehicle_number` remains a convenience copy of the first four-wheeler plate (else first two-wheeler) for older profile UI. Residents with a linked flat **propose** household PNG, family counts, and `resident_vehicles` via `PATCH /v1/profile`; staff approve before those writes land (FR-RES-3b).

### profile_change_requests

Queued resident self-service registry edits awaiting staff review.

- `kind`: `profile` | `household_add` | `household_update` | `household_remove`
- `status`: `pending` | `approved` | `rejected`
- `proposed_json` — validated patch / member payload (no document bodies)
- `review_note`, `reviewed_by`, `reviewed_at`
- Indexes: `(tenant_id, status)`, `(tenant_id, user_id, status)`
- At most one **pending** `profile` request per `(tenant_id, user_id)` — a new PATCH replaces the pending proposal

### flats (onboard extras)

- `floor` nullable int
- `parking_slot` varchar — denormalized primary slot label for the flat. **Canonical assign** is `parking_slots.flat_id`; reads resolve inventory first (`C-304` for puzzle wing C / 304) and may rewrite this column when drifted.
- `png_gas_connection` boolean, default false — whether this flat has taken a PNG gas connection
- `adult_count`, `child_count`, `senior_citizen_count` — household size by age group (non-negative ints, default 0). Kept in sync with active `residents` + `resident_family_members` on family/household changes (FR-ONB-9); Admin and Resident both read these columns after the same heal/resolve helpers.
- `maintenance_paise` nullable int — per-flat monthly maintenance amount in paise (FR-BIL-1a/b).
- `maintenance_paid_through_ym` nullable varchar(7) `YYYY-MM` — last month covered by prepaid/advance payment; monthly generate skips periods ≤ this value (FR-BIL-1c/d).

### parking_slots

- `kind`: `puzzle` | `open` (default `open` for older rows)
- `wing` nullable varchar — required for puzzle (A / B / C / D typical). **Parking wing is independent of `wings` / flat building wing** — a flat in building wing C may hold a puzzle lot whose `parking_slots.wing` is A, B, C, or D (or an open lot with null wing).
- `floor` nullable int — unused for inventory (kept for older rows)
- `slot_number` — puzzle unique with kind + wing; open unique by number among open slots
- `flat_id` nullable — set when a household uses this slot
- `type` — legacy vehicle hint (`car` / `bike`); inventory kind is `kind`, not `type`
- Resident `GET /v1/parking/pickable` returns this flat's lot(s) plus **all free** society lots (every parking wing), not lots filtered by the flat's building wing.

### resident_vehicles

- `user_id` + `tenant_id` — the onboarded resident
- `kind`: `two_wheeler` | `four_wheeler`
- `registration_number` nullable — CSV count-only import may omit plates
- `parking_purchased` — informational label when this vehicle is beyond the included parking count (2 two-wheelers and 1 four-wheeler). It does not block saving the plate or gate entry
- Index `resident_vehicles_tenant_plate_idx` on (`tenant_id`, `registration_number`) for the typed entry check
- `user_roles.role` and `invitations.role` include `security` (gate vehicle check and visitor pass only)
- `parking_slot` optional label for that vehicle
- `sort_order` — display / quota order (first N of each kind on the flat use included parking)

### complaints

- `ticket_number` unique per tenant
- `title` required
- `type` enum/string: `electric` | `plumbing` | …predefined… | `other`
- `type_other_text` nullable when type = other
- `description` text (may originate from typing and/or client speech-to-text)
- `flat_id` required; set from logged-in resident — not arbitrary client override without authz check
- `status` (MVP): Open | InProgress | Resolved | Closed  
  (Phase 2 may add Assigned and SLA fields)
- `assignee_user_id` optional in MVP
- `sla_due_at` optional in MVP

### complaint_attachments

- `content_kind`: `image` | `video`
- `content_type` MIME
- `blob_path`, `byte_size`, `duration_seconds` (nullable for images)

### users (auth extras)

- `username` nullable unique (legacy alias; login uses email)
- `password_hash` nullable (bcrypt; used with email login)
- `pin_hash` nullable (set after OTP/SSO)
- `pin_updated_at` nullable
- `date_of_birth` nullable DATE (optional; collected for future birthday wishes — no auto-send yet)
- Google subject / phone as today
- Roles via `user_roles.role`: `admin` | `resident` | `superadmin`
- `password_reset_challenges` for forgot/reset password codes (email delivery via Resend in Phase 2; DEV returns code)

### bills

- `flat_id`, `period_ym` (YYYY-MM), `amount_paise`, line items table
- `covers_through_ym` nullable varchar(7) — for advance maintenance bills, last month included in the prepaid span (start = `period_ym`)
- `collection_id` nullable — fund collection bill when set; null = maintenance
- `status`: draft | issued | paid | void | corrected

### payments

- `bill_id`, `amount_paise`, `method`: upi | cash | cheque | neft | razorpay
- `status`: pending | success | failed
- `proof_blob_path` / `proof_content_type` for resident UPI screenshot
- `collector_id` / `collector_name` — optional; set when cash was handed to a named fund collector
- `review_note`; `receipt_number` on success

### notices / notice_attachments / notice_reads / notifications / audit_logs

As before — notices audience all|wing|flat; notifications in-app; audit_logs for mutations.

`communication_transactions` is the WhatsApp source of truth inside Society Hub. `provider_message_id` stores the vendor id (Twilio SID, Gupshup id, or Meta wamid). Unique `(tenant_id, idempotency_key)` stops a repeated business event from sending a second message. Secrets on `platform_integration_config` are AES-256-GCM ciphertext; GET never returns them.

### societies (payment account + platform)

- `upi_id`, `account_name`, `account_number`, `ifsc` — shown to residents for offline pay
- `qr_blob_path`, `qr_content_type` — optional society QR image
- `status`: `active` | `suspended` — suspended societies cannot be selected at login
- `feature_flags_json` — optional JSON allow-list of Client App module keys
- `plan_id` nullable — FK to `platform_plans` when commercial layer is used

### Platform commercial (Manage)

| Table | Purpose |
|-------|---------|
| `platform_plans` | Starter / Growth / Enterprise — name, monthly fee paise, modules JSON, flat hint |
| `platform_subscriptions` | One row per society — plan, cycle, starts/ends, status |
| `platform_discounts` | Percent or flat off; optional code; date window; subscription id |
| `platform_bills` | SocietyHub subscription invoice to a society |
| `society_onboardings` | Self-serve signup before provision — plan, slug, chairperson, resume token, payment; society row is created only after pay |
| `platform_payments` | Offline mark-paid against a platform bill |
| `platform_announcements` | Broadcast title/body; audience all or tenant list |
| `support_tickets` | Society staff → platform inbox; status open/closed |

### events (RSVP)

- `capacity` nullable int
- `event_rsvps` — `(event_id, user_id)` unique; soft-deleteable

### assets

- `next_service_at` nullable datetime — optional AMC hint

## 6. Indexing guidance

- `(tenant_id)` on all tenant tables
- `(tenant_id, flat_id)` on bills, residents
- `(tenant_id, status)` on complaints, bills
- Unique `(tenant_id, ticket_number)` on complaints
- Unique provider payment ids where not null
- `(user_id, notice_id)` unique on `notice_reads`
- `(tenant_id, flat_id, active_key)` on residents — powers every "who lives here" query
- `(tenant_id, status)` and `(tenant_id, verification_status)` on residents — directory filters
- Unique `(tenant_id, user_id, flat_id, active_key)` on residents — one active membership per flat
- Unique `(tenant_id, active_key)` on invitations — one live invitation per recipient and role
- `(tenant_id, resident_id)` on verification_documents and resident_family_members

## 7. Soft delete and tenancy rules

- Default reads: `is_deleted = false` AND matching `tenant_id`
- Hard delete reserved for ephemeral data (e.g. expired OTP) only
- Migrations authored via Drizzle; never invent columns outside this doc + PRD without updating Spec first
- **Local (recommended):** native MySQL 8 + Workbench on port `3306`, user `root` / password `1900Summer@`, database `societyhub`. See **[08-Local-Development.md](08-Local-Development.md)**. Connection: `mysql://root:1900Summer%40@127.0.0.1:3306/societyhub`
- **Local (optional Docker):** `docker compose -f devops/docker/docker-compose.yml up mysql -d` — host port `3307` (avoids clashing with Workbench on `3306`)
