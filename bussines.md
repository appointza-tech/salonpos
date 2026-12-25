# Salon POS — Business rules (screen-wise)

> **Source of truth for product logic and unit tests.**  
> Test fixtures live in `frontend/src/lib/business/business-fixtures.ts`.  
> Run tests: `cd frontend && npm test`

---

## 1. Tenancy model

| Scope | Field | Rule |
|-------|-------|------|
| Organisation | `orgId` | Every record belongs to one org. API loads data filtered by signed-in user's org. |
| Outlet | `locationId` + `outlet` (name) | Operational records are outlet-scoped unless marked org-wide. |
| Header switcher | Org + Outlet | Filters list views. **All outlets** shows org-wide rows for that collection. |

**Org-wide collections** (not filtered by outlet in UI store):  
`organizations`, `locations`, `membershipPlans`, `loyalty`, `inventory`, `stockMovements`, `serviceProducts`, `roles`

**Outlet-scoped collections** (filtered by `locationId` when outlet selected):  
`customers`, `staff`, `appointments`, `invoices`, `shifts`, `attendance`, `franchises`, `users`, …

---

## 2. Customer rules (critical)

### Identity
- Default **Customer sharing** is **Shared across all outlets**: one phone is one customer for the organisation.
- When Settings → Customer sharing is **Separate per outlet**, a customer profile = organisation + outlet + phone, and the same phone at two outlets is two profiles.
- Phone uniqueness follows that setting: org-wide when shared, per outlet when separate.
- Fields: `orgId`, `locationId`, `outlet` (display name), `phone`, `name`, tier, points, wallet, etc.

### Lookup
- POS, walk-in, public booking, QR check-in: resolve customer by **phone + current outlet `locationId`**.
- **POS typeahead:** after **3+ digits**, matching numbers (phone + name) appear as a **dropdown on the phone input itself**. Do **not** auto-select the first match. Cashier picks from that list. Full 10-digit exact match may load that customer.
- Never merge loyalty/wallet across outlets for the same phone.

### List (`/customers`)
- Scoped by header: selected outlet → only that outlet's customers; **All outlets** → all customers in org.
- Create/edit: must pick **Outlet** (from `/franchises`).
- Save sets both `locationId` and `outlet` name.
- Reject duplicate phone at the same outlet.
- **Import Excel** on `/customers`: `.xlsx` or `.csv` with **Name** and **Phone** required. Optional WhatsApp, Email, Gender, Birthday, Anniversary, Household, Tier, Points, Wallet, Outlet, Notes. Blank Outlet uses the header/default outlet. Duplicate phones follow the sharing rule (org-wide when shared, per outlet when separate) and are skipped.

### Services & sales
- Appointments, POS, invoices link to `customerId` at the **outlet where service happens**.
- **POS loyalty is server-side only** — no local fallback on checkout failure.

---

## 3. Loyalty & POS (`/settings`, `/pos`, `/customers/:id`)

### Settings (`/settings`)
- Fields: `earnUnitRupees`, `pointsPerUnit`, `rupeesPerPoint`, `minSpend`, `expiryMonths`.
- **Save → `POST /api/Loyalty/Save`** (Points program row in `loyalty` table).
- New org registration seeds a default **Points program** (₹100 → 1 pt, min spend ₹500, 1 pt = ₹1 off).

### POS quote & bill
1. **`POST /api/Invoice/Quote`** — preview totals + `pointsToEarn` using DB loyalty rules.
2. **`POST /api/Invoice/CompleteSale`** — in one transaction:
   - Insert paid invoice
   - Redeem points (if any) → `loyaltyTransactions` + update `customers.points`
   - Earn points from **taxable amount after all discounts** → ledger + update balance
   - Update customer `lastVisit`, `totalVisits`
   - Commissions, stock, appointment completion

### Earn formula (server)
```
eligible = taxable after membership, manual discount, rewards, coupons, point redemption
if eligible >= minSpend:
  pointsToEarn = floor(eligible / earnUnitRupees) * pointsPerUnit
```

