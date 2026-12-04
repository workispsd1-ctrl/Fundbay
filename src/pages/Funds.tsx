import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AnimatedToggleGroup, GainPercent, Input, Skeleton } from "@wealthfolio/ui";
import { ChevronRight, Search } from "lucide-react";
import { crore, money, q, supabase, useAuth, useQuery, type Fund } from "../lib/api";
import { FundAvatar, Sparkline } from "../components/charts";
import { ErrorNote, Page, ReturnText, RiskBadge } from "../components/layout";

export const cagr = (r: number | null, years: number) => (r == null ? null : Math.pow(1 + r, 1 / years) - 1);

const SORTS = {
  aum: { label: "Fund size", fn: (a: Fund, b: Fund) => b.aum - a.aum },
  r1: { label: "1Y return", fn: (a: Fund, b: Fund) => (b.return_1y ?? -9) - (a.return_1y ?? -9) },
  r3: { label: "3Y return", fn: (a: Fund, b: Fund) => (b.return_3y ?? -9) - (a.return_3y ?? -9) },
  er: { label: "Lowest expense", fn: (a: Fund, b: Fund) => a.expense_ratio - b.expense_ratio },
};

export default function FundsPage() {
  const { user } = useAuth();
  const { data, error } = useQuery("funds", async () => {
    const [funds, sparks] = await Promise.all([
      q<Fund[]>(supabase.from("fund_list").select("*").eq("status", "active")),
      q<{ fund_id: number; points: number[] }[]>(supabase.rpc("fund_sparklines")),
    ]);
    return { funds, sparks: Object.fromEntries(sparks.map((s) => [s.fund_id, s.points])) as Record<number, number[]> };
  });
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("All");
  const [sort, setSort] = useState<keyof typeof SORTS>("aum");
  const funds = data?.funds;

  const categories = useMemo(() => ["All", ...new Set((funds || []).map((f) => f.category))], [funds]);
  const shown = useMemo(
    () => (funds || []).filter((f) => (cat === "All" || f.category === cat) && `${f.name} ${f.amc}`.toLowerCase().includes(query.toLowerCase())).sort(SORTS[sort].fn),
    [funds, query, cat, sort],
  );
  const best = funds?.reduce<Fund | null>((b, f) => (!b || (f.return_1y ?? -9) > (b.return_1y ?? -9) ? f : b), null);

  return (
    <Page>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-xl">
          <div className="text-2xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Mutual funds</div>
          <h1 className="mt-1 text-3xl md:text-4xl">Explore funds</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {funds?.length ?? "…"} curated schemes across equity, debt and hybrid categories. Buy by units at today's NAV. Every order is verified before allotment.
          </p>
        </div>
        {!user && (
          <div className="flex gap-2">
            <Link to="/register" className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">Open free account</Link>
            <Link to="/login" className="inline-flex h-10 items-center rounded-full bg-card px-5 text-sm font-semibold text-primary shadow-(--card-shadow)">Sign in</Link>
          </div>
        )}
      </div>

      {best && (
        <div className="mb-8 grid gap-3 sm:grid-cols-3">
          <Tile label="Top performer · 1Y" value={<ReturnText value={best.return_1y} />} hint={best.name} />
          <Tile label="Lowest expense ratio" value={`${Math.min(...funds!.map((f) => f.expense_ratio)).toFixed(2)}%`} hint="Index & debt funds" />
          <Tile label="Start from" value={money(Math.min(...funds!.map((f) => f.min_investment)), 0)} hint="Minimum investment" />
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <AnimatedToggleGroup size="sm" items={categories.map((c) => ({ value: c, label: c }))} value={cat} onValueChange={setCat} aria-label="Category" />
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search funds or AMCs" className="pl-9" />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} className="h-10 rounded-full bg-input-bg px-4 text-sm" aria-label="Sort by">
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v.label}</option>)}
        </select>
      </div>

      <ErrorNote>{error}</ErrorNote>

      <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
        <div className="hidden grid-cols-[minmax(0,1fr)_6rem_7rem_6rem_6rem_1rem] items-center gap-4 border-b px-5 py-3 text-xs font-medium text-muted-foreground md:grid">
          <span>Fund</span>
          <span>1Y trend</span>
          <span className="text-right">NAV</span>
          <span className="text-right">1Y</span>
          <span className="text-right">3Y CAGR</span>
          <span />
        </div>
        {!funds && Array.from({ length: 6 }, (_, i) => <div key={i} className="px-5 py-4"><Skeleton className="h-10 w-full" /></div>)}
        {shown.map((f, i) => (
          <Link
            key={f.id}
            to={`/funds/${f.id}`}
            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_6rem_7rem_6rem_6rem_1rem] ${i ? "border-t border-border/70" : ""}`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <FundAvatar name={f.name} category={f.category} size="size-10" />
              <div className="min-w-0">
                <div className="truncate font-medium">{f.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span>{f.amc}</span>
                  <span className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline">{crore(f.aum)}</span>
                  <RiskBadge risk={f.risk} />
                </div>
              </div>
            </div>
            <div className="hidden md:block"><Sparkline points={data?.sparks[f.id] ?? []} /></div>
            <div className="tnum hidden text-right text-sm md:block">{money(f.nav)}</div>
            <div className="text-right">
              <GainPercent value={f.return_1y ?? 0} variant="badge" />
              <div className="tnum mt-1 text-xs text-muted-foreground md:hidden">{money(f.nav)}</div>
            </div>
            <div className="hidden text-right text-sm md:block"><ReturnText value={cagr(f.return_3y, 3)} /></div>
            <ChevronRight className="hidden size-4 text-muted-foreground/60 md:block" />
          </Link>
        ))}
        {funds && !shown.length && <div className="py-12 text-center text-sm text-muted-foreground">No funds match your filters.</div>}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Past performance may or may not be sustained in future. Returns above 1 year are annualised.</p>
    </Page>
  );
}

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint: string }) {
  return (
    <div className="rounded-(--card-radius) bg-card px-5 py-4 shadow-(--card-shadow)">
      <div className="text-2xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">{label}</div>
      <div className="tnum font-heading mt-1.5 text-xl">{value}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</div>
    </div>
  );
}
