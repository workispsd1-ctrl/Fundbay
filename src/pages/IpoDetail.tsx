import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button, Card } from "@wealthfolio/ui";
import { ArrowLeft } from "lucide-react";
import { dateTime, money, q, supabase, useAuth, useQuery, type Ipo, type IpoApplication } from "../lib/api";
import { DashboardCard } from "../components/charts";
import { AppStatusBadge, ApplyIpoDialog, IpoLogo, PhaseBadge, SubscriptionMeter, Timeline } from "../components/ipo";
import { ErrorNote, FullSpinner, Page, ReturnText } from "../components/layout";

export default function IpoDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: ipo, error, reload } = useQuery(`ipo:${id}`, async () => {
    const all = await q<Ipo[]>(supabase.rpc("ipo_list"));
    const found = all.find((i) => i.id === Number(id));
    if (!found) throw new Error("IPO not found");
    return found;
  });
  const investor = user?.role === "investor";
  const mine = useQuery(investor ? `ipo-app:${id}` : null, () =>
    q<IpoApplication[]>(supabase.from("ipo_applications").select("*").eq("ipo_id", Number(id)).eq("user_id", user!.id).neq("status", "cancelled")),
  );
  const [applying, setApplying] = useState(false);
  const [cancelErr, setCancelErr] = useState("");

  if (error) return <Page><ErrorNote>{error}</ErrorNote></Page>;
  if (!ipo) return <FullSpinner />;
  const app = mine.data?.[0];
  const gain = ipo.listing_price && ipo.issue_price ? ipo.listing_price / ipo.issue_price - 1 : null;

  async function cancel() {
    setCancelErr("");
    try {
      await q(supabase.rpc("cancel_ipo_application", { p_app: app!.id }));
      mine.reload();
      reload();
    } catch (e) {
      setCancelErr((e as Error).message);
    }
  }

  const facts: [string, React.ReactNode][] = [
    ["Price band", `${money(ipo.price_low, 0)} – ${money(ipo.price_high, 0)}`],
    ["Lot size", `${ipo.lot_size} shares`],
    ["Min. investment", money(ipo.lot_size * ipo.price_high, 0)],
    ["Max. retail bid", `${ipo.max_lots} lots · ${money(ipo.max_lots * ipo.lot_size * ipo.price_high, 0)}`],
    ["Issue size", `${money(ipo.issue_size_cr, 0)} Cr`],
    ["Retail quota", `${Math.floor(ipo.retail_shares / ipo.lot_size)} lots`],
    ["Issue price", ipo.issue_price ? money(ipo.issue_price) : "Set at allotment"],
    ["Listing price", ipo.listing_price ? <>{money(ipo.listing_price)} <ReturnText value={gain} className="text-xs" /></> : "—"],
  ];

  return (
    <Page className="space-y-8">
      <div>
        <Link to="/ipos" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary"><ArrowLeft className="size-4" /> IPOs</Link>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <IpoLogo symbol={ipo.symbol} size="size-14" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl md:text-3xl">{ipo.company}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {ipo.symbol} · {ipo.sector} <PhaseBadge phase={ipo.phase} />
            </div>
          </div>
          {ipo.phase === "open" && !app && user?.role !== "admin" && (
            <Button size="lg" onClick={() => (user ? setApplying(true) : navigate(`/login?next=/ipos/${ipo.id}`))}>Apply now</Button>
          )}
        </div>
      </div>

      <Card className="space-y-6 p-5 md:p-6">
        <Timeline ipo={ipo} />
        <SubscriptionMeter ipo={ipo} />
      </Card>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="space-y-8">
          <DashboardCard title="Issue details" padded={false} className="overflow-hidden">
            <dl className="grid grid-cols-2 gap-px bg-border/60 sm:grid-cols-4">
              {facts.map(([k, v]) => (
                <div key={k} className="bg-card px-4 py-4">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="tnum mt-1 text-sm font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </DashboardCard>
          <DashboardCard title="About the company">
            <p className="text-sm leading-relaxed text-muted-foreground">{ipo.description}</p>
          </DashboardCard>
        </div>

        <DashboardCard title="Your application">
          {app ? (
            <div className="space-y-4">
              <AppStatusBadge status={app.status} />
              <dl className="space-y-2 text-sm">
                <Row k="Bid" v={`${app.lots} lots · ${app.lots * ipo.lot_size} shares`} />
                <Row k="Price" v={app.cutoff ? `Cut-off (${money(app.bid_price)})` : money(app.bid_price)} />
                <Row k="Paid by card" v={`${money(app.amount_blocked)} · •••• ${app.card_last4 ?? ""}`} />
                {app.status === "allotted" && <Row k="Allotted" v={`${app.allotted_shares} shares`} />}
                {app.status === "allotted" && <Row k="Charged for allotted shares" v={money(app.amount_debited)} />}
                {(app.status === "allotted" || app.status === "not_allotted") && <Row k="Refunded" v={money(app.amount_blocked - app.amount_debited)} />}
                {app.status === "allotted" && ipo.listing_price && (
                  <Row k="Value at listing" v={<>{money(app.allotted_shares * ipo.listing_price)} <ReturnText value={gain} className="text-xs" /></>} />
                )}
              </dl>
              {app.status === "applied" && ipo.phase === "open" && (
                <Button variant="outline" className="w-full" onClick={cancel}>Cancel bid & refund</Button>
              )}
              {app.status === "applied" && ipo.phase !== "open" && <p className="text-xs text-muted-foreground">Allotment result on {dateTime(ipo.allotment_date)}.</p>}
              <ErrorNote>{cancelErr}</ErrorNote>
            </div>
          ) : ipo.phase === "open" ? (
            user?.role === "admin" ? (
              <p className="text-sm text-muted-foreground">Signed in as admin. Use an investor account to apply.</p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Bidding closes {dateTime(ipo.close_date)}. One application per investor.</p>
                <Button className="w-full" onClick={() => (user ? setApplying(true) : navigate(`/login?next=/ipos/${ipo.id}`))}>Apply now</Button>
              </div>
            )
          ) : (
            <p className="text-sm text-muted-foreground">
              {ipo.phase === "upcoming" ? `Bidding opens ${dateTime(ipo.open_date)}.` : "Bidding for this IPO has closed."}
            </p>
          )}
        </DashboardCard>
      </div>

      {applying && (
        <ApplyIpoDialog
          ipo={ipo}
          onClose={(applied) => {
            setApplying(false);
            if (applied) {
              mine.reload();
              reload();
            }
          }}
        />
      )}
    </Page>
  );
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted-foreground">{k}</dt>
    <dd className="tnum text-right font-medium">{v}</dd>
  </div>
);