### Rule resolution (server)
- Active `loyalty` row where `type = Points` and `status = Active`.
- Prefer outlet match (`locationId`) then tier match; else org defaults on `organizations`.

### Login history (security)
- Every workspace login, failed workspace login, customer login, password change, and password reset writes a `loginHistory` row.
- Each row stores time, user, identifier, success/failure, **IP address**, device (from user agent), assigned outlet, and **location** (city/region/country from IP lookup, or Local network for private IPs).
- Passwords are never stored in login history.
- `/users` and Settings → Login history show the organisation log to Owner, Admin, and Super Admin. Other signed-in users see only their own rows.
- A history write failure must not block sign-in.

### App version
- The maintained Krios version lives in `frontend/src/app-version.ts` and `backend/Krios/krios/AppVersion.cs`.
- Web, Android `versionName`/`versionCode`, iOS `MARKETING_VERSION`/`CURRENT_PROJECT_VERSION`, and `GET /api/Version` use the same version and build.
- Login, the workspace sidebar, and Settings → Privacy & account show **Version x.y.z (build)**.

### After bill (frontend)
- Cache updated from API response (invoice row + customer `points` / visits).
- `/customers/1` shows updated points without manual refresh.
- Printed bills (POS checkout, reprint, invoice print) show **pre-discount line amounts**, then each applied discount (manual, membership, rewards, coupons, points). Reprint uses invoice `subtotal` / stored line prices, not the post-discount `total`. Payable total stays the invoice total.

### Unit test fixtures (loyalty)
| Setting | Value |
|---------|-------|
| earnUnitRupees | 100 |
| pointsPerUnit | 1 |
| minSpend | 500 |
| rupeesPerPoint | 1 |

| Bill taxable | Expected earn |
|--------------|---------------|
| ₹400 | 0 (below min) |
| ₹500 | 5 pts |
| ₹1000 | 10 pts |

---

## 4. Screen-wise logic

### Register (`/register`)
1. Create organisation.
2. Create default location (`MAIN`).
3. Create main outlet row in `franchises`.
4. Seed default roles (Owner, Outlet Manager, Stylist, Receptionist).
5. Create admin user linked to org + location.

### Outlets (`/franchises`)
- Outlet = franchise row linked to `locationId`.
- UI label: **Outlets** (not Franchises / Location).

### Users (`/users`) & Roles (`/roles`)
- Users: assign **outlet** (name) + **role code** (`ADMIN`, `STAFF`, `STYLIST`).
- Login uses role **code**, UI shows role **name**.
- Empty roles table → `/roles` auto-seeds defaults once.
- **Expense approver** on `/users` and Settings → Expense approval: each user can be assigned an approver. Blank / Owner / Admin means Owner or Admin approves.

### Customers (`/customers`)
- See §2 above.
- Optional: membership link, tier, wallet (updated by POS).
- Import Excel: upload `.xlsx` / `.csv`; required columns Name + Phone.

### Staff (`/staff`)
- One **Outlet** field (via `locationId`); no duplicate outlet column.
- Staff tied to org + outlet for scheduling and payroll.

### Appointments (`/appointments`)
- Outlet-scoped booking: customer, service, staff, date/time at selected outlet.
- Create form **Customer** dropdown: load `customers` collection; options = `customersForOutlet(orgId, header outlet)` — all org customers when header is **All outlets**, else match `locationId` on the customer row.

### POS (`/pos`)
- Customer search at **current outlet** only.
- Completing sale: invoice + loyalty + stock + customer visit count.

### Walk-in / Public booking / QR
- Walk-in (`/walk-in`): check-in creates/updates customer at **selected outlet**.
- Public booking (`/book`): booking + customer upsert at **booked outlet**.
- QR location page: customer scoped to QR's outlet.

