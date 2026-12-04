import { Fragment, useMemo } from "react";
import { Link } from "react-router";
import { buttonVariants } from "@wealthfolio/ui";
import { Bar, BarChart, ChartContainer, ChartTooltip, ChartTooltipContent, XAxis } from "@wealthfolio/ui/chart";
import { dateTime, money, q, supabase, units, useQuery, type Order } from "../../lib/api";
import { DashboardCard, ItemSeparator, PerformanceCard, periodStats, usePeriod, type Point } from "../../components/charts";
import { ErrorNote, FullSpinner, Page, Stat } from "../../components/layout";

interface Stats {
  platform_aum: number;
  investors: number;
  active_funds: number;
  pending_orders: number;
  pending_value: number;
  inflow_30d: number;
  daily: { day: string; buys: number; sells: number }[];
  by_category: { category: string; value: number }[];
}

export default function AdminOverview() {
  const period = usePeriod("1Y");
  const { data, error } = useQuery("admin-overview", async () => {
    const [stats, pending] = await Promise.all([
      q<Stats>(supabase.rpc("admin_stats")),
      q<Order[]>(supabase.from("orders").select("*, funds(name), profiles!orders_user_id_fkey(name, email)").eq("status", "pending").order("id").limit(5)),
    ]);
    return { stats, pending };
  });
  const history = useQuery(`aum:${period.from}`, () =>
    q<{ date: string; total_value: number; net_contribution: number }[]>(supabase.rpc("admin_aum_history", { p_from: period.from })),
  );
  const points: Point[] = useMemo(() => (history.data || []).map((r) => ({ date: r.date, value: r.total_value, contribution: r.net_contribution })), [history.data]);

  if (error) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <FullSpinner />;
  const { stats: s, pending } = data;
  const perf = periodStats(points);
  const catTotal = s.by_category.reduce((a, c) => a + c.value, 0);

  return (
    <Page className="space-y-8">
      <PerformanceCard
        caption="Platform AUM"
        value={s.platform_aum}
        gain={perf.gain}
        pct={perf.pct}
        data={points}
        loading={!history.data && !history.error}
        period={period}
        actions={s.pending_orders > 0 && <Link to="/admin/orders" className={buttonVariants()}>Review {s.pending_orders} pending</Link>}
      />

      <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Net inflow · 30 days">{money(s.inflow_30d, 0)}</Stat>
          <Stat label="Pending approvals" hint={`${money(s.pending_value, 0)} in queue`}>{s.pending_orders}</Stat>
          <Stat label="Investors">{s.investors}</Stat>
          <Stat label="Active funds">{s.active_funds}</Stat>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] lg:gap-10">
          <DashboardCard title="Awaiting approval" action={<Link to="/admin/orders" className="text-xs font-medium text-primary">Open queue</Link>} padded={false}>
            {pending.length ? (
              pending.map((o, i) => (
                <Fragment key={o.id}>
                  {i > 0 && <ItemSeparator />}
                  <Link to="/admin/orders" className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                    <span className={`rounded-md px-1.5 py-0.5 text-2xs font-semibold uppercase ${o.type === "buy" ? "bg-info-subtle text-info-subtle-foreground" : "bg-warning-subtle text-warning-subtle-foreground"}`}>
                      {o.type === "buy" ? "Buy" : "Sell"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{o.profiles?.name} · {o.funds?.name}</div>
                      <div className="text-xs text-muted-foreground">{units(o.units)} units · {dateTime(o.created_at)}</div>
                    </div>
                    <div className="tnum text-sm font-medium">{money(o.amount)}</div>
                  </Link>
                </Fragment>
              ))
            ) : (
              <p className="p-4 text-sm text-muted-foreground">You're all caught up.</p>
            )}
          </DashboardCard>

          <DashboardCard title="AUM by category">
            {s.by_category.length ? (
              <div className="space-y-3.5">
                <div className="flex h-2.5 overflow-hidden rounded-full">
                  {s.by_category.map((c, i) => <div key={c.category} style={{ width: `${(c.value / catTotal) * 100}%`, background: `var(--chart-${i + 1})` }} />)}
                </div>
                {s.by_category.map((c, i) => (
                  <div key={c.category} className="flex items-center gap-2 text-sm">
                    <span className="size-2.5 rounded-full" style={{ background: `var(--chart-${i + 1})` }} />
                    {c.category}
                    <span className="tnum ml-auto">{money(c.value, 0)}</span>
                    <span className="tnum w-12 text-right text-xs text-muted-foreground">{((c.value / catTotal) * 100).toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No approved holdings yet.</p>
            )}
          </DashboardCard>
        </div>

        <DashboardCard title="Order flow" meta="Last 30 days">
          {s.daily.length ? (
            <ChartContainer config={{ buys: { label: "Purchases", color: "var(--chart-1)" }, sells: { label: "Redemptions", color: "var(--chart-4)" } }} className="aspect-auto h-56 w-full">
              <BarChart data={s.daily}>
                <XAxis dataKey="day" tickLine={false} axisLine={false} tickFormatter={(d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="buys" fill="var(--color-buys)" radius={6} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="sells" fill="var(--color-sells)" radius={6} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No orders in the last 30 days.</p>
          )}
        </DashboardCard>
      </>
    </Page>
  );
}
