import { Fragment, useState } from "react";
import { Link } from "react-router";
import { AnimatedToggleGroup, Card } from "@wealthfolio/ui";
import { ChevronRight } from "lucide-react";
import { dateTime, money, q, supabase, useAuth, useQuery, type Ipo, type IpoApplication } from "../lib/api";
import { DashboardCard, ItemSeparator } from "../components/charts";
import { AppStatusBadge, IpoLogo, PhaseBadge } from "../components/ipo";
import { Empty, ErrorNote, Page, ReturnText } from "../components/layout";

const TABS = [
  { value: "live", label: "Open & upcoming" },
  { value: "closed", label: "Closed" },
  { value: "listed", label: "Listed" },
] as const;
type Tab = (typeof TABS)[number]["value"];
const inTab = (ipo: Ipo, tab: Tab) => (tab === "live" ? ["open", "upcoming"] : tab === "closed" ? ["closed", "allotted"] : ["listed"]).includes(ipo.phase);

const STEPS = [
  ["Bid", "Pick lots inside the price band, or tick cut-off, and pay by card."],
  ["Close", "Bidding runs 3 working days. Total bids vs shares on offer gives the subscription (e.g. 3× = three bids per share)."],
  ["Allotment", "Final price is fixed. If oversubscribed, retail lots go by lottery. Anything not allotted is refunded to your card."],
  ["Listing", "Shares hit your demat and start trading. The gap between issue and listing price is the listing gain."],
];

export default function IposPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("live");
  const { data, error } = useQuery("ipos", () => q<Ipo[]>(supabase.rpc("ipo_list")));
  const mine = useQuery(user?.role === "investor" ? "my-ipo-apps" : null, () =>
    q<IpoApplication[]>(supabase.from("ipo_applications").select("*, ipos(company, symbol, issue_price, listing_price)").eq("user_id", user!.id).order("id", { ascending: false })),
  );
  const shown = (data || []).filter((i) => inTab(i, tab));

  return (
    <Page className="space-y-8">
      <div>
        <div className="text-2xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Primary market</div>
        <h1 className="mt-1 text-3xl md:text-4xl">IPOs</h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">Apply for new share issues before they list on the exchange. Bid by lots and pay by card; anything not allotted is refunded.</p>
      </div>

      <Card className="grid gap-px overflow-hidden bg-border/60 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([t, d], i) => (
          <div key={t} className="bg-card p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground">{i + 1}</span>
              {t}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{d}</p>
          </div>
        ))}
      </Card>

      <div className="space-y-4">
        <AnimatedToggleGroup size="sm" items={TABS.map((t) => ({ value: t.value, label: t.label }))} value={tab} onValueChange={setTab} aria-label="IPO status" />
        <ErrorNote>{error}</ErrorNote>
        {data && !shown.length && <Empty title="Nothing here right now">Check the other tabs.</Empty>}
        <div className="grid gap-4 md:grid-cols-2">
          {shown.map((ipo) => <IpoCard key={ipo.id} ipo={ipo} />)}
        </div>
      </div>

      {user?.role === "investor" && (
        <DashboardCard title="My applications" padded={false}>
          {mine.data?.length ? (
            mine.data.map((a, i) => {
              const gain = a.status === "allotted" && a.ipos?.listing_price && a.ipos.issue_price ? a.ipos.listing_price / a.ipos.issue_price - 1 : null;
              return (
                <Fragment key={a.id}>
                  {i > 0 && <ItemSeparator />}
                  <Link to={`/ipos/${a.ipo_id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40">
                    <IpoLogo symbol={a.ipos?.symbol ?? "??"} size="size-9" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{a.ipos?.company}</div>
                      <div className="text-xs text-muted-foreground">{a.lots} lots · {dateTime(a.created_at)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tnum text-sm">{a.status === "allotted" ? `${a.allotted_shares} shares · ${money(a.amount_debited)}` : money(a.amount_blocked)}</div>
                      <div className="mt-0.5 flex items-center justify-end gap-2">
                        {gain != null && <ReturnText value={gain} className="text-xs" />}
                        <AppStatusBadge status={a.status} />
                      </div>
                    </div>
                  </Link>
                </Fragment>
              );
            })
          ) : (
            <p className="p-4 text-sm text-muted-foreground">You haven't applied to any IPOs yet.</p>
          )}
        </DashboardCard>
      )}
    </Page>
  );
}

function IpoCard({ ipo }: { ipo: Ipo }) {
  const minInvest = ipo.lot_size * ipo.price_high;
  const gain = ipo.listing_price && ipo.issue_price ? ipo.listing_price / ipo.issue_price - 1 : null;
  return (
    <Link to={`/ipos/${ipo.id}`} className="group block rounded-(--card-radius) bg-card p-5 shadow-(--card-shadow) transition-shadow hover:shadow-md">
      <div className="flex items-start gap-3">
        <IpoLogo symbol={ipo.symbol} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{ipo.company}</div>
          <div className="text-xs text-muted-foreground">{ipo.symbol} · {ipo.sector}</div>
        </div>
        <PhaseBadge phase={ipo.phase} />
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{ipo.issue_price ? "Issue price" : "Price band"}</dt>
          <dd className="tnum mt-0.5 font-medium">{ipo.issue_price ? money(ipo.issue_price, 0) : `${money(ipo.price_low, 0)}–${ipo.price_high}`}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{ipo.phase === "listed" ? "Listing gain" : "Min. investment"}</dt>
          <dd className="tnum mt-0.5 font-medium">{gain != null ? <ReturnText value={gain} /> : money(minInvest, 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{ipo.phase === "upcoming" ? "Opens" : ipo.phase === "open" ? "Closes" : "Subscribed"}</dt>
          <dd className="tnum mt-0.5 font-medium">{ipo.phase === "upcoming" ? dateTime(ipo.open_date) : ipo.phase === "open" ? dateTime(ipo.close_date) : `${ipo.subscription.toFixed(2)}×`}</dd>
        </div>
      </dl>
      <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3 text-xs text-muted-foreground">
        <span>{ipo.lot_size} shares/lot · Issue size {money(ipo.issue_size_cr, 0)} Cr</span>
        <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}