### Inventory & Expenses
- **Import Excel** on `/inventory`: `.xlsx` or `.csv` with **Name** required. Optional Category (Retail / Back-bar / Consumable), Brand, Outlet, Opening qty, Reorder level, Unit cost, Retail price, Batch, Expiry, Vendor. Blank Outlet uses the header/default outlet. Duplicate product names at the same outlet are skipped. Opening qty > 0 posts an Adjustment movement so Remaining stays movement-based.
- Stock movements can be org-wide catalog; consumption/sale tied to outlet context on POS.
- `/expenses` records outlet spend (amount, category, date, notes, outlet). Owner/Admin see every outlet; Outlet Manager is clamped to the assigned outlet. Receptionist can raise expenses. Stylist does not get this screen by default.
- Expenses raised by **Outlet Manager** or **Receptionist** are saved as **Pending** and sent to the raiser’s assigned expense approver. The raiser cannot approve their own expense. The assigned approver, Owner, or Admin can Approve or Reject. Purchase stock posts only after Approve.
- Rejected and Inactive expenses do not count. Pending, Approved, and Active (legacy) rows do.

### Reports (`/reports`)
- Paid invoices only. Header outlet and the selected period (Day / Week / Month / …) scope every figure.
- Collected **Revenue** remains `invoice.total` (includes GST), matching Dashboard.
- **Net Revenue (ex-GST)** = paid `invoice.total − invoice.tax`.
- **Expenses** = sum of in-scope expense amounts in the period.
- **Staff Commissions** = sum of in-scope commission `amount` in the period.
- **Net Profit** = Net Revenue (ex-GST) − Expenses − Staff Commissions.
- `POST /api/Report/GetSummary` returns the same figures, plus category and outlet breakdowns.

### Loyalty / Memberships
- Loyalty programs may be org-wide config; **customer balances are per customer row (per outlet)**.
- Membership plans org-wide; enrollments per customer.

---

## 5. API payload rules (frontend → backend)

| Type | Rule |
|------|------|
| Numeric IDs | Empty string → `0` (`locationId`, `membershipId`, …) |
| Dates | Empty string → `null` (`lastVisit`, `birthday`, `anniversary`, …). Backend must bind SQL `NULL`, not “today”, on partial customer updates (e.g. generating `referralCode` on profile open). |
| Audit | `createdby` / `updatedby` always strings |
| New records | `id: 0` for insert; prefixed IDs like `C-1234` treated as new |

Request shape: `{ item: { ...entity } }`

---

## 6. Test fixtures

```json
{
  "orgId": 1,
  "outletA": { "locationId": 10, "name": "Main Outlet" },
  "outletB": { "locationId": 11, "name": "City Branch" },
  "phone": "9876543210",
  "customers": [
    { "id": 101, "orgId": 1, "locationId": 10, "phone": "9876543210", "name": "Priya Sharma", "points": 120 },
    { "id": 102, "orgId": 1, "locationId": 11, "phone": "9876543210", "name": "Priya S.", "points": 40 }
  ]
}
```

**Expected behaviour (unit tests):**
1. `customersForOutlet(org=1, outlet=10)` → 1 row (id 101).
2. `findCustomerByPhone(phone, outlet=10)` → id 101; outlet=11 → id 102.
3. `hasDuplicatePhoneAtOutlet(phone, org=1, outlet=10)` → true for new create.
4. Same phone allowed at outlet B while A has a profile.

---

## 7. Inventory & stock (server authority)

**Remaining balance** = sum of `stockMovements` (Opening + Purchase − Sale − Used − Wastage + Return ± Adjustment). If no movements exist for a SKU, falls back to `inventory.stock`.

| API | Purpose |
|-----|---------|
| `POST /api/Inventory/Remaining` | `{ orgId, locationId, skuId? }` → `{ rows: [{ skuId, remaining }] }` |
| `POST /api/Inventory/CheckAvailability` | Cart lines → `{ ok, missing[], errorMessage }` (products + service recipes) |
| `POST /api/StockMovement/Adjust` | Post adjustment movement + sync `inventory.stock` atomically |
| `POST /api/Invoice/CompleteSale` | Validates stock, posts Sale/Used movements, updates balances in one transaction |

**UI rule:** `/inventory` and `/pos` display remaining and shortages from these APIs — not client-side ledger math.

Excel import creates the SKU with `stock = 0`, then posts Opening qty via `StockMovement/Adjust` when the quantity is greater than 0.

---

