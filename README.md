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
