import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button, GainPercent } from "@wealthfolio/ui";
import { ArrowLeft } from "lucide-react";
import { crore, dateTime, money, q, supabase, units, useAuth, useQuery, type Fund, type Holding } from "../lib/api";
import { DashboardCard, FundAvatar, PerformanceCard, periodStats, usePeriod, type Point } from "../components/charts";
import { ErrorNote, FullSpinner, Page, ReturnText, RiskBadge } from "../components/layout";
import { OrderDialog } from "../components/OrderDialog";
import { cagr } from "./Funds";

export default function FundDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const period = usePeriod("1Y");
  const { data, error } = useQuery(`fund:${id}`, async () => {
    const since = new Date(Date.now() - 1100 * 864e5).toISOString().slice(0, 10);
    const [fund, history] = await Promise.all([
      q<Fund>(supabase.from("fund_list").select("*").eq("id", id!).single()),
      q<{ date: string; nav: number }[]>(supabase.from("nav_history").select("date, nav").eq("fund_id", id!).gte("date", since).order("date")),
    ]);
    return { fund, history };
  });
  const investor = user?.role === "investor";
  const position = useQuery(investor ? `pos:${id}` : null, async () => {
    const [available, holdings] = await Promise.all([
      q<number>(supabase.rpc("available_units", { p_fund: Number(id) })),
      q<Holding[]>(supabase.rpc("my_holdings")),
    ]);
    return { available, holding: holdings.find((h) => h.fund_id === Number(id)) };
  });
  const [order, setOrder] = useState<"buy" | "sell" | null>(null);

  const points: Point[] = useMemo(
    () => (data?.history || []).filter((h) => !period.from || h.date >= period.from).map((h) => ({ date: h.date, value: h.nav })),
    [data, period.from],
  );

  if (error) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <FullSpinner />;
  const { fund } = data;
  const stats = periodStats(points);
  const startOrder = (t: "buy" | "sell") => (user ? setOrder(t) : navigate(`/login?next=/funds/${fund.id}`));
  const held = position.data?.holding;

  const facts: [string, React.ReactNode][] = [
    ["1Y return", <ReturnText value={fund.return_1y} />],
    ["3Y CAGR", <ReturnText value={cagr(fund.return_3y, 3)} />],
    ["Expense ratio", `${fund.expense_ratio.toFixed(2)}%`],
    ["Fund size", crore(fund.aum)],
    ["Min. investment", money(fund.min_investment, 0)],
    ["Exit load", fund.exit_load],
    ["Fund manager", fund.fund_manager || "—"],
    ["Benchmark", fund.benchmark || "—"],
  ];

  return (
    <Page className="space-y-8">
      <div>
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
          <ArrowLeft className="size-4" /> Explore
        </Link>
        <div className="mt-4 flex items-center gap-3">
          <FundAvatar name={fund.name} category={fund.category} size="size-11" />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold tracking-tight">{fund.name}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {fund.amc} · {fund.category}
              <RiskBadge risk={fund.risk} />
              {fund.status === "suspended" && <span className="rounded-full bg-destructive-subtle px-2 py-0.5 font-medium text-destructive-subtle-foreground">Not accepting orders</span>}
            </div>
          </div>
        </div>
      </div>

      <PerformanceCard
        caption={`NAV · as of ${dateTime(fund.nav_date)}`}
        value={fund.nav}
        gain={stats.gain}
        pct={stats.pct}
        data={points}
        period={period}
        actions={
          user?.role !== "admin" && (
            <>
              {!!position.data?.available && <Button variant="outline" onClick={() => startOrder("sell")}>Redeem</Button>}
              <Button disabled={fund.status !== "active"} onClick={() => startOrder("buy")}>Buy units</Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="space-y-8">
          <DashboardCard title="Key metrics" padded={false} className="overflow-hidden">
            <dl className="grid grid-cols-2 gap-px bg-border/60 sm:grid-cols-4">
              {facts.map(([k, v]) => (
                <div key={k} className="bg-card px-4 py-4">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="tnum mt-1 truncate text-sm font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </DashboardCard>
          <DashboardCard title="About this fund">
            <p className="text-sm leading-relaxed text-muted-foreground">{fund.description || "No description provided."}</p>
          </DashboardCard>
        </div>

        <DashboardCard title="Your position">
          {held ? (
            <div className="space-y-4">
              <div>
                <div className="text-xs text-muted-foreground">Current value</div>
                <div className="tnum font-heading text-2xl">{money(held.value)}</div>
                <div className="mt-1 flex items-center gap-2 text-sm">
                  <span className={held.gain >= 0 ? "tnum text-gain" : "tnum text-loss"}>{held.gain >= 0 ? "+" : ""}{money(held.gain)}</span>
                  <GainPercent value={held.gain_pct} variant="badge" />
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Units</dt><dd className="tnum font-semibold">{units(held.units)}</dd></div>
                <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Avg. cost</dt><dd className="tnum font-semibold">{money(held.avg_cost)}</dd></div>
                <div className="col-span-2 rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Invested</dt><dd className="tnum font-semibold">{money(held.invested)}</dd></div>
              </dl>
            </div>
          ) : user?.role === "admin" ? (
            <p className="text-sm text-muted-foreground">Signed in as admin. Use an investor account to transact.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {user ? "You don't hold this fund yet." : "Sign in to invest. It takes under a minute."} Minimum investment is {money(fund.min_investment, 0)}.
              </p>
              <Button className="w-full" disabled={fund.status !== "active"} onClick={() => startOrder("buy")}>Buy units</Button>
            </div>
          )}
        </DashboardCard>
      </div>

      {order && (
        <OrderDialog
          fund={fund}
          type={order}
          availableUnits={position.data?.available ?? 0}
          onClose={() => {
            setOrder(null);
            position.reload();
          }}
        />
      )}
    </Page>
  );
}