## 8. Unit test map

| File | Covers |
|------|--------|
| `frontend/src/lib/customers/customer-lookup.test.ts` | Phone normalize, outlet scoping, duplicate detection |
| `frontend/src/lib/business/business-fixtures.ts` | Shared fixture constants (sync with §5) |

**Add tests when changing:**
- Customer create/save on `/customers`
- Walk-in / booking customer upsert
- Store scoping (`ORG_WIDE` vs outlet filter)
- CrudPage outlet sync (`locationId` + `outlet` name)

---

## 9. Rewards, coupons, and claim

### Prize label
On `/scratch-card` and `/prize-wheel`, **Prize label** is the guest-facing name (from reference values). **Prize type** and **Value** are what POS applies. **Reward tier** tags the prize so Settings can decide which game draws it. If **Reward tier** is blank, treat the prize as **Bronze** for eligibility (never default to Silver).

### Reward tiers (`/settings`)
For each tier (Bronze, Silver, Gold, Platinum) the salon chooses **Scratch card**, **Prize wheel**, or **Both**, plus how many prizes of that tier sit on each game.

**Per-tier game (authoritative):** Walk-in (`/{slug}/walk-in`) and public booking (`/{slug}`) show **only** the game configured for the guest's **current loyalty tier** (`customers.tier`). A Bronze guest with scratch-only settings must not see the wheel; spin/scratch UIs only offer prizes whose **Reward tier** rank is **≤** the guest's tier.

**Global guest toggles (master switch only):** Org fields `publicBookingShowPrizeWheel` / `publicBookingShowScratchCard` and the “Customer uses: Spin wheel / Scratch card” UI mean “this salon offers guest games at all.” They do **not** override per-tier rules. If both globals are off, no guest game is shown. If globals are on, **tier settings** pick scratch vs wheel (or both when tier allows).

**Guest writes (no staff JWT):** Wheel spins, scratch plays, and walk-in feedback from public slug flows use `POST /api/public/{slug}/record-wheel-spin`, `record-scratch-play`, and `submit-feedback`. Spins are stored **Pending** (except bonus points / no prize). Staff paths still use authenticated `WheelSpin/Save`, etc.

### Tier upgrades (loyalty tier, not prize tier)
Default visit/spend thresholds live in org reward JSON (`rewardCustomerTier` weights blob → optional `thresholds`: min visits + min lifetime spend per tier). After a **paid** `CompleteSale`, `customers.tier` is set to the **highest** tier whose thresholds the customer meets (Bronze → Silver → Gold → Platinum). Empty thresholds use product defaults in `reward-distribution.ts`.

### Claim
- Bonus points are added immediately.
- Discount, free service, and partner prizes stay **Pending**.
- Next visit: POS shows **Claim reward on this bill**. Completing the sale marks the prize Redeemed.
- Admin sees the same pending and redeemed prizes on `/coupons` (issued tab) and on the customer profile.

### Coupons at POS (§3 taxable base)
- **Validate:** `POST /api/Coupon/ValidateAtPos` resolves **pool voucher codes** (e.g. `QAT0001`) and master scheme codes.
- **Quote / CompleteSale:** `Invoice/Quote` and `Invoice/CompleteSale` must apply the **same** validation so `couponDiscount` reduces taxable amount before earn points. Pool codes mark the **voucher** `Redeemed` on complete (not toast-only).
- Frontend may preview coupons locally when vouchers are loaded; **server quote wins** on checkout.

### Coupon save
`POST /api/Coupon/Save` writes integer columns as integers and blank happy-hour times as SQL NULL. A blank time string is not a valid `TIME` value.

### GST on POS lines (§3)
- GST is calculated and printed **only when the outlet GSTIN is non-empty**.
- With a GSTIN, the salon rate is **5%** and **prices include GST**. The bill shows GST %, GST amount, CGST/SGST, and GSTIN.
- Without a GSTIN, GST is 0 and GST lines are omitted from the bill.

---

## 11. Screen-to-screen data connections

