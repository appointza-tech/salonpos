# Krios end-to-end tests

Playwright (`@playwright/test`, TypeScript) for the Krios salon POS. Specs follow `bussines.md` and the regressions fixed in pull request #1.

The Vite dev server in this repo listens on **http://localhost:8080** (`frontend/vite.config.ts`), not Vite's usual 5173.

## Layout

```
e2e/
  playwright.config.ts    projects, traces, HTML report
  global-setup.ts         one admin login, saved storageState
  global-teardown.ts      deletes rows the suite created
  .env.example            placeholders only
  src/                    login, messaging block, cleanup registry, route list
  tests/                  one spec per area
```

Frontend `npm run test:e2e`, `test:e2e:ui` and `test:e2e:report` forward here.

## Configure

```sh
cd e2e
npm install
npx playwright install chromium
cp .env.example .env
```

Fill `.env` locally. Do not commit it.

| Variable | Required | Purpose |
| --- | --- | --- |
| `BASE_URL` | no | App origin. Default `http://localhost:8080`. Use a Cloudflare tunnel or `https://kriosapp.com` to hit a remote app. |
| `E2E_ADMIN_MOBILE` | yes | Workspace mobile or email for `/login`. |
| `E2E_ADMIN_PASSWORD` | yes | Password for that account. |
| `E2E_ORG_SLUG` | no | Public pages are `/{slug}` and `/{slug}/walk-in`. Example `dazzler-unisex-beauty-salon`. When empty, the suite reads the slug from the dashboard booking link. |
| `E2E_OUTLET_A_NAME` / `E2E_OUTLET_B_NAME` | no | Outlet labels in the header switcher. When empty, existing outlets are used. A second outlet is created (and later deleted) only if the org has one. |
| `E2E_OUTLET_A_ID` / `E2E_OUTLET_B_ID` | no | Numeric location ids. The receptionist API check uses B when set. |

Login is the real two-step flow: mobile or email (`POST /api/Auth/Identify`), then password. Global setup does this once and writes `e2e/.auth/admin.json`. A user **created by the suite** whose first login asks for a new password is handled in the test. The shared admin password is never changed; if that account is forced to rotate, setup stops and tells you to set a permanent password.

## Run locally

Start the API and the Vite app so `BASE_URL` serves the UI and `/api` (the dev server proxies `/api` to `VITE_API_URL`, default `http://localhost:5050`).

```sh
cd e2e
npm run test:e2e
```

UI mode and the HTML report:

```sh
npm run test:e2e:ui
npm run test:e2e:report
```

From `frontend/`: `npm run test:e2e`, `npm run test:e2e:ui`, `npm run test:e2e:report`.

## Run against a URL

```sh
cd e2e
BASE_URL=https://kriosapp.com \
E2E_ADMIN_MOBILE=... \
E2E_ADMIN_PASSWORD=... \
E2E_ORG_SLUG=dazzler-unisex-beauty-salon \
npm run test:e2e
```

The same variables work for a Cloudflare tunnel URL. Traces, screenshots and video are kept on failure. The HTML report is `e2e/playwright-report`.

GitHub Actions workflow `.github/workflows/e2e.yml` is **workflow_dispatch only**. Pass `base_url`. Store `E2E_ADMIN_MOBILE` and `E2E_ADMIN_PASSWORD` as repository secrets. `E2E_ORG_SLUG`, `E2E_OUTLET_A_NAME`, `E2E_OUTLET_B_NAME`, `E2E_OUTLET_A_ID` and `E2E_OUTLET_B_ID` are optional secrets.

## Projects

| Project | What it runs |
| --- | --- |
| `chromium` | Desktop Chrome. Every spec except the logged-out auth spec. Uses the saved admin session. |
| `chromium-auth` | Desktop Chrome with an empty session. Login, logout, wrong password. |
| `mobile` | Pixel 5. Public booking and walk-in only. |

Workers stay at 1. The suite shares one organisation, so revenue and role-count checks are not safe in parallel. Steps that share rows inside a spec are serial.

## What is covered

| Spec | Scenario |
| --- | --- |
| `auth` | Login, logout, wrong password. |
| `customers` | A newly created customer appears immediately, stays scoped to the active outlet, and the same phone is rejected again in the organisation. |
| `appointments` | Customer dropdown is populated, create, status change. |
| `memberships` | Create a plan, member dropdown shows the customer, the members list shows the name. |
| `pos-billing` | Two services (₹400 at GST 0% and ₹200 at 5%), stylist, UPI. GST 0% falls back to the salon default. Points follow `bussines.md`: `floor(taxable / earn unit) * points per unit` only when taxable is at least the minimum. The ₹600 taxable total expects the seeded program (₹100 → 1 pt, minimum ₹500) or any program for which ₹600 qualifies. Then: invoice, customer profile (invoice, ledger, visit), loyalty ledger Earn row, commissions, proportional service revenue, stylist revenue (`baseAmount`), and dashboard day revenue matches Reports. |
| `points-redemption` | Second bill redeems points, balance drops, ledger shows Redeem. A bill under the minimum earns 0. If the salon minimum is 0, that last check is skipped with a note. |
| `coupons` | Reference code is unique across schemes and applies the discount at POS. |
| `inventory` | Product, stock in, movements, a sale reduces stock and adds a Sale movement, oversell is blocked. |
| `staff` | Shift From/To date change stays responsive. Leave apply, approve, attendance shows Leave on today's IST row. |
| `walk-in-booking` | Public booking loads outlets, services and slots. A future IST day is not struck through as past (including 14:30 when that slot exists). A booking appears on admin appointments. Walk-in check-in shows in visit history and dashboard check-ins. The prize wheel is shown only when the form says a wheel is enabled. |
| `roles-access` | Repeated `/roles` visits do not insert roles. Users → Create User lists roles without opening `/roles`. A receptionist sees one outlet, not the other outlet's customers, and is denied `/reports`, `/settings`, `/users`, `/payroll`, `/roles`. `POST /api/Customer/Select` with the other location and `POST /api/User/Select` return 401 or 403. A stylist sees only their client and cannot open those admin URLs or `/pos`. |
| `smoke` | Every `createFileRoute` path under `frontend/src/routes`, with ids filled in. No uncaught page error, no 5xx, no blank body. |

`pos-billing` also covers **Reports expenses and profit**: after a POS sale and an approved expense, Reports shows net revenue (ex-GST), expenses, staff commissions, and net profit using `Profit = Net Revenue (ex-GST) − Expenses − Staff Commissions`.

Names created by the suite start with `QA TEST E2E <timestamp>`.

## Messaging

Tests never click **Send**, **Send on WhatsApp**, **Send to N selected**, or **Launch** on campaigns. `POST /api/Auth/SendOtp`, Meta Graph calls, and save/send routes whose path is WhatsApp, SMS or email are stubbed. If a spec still calls one, the test fails.

## Cleanup

`global-teardown.ts` (and an `afterAll` on the suite) deletes tracked rows through the app's own `POST /api/{Entity}/Delete`. There is no database connection in the tests.

**Invoices have no delete.** POS bills, the below-threshold bill, coupon redemptions and membership sales leave invoices. They stay in the org, tied to a customer whose name starts with `QA TEST E2E`. Loyalty ledger rows and commission rows are removed only when that entity exposes Delete; otherwise they remain under the same prefix. A failed delete is printed at the end and does not hide a passing test.

## List tests without credentials

`npx playwright test --list` does not log in. A real run needs `E2E_ADMIN_MOBILE` and `E2E_ADMIN_PASSWORD`.
