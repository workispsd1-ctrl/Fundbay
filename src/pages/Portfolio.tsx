import { Fragment, useMemo } from "react";
import { Link } from "react-router";
import { buttonVariants, cn, GainAmount, GainPercent } from "@wealthfolio/ui";
import { Cell, ChartContainer, ChartTooltip, ChartTooltipContent, Pie, PieChart } from "@wealthfolio/ui/chart";
import { AlertTriangle, ChevronRight, Plus, ShieldCheck } from "lucide-react";
import { loadRiskReport, PROFILE_TONE, type RiskReport } from "../lib/risk";
import { CURRENCY, dateTime, money, q, supabase, units, useAuth, useQuery, type Holding, type Order } from "../lib/api";
import { DashboardCard, FundAvatar, ItemSeparator, PerformanceCard, periodStats, usePeriod, type Point } from "../components/charts";
import { Empty, ErrorNote, FullSpinner, Page, StatusBadge } from "../components/layout";

export default function PortfolioPage() {
  const { user } = useAuth();
  const period = usePeriod("1Y");
  const base = useQuery("portfolio", async () => {
    const [holdings, orders] = await Promise.all([
      q<Holding[]>(supabase.rpc("my_holdings")),
      q<Order[]>(supabase.from("orders").select("*, funds(name, category)").eq("user_id", user!.id).order("id", { ascending: false }).limit(6)),
    ]);
    return { holdings, orders };
  });
  const risk = useQuery("risk-report", async () => ({ report: await loadRiskReport() }));
  const history = useQuery(`history:${period.from}`, () =>
    q<{ date: string; total_value: number; net_contribution: number }[]>(supabase.rpc("my_portfolio_history", { p_from: period.from })),
  );
  const points: Point[] = useMemo(() => (history.data || []).map((r) => ({ date: r.date, value: r.total_value, contribution: r.net_contribution })), [history.data]);

  if (base.error) return <div className="p-8"><ErrorNote>{base.error}</ErrorNote></div>;
  if (!base.data) return <FullSpinner />;
  const { holdings, orders } = base.data;
  const value = holdings.reduce((s, h) => s + h.value, 0);
  const invested = holdings.reduce((s, h) => s + h.invested, 0);
  const stats = periodStats(points);
  const byCat = Object.entries(holdings.reduce<Record<string, number>>((m, h) => ({ ...m, [h.category]: (m[h.category] || 0) + h.value }), {}))
    .map(([category, v]) => ({ category, value: v }))
    .sort((a, b) => b.value - a.value);

  return (
    <Page className="space-y-8">
      <PerformanceCard
        caption="Investments"
        value={value}
        gain={stats.gain}
        pct={stats.pct}
        data={points}
        loading={!history.data && !history.error}
        period={period}
        actions={<Link to="/" className={buttonVariants()}><Plus className="size-4" /> Invest</Link>}
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <DashboardCard title="Holdings" meta={`${holdings.length} funds`} padded={false}>
          {holdings.length ? (
            <>
              <div className="flex items-center justify-between px-4 pt-4 pb-3 text-xs text-muted-foreground">
                <span>Invested {money(invested)}</span>
                <span className="flex items-center gap-2">
                  Total return <GainAmount value={value - invested} currency={CURRENCY} displayCurrency={false} className="text-xs" />
                </span>
              </div>
              <ItemSeparator />
              {holdings.map((h, i) => (
                <Fragment key={h.fund_id}>
                  {i > 0 && <ItemSeparator />}
                  <Link to={`/funds/${h.fund_id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                    <FundAvatar name={h.name} category={h.category} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{h.name}</div>
                      <div className="tnum text-xs text-muted-foreground">{units(h.units)} units · avg {money(h.avg_cost)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tnum text-sm font-medium">{money(h.value)}</div>
                      <GainPercent value={h.gain_pct} variant="badge" className="mt-0.5 text-2xs" />
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground/60" />
                  </Link>
                </Fragment>
              ))}
            </>
          ) : (
            <div className="p-4"><Empty title="No holdings yet">Units appear here once your purchase is approved.</Empty></div>
          )}
        </DashboardCard>

        <div className="space-y-8">
          {risk.data && <RiskCard report={risk.data.report} />}
          <DashboardCard title="Allocation" meta="by category">
            {byCat.length ? (
              <div className="flex items-center gap-4">
                <ChartContainer config={Object.fromEntries(byCat.map((c, i) => [c.category, { label: c.category, color: `var(--chart-${i + 1})` }]))} className="aspect-square h-32 shrink-0">
                  <PieChart>
                    <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="category" formatter={(v, n) => `${n}  ${money(Number(v), 0)}`} />} />
                    <Pie data={byCat} dataKey="value" nameKey="category" innerRadius={40} outerRadius={60} paddingAngle={2} cornerRadius={4} strokeWidth={0}>
                      {byCat.map((c, i) => <Cell key={c.category} fill={`var(--chart-${i + 1})`} />)}
                    </Pie>
                  </PieChart>
                </ChartContainer>
                <div className="flex-1 space-y-2 text-sm">
                  {byCat.map((c, i) => (
                    <div key={c.category} className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full" style={{ background: `var(--chart-${i + 1})` }} />
                      {c.category}
                      <span className="tnum ml-auto text-muted-foreground">{((c.value / value) * 100).toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Your allocation appears after your first allotment.</p>
            )}
          </DashboardCard>

          <DashboardCard title="Recent activity" action={<Link to="/orders" className="text-xs font-medium text-primary">View all</Link>} padded={false}>
            {orders.length ? (
              orders.map((o, i) => (
                <Fragment key={o.id}>
                  {i > 0 && <ItemSeparator />}
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{o.funds?.name}</div>
                      <div className="text-xs text-muted-foreground">{o.type === "buy" ? "Buy" : "Redeem"} · {units(o.units)} units · {dateTime(o.created_at)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tnum text-sm">{money(o.amount)}</div>
                      <StatusBadge status={o.status} />
                    </div>
                  </div>
                </Fragment>
              ))
            ) : (
              <p className="p-4 text-sm text-muted-foreground">No orders yet.</p>
            )}
          </DashboardCard>
        </div>
      </div>
    </Page>
  );
}

function RiskCard({ report }: { report: RiskReport | null }) {
  if (!report) {
    return (
      <Link to="/risk-profile" className="flex items-center gap-3 rounded-(--card-radius) bg-primary/10 p-4 transition-colors hover:bg-primary/15">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><ShieldCheck className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Find your risk profile</div>
          <div className="text-xs text-muted-foreground">Two minutes. Get funds matched to you.</div>
        </div>
        <ChevronRight className="size-4 text-primary" />
      </Link>
    );
  }
  const above = report.holdings.filter((h) => h.above_profile).length;
  return (
    <DashboardCard title="Risk profile" action={<Link to="/risk-profile" className="text-xs font-medium text-primary">View</Link>}>
      <div className="flex items-center justify-between gap-2">
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", PROFILE_TONE[report.profile.name])}>{report.profile.name}</span>
        <span className="tnum text-xs text-muted-foreground">score {report.assessment.score}/100</span>
      </div>
      {above > 0 ? (
        <p className="mt-3 flex gap-1.5 text-xs text-warning"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{above} holding{above > 1 ? "s are" : " is"} riskier than your profile.</p>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">Funds up to {report.profile.max_risk} risk fit you.</p>
      )}
    </DashboardCard>
  );
}