`bussines.md` does **not** currently encode a screen graph. There is no section that says “if screen A writes, refresh screens B and C”. Connections are implied by shared **collection keys** (tables in the in-memory store) and by a few write APIs that touch many tables at once (`Invoice/CompleteSale`, loyalty save, stock adjust, register).

The live app decides “who depends on this data” like this:

1. **Shared collection** — if two screens `useCollection("customers")` (or read `allRows["customers"]`), they share one cache. Updating that collection updates both **when the cache is refreshed**.
2. **Route load list** — `frontend/src/route-collections.ts` (`collectionKeysForPath`) lists extra collections fetched when you **enter** a path. Screens not listed there only get the core load: `organizations`, `locations`, `services`, `staff`.
3. **Permission write map** — `COLLECTION_WRITE_SCREENS` in `permission-model.ts` says which screens may **edit** a collection. That is access control, not a refresh graph.
4. **Write fan-out** — POS `CompleteSale` writes many tables on the server. The POS frontend then patches `invoices` + `customers` in cache and calls a **full store reload**. Other screens see the new data when they refetch on navigate, not via a named “related screens” list in this file.

**Rule for this document:** a write on screen A must update every screen in the tables below that **reads** the same collection. If the destination screen is not open, the next visit must refetch that collection. Server remains source of truth; the cache is a copy.

### 11.1 Always-on core (every workspace screen)

| Collection | Loaded for | Readers |
|------------|------------|---------|
| `organizations` | Session / settings / bill / loyalty fallback | `/settings`, `/subscription`, `/platform` (super admin), POS GST, public booking branding |
| `locations` | Header outlet switcher, org setup | `/settings`, header, `/franchises` |
| `services` | Catalog used by booking and POS | `/services`, `/appointments`, `/pos`, `/memberships`, coupon form, prize fields |
| `staff` | Scheduling and POS stylist | `/staff`, `/appointments`, `/pos`, `/shifts`, `/attendance`, `/payroll`, `/commissions`, `/reports` |

Header **org + outlet** still filters outlet-scoped lists (§1). Org-wide collections stay unfiltered by outlet.

### 11.2 What each screen reads (dependencies)

| Screen | Reads (collections) | Depends on writes from |
|--------|---------------------|------------------------|
| `/register` | none (creates org) | — |
| `/dashboard` | appointments, customers, invoices, qrCheckins, feedback, inventory, stockMovements | POS, walk-in, booking, customers, inventory, appointments |
| `/reports` | invoices, feedback, commissions, staff, expenses | POS CompleteSale, staff, commissions, `/expenses` |

