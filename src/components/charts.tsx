import { useId, useMemo, useState, type ReactNode } from "react";
import { Card, cn, GainAmount, GainPercent, getInitialIntervalData, IntervalSelector, Skeleton, type TimePeriod } from "@wealthfolio/ui";
import { Area, AreaChart, ChartContainer, Line, LineChart, Tooltip, XAxis, YAxis } from "@wealthfolio/ui/chart";
import { CURRENCY, dateTime, money } from "../lib/api";

export interface Point {
  date: string;
  value: number;
  contribution?: number;
}

export function usePeriod(initial: TimePeriod = "1Y") {
  const [code, setCode] = useState<TimePeriod>(initial);
  const data = useMemo(() => getInitialIntervalData(code), [code]);
  const from = data.range?.from ? data.range.from.toISOString().slice(0, 10) : null;
  return { code, from, description: data.description, select: (c: TimePeriod) => setCode(c) };
}

export function periodStats(points: Point[]) {
  if (points.length < 2) return { gain: 0, pct: 0 };
  const a = points[0];
  const b = points[points.length - 1];
  const flows = (b.contribution ?? 0) - (a.contribution ?? 0);
  const gain = b.value - a.value - flows;
  const base = a.value + Math.max(flows, 0);
  return { gain, pct: base > 0 ? gain / base : 0 };
}

export function HistoryChart({ data, loading, height = "h-72" }: { data: Point[]; loading?: boolean; height?: string }) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState(false);
  if (loading) return <Skeleton className={cn(height, "w-full rounded-none opacity-40")} />;
  const up = data.length < 2 || data[data.length - 1].value >= data[0].value;
  const color = up ? "var(--investments)" : "var(--loss)";
  const hasFlows = data.some((d) => d.contribution != null);
  const values = data.flatMap((d) => (hasFlows ? [d.value, d.contribution ?? d.value] : [d.value]));
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.12, hi * 0.01);

  return (
    <ChartContainer config={{ value: { label: "Value", color } }} className={cn(height, "w-full")}>
      <AreaChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.2} />
            <stop offset="70%" stopColor={color} stopOpacity={0.12} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis hide dataKey="date" type="category" />
        <YAxis hide type="number" domain={[Math.max(0, lo - pad), hi + pad]} />
        <Tooltip
          position={{ y: -10 }}
          cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
          content={({ active, payload }) => {
            const p = active && payload?.[0]?.payload as Point | undefined;
            if (!p) return null;
            return (
              <div className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-(--overlay-shadow)">
                <div className="text-muted-foreground">{dateTime(p.date)}</div>
                <div className="tnum mt-0.5 font-heading text-base">{money(p.value)}</div>
                {p.contribution != null && <div className="tnum text-muted-foreground">Invested {money(p.contribution)}</div>}
              </div>
            );
          }}
        />
        <Area type="monotone" dataKey="value" stroke={color} strokeWidth={1.75} fill={`url(#fill-${id})`} isAnimationActive={false} activeDot={{ r: 4, stroke: "var(--background)", strokeWidth: 2, fill: color }} />
        {hasFlows && (
          <Area type="monotone" dataKey="contribution" stroke="var(--muted-foreground)" strokeDasharray="5 5" strokeOpacity={hover ? 0.8 : 0} fill="transparent" activeDot={false} isAnimationActive={false} />
        )}
      </AreaChart>
    </ChartContainer>
  );
}

export function PerformanceCard({
  caption,
  value,
  gain,
  pct,
  actions,
  data,
  loading,
  period,
}: {
  caption: ReactNode;
  value: number;
  gain: number;
  pct: number;
  actions?: ReactNode;
  data: Point[];
  loading?: boolean;
  period: ReturnType<typeof usePeriod>;
}) {
  const tint = gain < 0 ? "var(--loss)" : "var(--investments)";
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 md:px-6 md:pt-6">
        <div className="min-w-0">
          <div className="text-2xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">{caption}</div>
          <div className="tnum font-heading mt-1 text-display">{money(value)}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <GainAmount value={gain} currency={CURRENCY} displayCurrency={false} />
            <span className="h-4 border-e border-border" />
            <GainPercent value={pct} animated />
            <span className="text-xs text-muted-foreground">{period.description}</span>
          </div>
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
      <div className="mt-4 pb-4" style={{ backgroundImage: `linear-gradient(to top, color-mix(in srgb, ${tint} 12%, transparent), transparent 70%)` }}>
        {data.length ? (
          <HistoryChart data={data} loading={loading} height="h-64" />
        ) : (
          <div className="grid h-64 place-items-center text-sm text-muted-foreground">{loading ? "" : "Not enough history for this period yet."}</div>
        )}
        <div className="mt-2 flex justify-center px-4">
          <IntervalSelector className="w-auto" value={period.code} onIntervalSelect={(c) => period.select(c)} isLoading={loading} />
        </div>
      </div>
    </Card>
  );
}

export function DashboardCard({ title, meta, action, padded = true, className, children }: { title: string; meta?: ReactNode; action?: ReactNode; padded?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className="w-full">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-2">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {action ?? (meta && <span className="text-xs font-medium tracking-wide text-muted-foreground/70 uppercase">{meta}</span>)}
      </div>
      <Card className={cn(padded && "p-3 md:p-4", className)}>{children}</Card>
    </section>
  );
}

const AVATAR_TONES: Record<string, string> = {
  Equity: "bg-[#e1eceb] text-[#1a4f8c]",
  ELSS: "bg-[#f0eaec] text-[#a02f6f]",
  Index: "bg-[#ddf1e4] text-[#24837b]",
  Hybrid: "bg-[#faeec6] text-[#664d01]",
  Debt: "bg-[#f0eaf4] text-[#5e409d]",
};
export function FundAvatar({ name, category, size = "size-9" }: { name: string; category: string; size?: string }) {
  const initials = name.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join("");
  return <span className={cn("grid shrink-0 place-items-center rounded-full text-xs font-semibold", size, AVATAR_TONES[category] ?? "bg-secondary")}>{initials}</span>;
}

export function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const up = points[points.length - 1] >= points[0];
  return (
    <ChartContainer config={{ v: { label: "NAV", color: up ? "var(--gain)" : "var(--loss)" } }} className="h-8 w-24">
      <LineChart data={points.map((v, i) => ({ i, v }))} margin={{ top: 2, bottom: 2, left: 0, right: 0 }}>
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Line type="monotone" dataKey="v" stroke="var(--color-v)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ChartContainer>
  );
}

export const ItemSeparator = () => <div className="mx-3 h-px bg-border/70" />;
