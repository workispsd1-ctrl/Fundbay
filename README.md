# Fundbay — mutual fund platform

React + Vite frontend on a dedicated Supabase project (`fundbay`, ref `cndgsofuallkklsgssfm`, ap-south-1).
UI components come from [`@wealthfolio/ui`](https://www.npmjs.com/package/@wealthfolio/ui) (MIT, from the Wealthfolio repo); theme tokens in `src/index.css` are our own.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # live end-to-end flow test against Supabase (creates + deletes a temp user)
npm run build
```

`.env.local` (git-ignored) holds `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (test only, never shipped to the browser) and the DB password.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@fundbay.local | admin123 |
| Investor | investor@fundbay.local | investor123 |

## What's where

- **Public** `/` fund list (search, category, sort) and `/funds/:id` (NAV chart, facts) — no login needed.
- **Investor** `/portfolio` holdings, allocation, order history. Buy units → dummy card payment → order `pending`. Redeem units the same way (no payment).
- **Admin** `/admin` overview, `/admin/orders` approve/reject queue, `/admin/funds` add/edit funds, publish NAV, pause orders, `/admin/investors`.

## Data rules (in Postgres, `supabase/migrations/`)

- Orders are created only through `place_order()` (price = NAV at order time, min investment, 3-dp units, redemption ≤ approved − pending sells) and decided only through `decide_order()` (admin only, pending only, reason required on reject).
- Units are allotted on approval; holdings are derived from approved orders (`holdings_for()`).
- Publishing a NAV writes `nav_history` via trigger; returns are computed in the `fund_list` view.
- Dummy gateway: any 16-digit card works; a card ending in `0000` is declined. Replace that block in `place_order()` with a real PSP webhook when going live.
- New signups are auto-confirmed (demo). Turn `mailer_autoconfirm` off in Supabase Auth before production.

## IPOs (`/ipos`, `/admin/ipos`)

- Phase comes from dates + DB state: upcoming → open → closed → allotted → listed (`ipo_phase()`).
- Investors bid via `apply_ipo()`: 1..max lots, price inside the band or cut-off (= band high), dummy UPI mandate (IDs starting `fail` are declined). One live application per investor; cancellable only while open.
- Admin: `close_ipo_now()`, `allot_ipo(price)` (bids below price rejected; if oversubscribed, 1 lot per applicant by lottery, then leftovers pro rata), `list_ipo(listing_price)`.
- Issue/listing price columns can only be set through those functions (column grants).

Promote someone to admin: `update profiles set role = 'admin' where email = '…';`

## Risk scoring (`/admin/risk-scoring`)

- Each question has a **weight** (0–10, default 1). A question's share of its factor is weight × its highest answer's points. Weight 0 still asks the question; its caps (e.g. short horizon) and flags still apply.
- Each answer's **points** (0–10) are editable. Labels, caps and flags are not.
- **How the two factors combine** (`risk_settings`): *weaker factor leads* (default: weaker + 25% of the gap) or a *weighted average* (e.g. 60% capacity / 40% attitude).
- **Review & save** re-scores every investor's last answers with the draft (`admin_preview_risk_scoring`) and lists whose profile would change. Saving (`admin_save_risk_scoring`) can also re-score them now: that adds an assessment with `source = 'rescore'`; otherwise new weights apply to new assessments only.
- Every assessment stores the weights it was scored with in `risk_assessments.scoring`.
- Adding a question never changes an existing investor's result. Investors who haven't answered every active question are skipped by re-scoring and keep their last assessment (and the weights recorded on it) until they retake; their risk page asks them to.

## KYC (`/kyc`, `/admin/kyc`)

- Sign-up is two steps: create a login, then submit KYC (details + PAN card, address proof and photo, stored in the private `kyc` bucket under the user's own folder).
- Until an admin approves, an investor who signs in only sees their KYC status (form, pending or rejected with the reason). Orders, IPO bids and risk assessments are refused in the database (`require_kyc` trigger), not just hidden in the app.
- Admin `/admin/kyc`: pending queue, details and documents, **Download profile** (PDF of the details with the photo, PAN card and address proof), approve, or reject with a reason; a rejected investor corrects and resubmits. Every submission is kept in `kyc_submissions`.
- Accounts that existed before KYC was added are marked approved (`kyc_note` says so).