Dashboard and Reports result charts: each category uses its own colour. Chart type can be Bar, Pie, Donut, Line, or Area.
| `/front-desk` | core + appointments/customers as used by desk UI | appointments, customers, POS |
| `/customers` | customers (+ franchises for outlet field) | customers CRUD, POS (points/visits/tier), walk-in, booking |
| `/customers/:id` | customers, invoices, loyaltyTransactions, appointments, qrCheckins, stockMovements, memberships, membershipPlans, membershipUsage, feedback, wheelSpins, scratchPlays, qrOfferRedemptions, partnerCoupons | POS, loyalty, memberships, walk-in, games, coupons |
| `/appointments` | appointments, customers, staff, services, shifts | `/customers`, `/staff`, `/services`, `/shifts` |
| `/pos` | customers, services, inventory, staff, franchises, membershipPlans, memberships, coupons, vouchers, wheelSpins, scratchPlays, partnerCoupons, qrOfferRedemptions, wheelSegments, scratchPrizes | Almost every operational screen; **authoritative write** = CompleteSale |
| `/invoices`, `/invoices/:id` | invoices, customers (+ reward rows on detail/print) | POS sale / refund |
| `/services` | services, assets, franchises | `/services`, Settings GST, `/franchises` |
| `/feedback` | feedback | walk-in / public feedback submit |
| `/inventory` | inventory, stockMovements, vendors, serviceProducts | inventory CRUD, POS Sale/Used, stock Adjust |
| `/vendors` | vendors | `/vendors`; inventory purchases |
| `/expenses` | expenses | `/expenses` |
| `/staff` | staff | `/staff` (also syncs login user when staff is saved) |
| `/shifts` | shifts, staff | `/staff`, `/shifts` |
| `/attendance` | attendance, shifts, leaves, staff | `/staff`, `/shifts`, `/leaves`, punches |
| `/leaves` | leaves, staff | `/staff`, `/leaves` |
| `/payroll` | payroll, staff, shifts, attendance, leaves, commissions | attendance, leaves, commissions, staff |
| `/commissions` | commissions, staff | POS CompleteSale, staff |
| `/growth` | customers (and growth/referral UI) | customers, POS visits/spend, referrals |
| `/loyalty` and `/loyalty/*` | loyalty, loyaltyTransactions, customers, qrCheckins, qrOffers, qrOfferRedemptions, partnerCoupons, partnerships | Settings loyalty save, POS earn/redeem, QR check-in, offers |
| `/offers` | qrOffers, qrOfferRedemptions, customers | offers CRUD, POS / walk-in redeem |
| `/coupons`, `/coupons/:id` | coupons, vouchers, customers, wheelSpins, scratchPlays, partnerCoupons | coupon CRUD, POS claim, guest games |
| `/prize-wheel` | wheelSegments, scratchPrizes, loyalty | prize CRUD, Settings reward tiers |
| `/memberships` | membershipPlans, memberships, membershipUsage, customers, services | plans, enrolments, POS membership usage |
| `/walk-in` | customers at outlet | walk-in check-in (customer upsert) |
| `/book`, `/{slug}` | public bootstrap (org, locations, services, staff) | register, outlets, services, staff, Settings booking/rewards |
| `/campaigns` | campaigns, customers, templates, whatsappMessages | `/customers`, campaigns |
| `/franchises` | franchises | `/franchises`; register seeds MAIN |
| `/brand-apps` | brandApps | `/brand-apps` |
| `/users` | users, roles, franchises, loginHistory | `/users`, `/roles`, `/franchises` |
| Settings login history | loginHistory | `/settings` (own rows; Owner/Admin see the org) |
| `/roles` | roles | `/roles`; register/seed |
| `/subscription` | organizations.plan | Super Admin plan save (`/platform` or this screen) |
| `/platform` | organizations (all orgs) | register, Super Admin plan save |
| `/settings` | organizations, locations, loyalty, assets, users, bill settings, reward JSON, loginHistory | Settings save; Super Admin plan does **not** live here |

### 11.3 Write → screens that must refresh

When data is **created or updated** on the left, the screens on the right read that data and must show the new values (cache update and/or refetch).

| Write (screen / API) | Collections touched | Must update these screens |
|----------------------|---------------------|---------------------------|
| `/register` | organizations, locations, franchises, roles, users, loyalty | `/settings`, `/franchises`, `/roles`, `/users`, `/loyalty`, `/subscription`, `/platform`, header switcher |
| Outlets `/franchises` | franchises, locationId | `/customers`, `/users`, `/services`, POS outlet picker, walk-in, booking, header |
| Users `/users` | users | `/users` only for login accounts; staff login is also synced from `/staff` |
| Roles `/roles` | roles | `/users` role dropdown, permission gates on every screen |
| Customers `/customers` | customers | `/customers/:id`, `/appointments`, `/pos`, `/memberships`, `/coupons`, `/campaigns`, `/dashboard`, walk-in, booking |
| Staff `/staff` | staff (+ users login row) | `/appointments`, `/pos`, `/shifts`, `/attendance`, `/leaves`, `/payroll`, `/commissions`, `/reports` |
| Services `/services` | services | `/appointments`, `/pos`, `/memberships`, coupon form, prize fields, public booking |
| Settings loyalty | loyalty (+ org fallback fields) | `/pos` earn/redeem, `/loyalty`, `/customers/:id` points preview, prize-wheel |
| Settings bill / GST | organizations.billSettings (+ outlet GST mode) | `/pos`, `/services` price hints, `/invoices`, bill editor |
| Settings rewards / tiers | org reward JSON, prize rows | walk-in, public booking, `/prize-wheel`, `/scratch-card`, `/coupons` issued tab |
| Settings booking | org bookingRules / public flags | `/book`, `/{slug}` |
| Appointments create/edit | appointments | `/dashboard`, `/front-desk`, `/customers/:id`, `/pos` (appointment prefill) |
| Walk-in check-in | customers, qrCheckins | `/customers`, `/customers/:id`, `/loyalty` check-ins, `/dashboard` |
| Public booking | customers, appointments | `/customers`, `/appointments`, `/dashboard`, `/pos` |
| Guest games (spin/scratch) | wheelSpins, scratchPlays, customers.points if bonus | `/coupons` issued, `/customers/:id`, `/pos` claim, `/prize-wheel` |
| Coupons / vouchers save | coupons, vouchers | `/pos` validate, `/coupons` list/detail |
| Membership enrol / plan | membershipPlans, memberships, invoices (admin create) | `/pos` member discount, `/customers/:id`, `/memberships`, `/invoices` |
| Inventory / Adjust | inventory, stockMovements | `/inventory`, `/pos` remaining, `/dashboard` low stock |
| Inventory Excel import | inventory, stockMovements | `/inventory` remaining, `/pos` stock, `/dashboard` low stock |
| **POS CompleteSale** | invoices, customers, loyaltyTransactions, commissions, stockMovements, inventory, membershipUsage, voucher/coupon redeem, appointments complete, customer tier | `/pos`, `/invoices`, `/customers/:id`, `/loyalty` ledger, `/commissions`, `/reports`, `/dashboard`, `/inventory`, `/memberships`, `/coupons` (redeemed), `/payroll` (via commissions) |
| POS refund | invoices, loyalty reverse | `/invoices`, `/customers/:id`, `/loyalty` ledger, `/reports`, `/dashboard` |
| Super Admin plan | organizations.plan | `/platform`, `/subscription` for that org |
| Org settings name/logo | organizations | header, public booking, invoices print |

### 11.4 How sync is supposed to work (current implementation vs this spec)

| Mechanism | What it does today | Spec (this file) |
|-----------|--------------------|------------------|
| CrudPage Save | Writes one collection, list on that screen updates | Same, **and** any other open screen reading that collection must see the new row |
| `AppShell` on route change | Refetches `collectionKeysForPath(pathname)` when org is ready | Entering a screen always loads every collection that screen lists in §11.2 |
| POS after CompleteSale | Patches invoice + customer points/visits, refreshes stock remaining, **full `reload()`** | Dependent screens in §11.3 must match server after reload; `/customers/:id` points without manual refresh (§3) |
| Loyalty Settings save | Updates `loyalty` cache row | Next POS quote uses new earn rules |
| Plan save | Reloads `organizations` | `/subscription` and `/platform` show the new plan |
| Public guest APIs | Public bootstrap; no staff store | Staff screens refetch when the admin opens them |

**Gaps vs a complete graph (documented only; no code change in this pass):**
- `bussines.md` had no screen graph; §11 is that graph.
- Several routes return `[]` from `collectionKeysForPath` (`/services`, `/staff`, `/expenses`, `/vendors`, `/leaves`, `/payroll`, `/growth`, `/loyalty` hub, `/campaigns`, `/brand-apps`, `/subscription`, `/platform`, `/front-desk`, `/setup`) and rely on core keys + each page’s own `useCollection`.
- POS CompleteSale updates many server tables; the frontend immediate patch is **invoices + customers** plus stock remaining, then a full reload. Ledger screens (`/loyalty/ledger`, `/commissions`, `/reports`) are correct after that reload or on next visit.
- `COLLECTION_WRITE_SCREENS` lists who may **write**, not who must **reread**.
- Super Admin `/platform` loads organisations itself (not via the org-scoped store), so plan edits there are independent of the salon workspace cache until the salon reloads `organizations`.

### 11.5 Sync checklist (use when changing a write)

1. Name the **collection(s)** written.
2. Find every screen in §11.2 that lists those collections.
3. After a successful API write, either update the shared cache for those collections or refetch them.
4. If the write is `CompleteSale` / register / plan save, apply the full fan-out row in §11.3, not only the screen that submitted the form.
5. Outlet-scoped collections must keep `locationId` + `outlet` (§1–§2) so related lists stay aligned.

## 12. Changelog (logic)

| Date | Change |
|------|--------|
| 2026-12-25 | **Version:** maintained app version is `1.0.10` build `12` on web, Android, iOS, and `GET /api/Version`. Shown on login, the sidebar, and Settings → Privacy & account. |
| 2026-12-25 | **Security:** every workspace and customer sign-in writes `loginHistory` with IP, device, outlet, and location (IP geo / local network). Owner/Admin see the org log on `/users` and Settings → Login history; other users see only their own rows. Failed attempts are stored. |
| 2026-12-25 | **Bills:** printed receipt shows applied discounts (manual, membership, rewards, coupons, points) against pre-discount line amounts. Reprint no longer treats invoice `total` as the line gross. |
| 2026-12-25 | **Expenses:** Outlet Manager and Receptionist expenses stay Pending until the user-set approver (or Owner/Admin) approves. Approver is set on `/users` and Settings → Expense approval. Receptionist can open `/expenses`. |
| 2026-12-25 | **Inventory:** Import Excel/CSV on `/inventory` with downloadable template; required Name; duplicate names skipped per outlet; opening qty posts a stock movement. |
| 2026-12-25 | **Dashboard / Reports:** result charts use a distinct colour per bar/slice; chart type picker (Bar, Pie, Donut, Line, Area). |
| 2026-12-25 | **Customers:** Import Excel/CSV on `/customers`; required Name + Phone; duplicate phones skipped per sharing rule. |
| 2026-12-24 | **Reports profit:** Net Profit = Net Revenue (ex-GST) − Expenses − Staff Commissions, scoped by org, outlet, and report period. |
| 2026-12-23 | **§11 Screen connections:** shared collections + route load list + CompleteSale fan-out; write→refresh matrix; sync checklist. Graph lives in this file only (no code change). |
| 2026-12-05 | Public bootstrap: public DTOs only (no audit/email); locations include `orgId`+`status`; walk-in lookup is profile-only + phone index; admin membership create posts sale invoice; POS quote shows Recalculating until server quote returns |
| 2026-12-05 | API: unhandled errors return generic JSON 500 (details logged server-side only). Org/invoice services auto-`ADD COLUMN IF NOT EXISTS` for `walkInRewardMode` and invoice discount breakdown columns |
| 2026-12-05 | P0–P3 remediation: public book API + transactional booking; guest game `walkInRewardMode` Off/Scratch/Wheel/Both; membership benefits on Invoice Quote/CompleteSale; invoice discount columns; quote sequence id; voucher dedupe; public bootstrap DTO; walk-in minimal response; split pay; invoice detail; reports discount fallback |
| 2026-12-05 | **Reports:** invoice revenue = `invoice.total` (post-discount). Stylist revenue tile = sum of commission `baseAmount` (pre-discount line gross). Commission ledger matches insert at line price × qty |
| 2026-12-05 | **Guest games:** per-tier channel is authoritative; global mode only enables scratch/wheel channels |
| 2026-12-05 | Document GST fallback, tier thresholds, global vs per-tier guest games; server coupon pool on Quote/CompleteSale; customer optional dates NULL; public guest reward APIs |
| 2026-09-23 | Reward tiers choose scratch vs wheel per tier; pending prizes claimed on the next POS bill |
| 2026-09-23 | Coupon save binds integer and time columns to their PostgreSQL types |
| 2026-09-23 | Stock logic moved to backend: Remaining, CheckAvailability, Adjust, CompleteSale issues movements |
| 2026-09-23 | POS loyalty on server: Settings → Loyalty/Save; CompleteSale earns/redeems; customer cache sync |
| 2026-09-23 | Customer identity scoped to **org + outlet**; duplicate phone per outlet; fixtures + vitest added |
| 2026-09-22 | Customer API: numeric/date payload coercion; outlet from franchises |
| 2026-09-22 | Outlets terminology unified; roles seeded on register |
