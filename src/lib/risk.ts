import { q, supabase } from "./api";

export const PROFILES = ["Conservative", "Moderately Conservative", "Moderate", "Moderately Aggressive", "Aggressive"] as const;
export type ProfileName = (typeof PROFILES)[number];
export const BUCKETS = ["Equity", "Hybrid", "Debt"] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface RiskQuestion {
  id: string;
  ord: number;
  dimension: "capacity" | "willingness";
  prompt: string;
  help: string;
  options: { label: string; points: number }[];
}
export interface RiskFlag {
  code: string;
  message: string;
}
export interface RiskAssessment {
  id: number;
  answers: Record<string, number>;
  capacity: number;
  willingness: number;
  score: number;
  profile: ProfileName;
  capped_by: string | null;
  flags: RiskFlag[];
  created_at: string;
}
export interface RiskReport {
  assessment: RiskAssessment;
  profile: { name: ProfileName; ord: number; summary: string; max_risk: string; max_rank: number; allocation: Record<Bucket, number> };
  history: { id: number; profile: ProfileName; score: number; created_at: string }[];
  holdings: { fund_id: number; name: string; bucket: Bucket; risk: string; value: number; above_profile: boolean }[];
  portfolio_risk: string | null;
  recommendations: {
    id: number;
    name: string;
    amc: string;
    category: string;
    risk: string;
    bucket: Bucket;
    min_investment: number;
    expense_ratio: number;
    return_1y: number | null;
    return_3y: number | null;
  }[];
}

export const PROFILE_TONE: Record<ProfileName, string> = {
  Conservative: "bg-success-subtle text-success-subtle-foreground",
  "Moderately Conservative": "bg-success-subtle text-success-subtle-foreground",
  Moderate: "bg-info-subtle text-info-subtle-foreground",
  "Moderately Aggressive": "bg-warning-subtle text-warning-subtle-foreground",
  Aggressive: "bg-destructive-subtle text-destructive-subtle-foreground",
};

export const RISK_ORDER = ["Low", "Low to Moderate", "Moderate", "Moderately High", "High", "Very High"];
export const riskRank = (risk: string) => RISK_ORDER.indexOf(risk) + 1;

export const loadRiskReport = () => q<RiskReport | null>(supabase.rpc("my_risk_profile"));

/** Current allocation by bucket, in % of portfolio value. */
export function currentAllocation(report: RiskReport): Record<Bucket, number> | null {
  const total = report.holdings.reduce((s, h) => s + h.value, 0);
  if (!total) return null;
  const out = { Equity: 0, Hybrid: 0, Debt: 0 };
  for (const h of report.holdings) out[h.bucket] += (h.value / total) * 100;
  return out;
}

/** Plain-language summary built from the rules alone. Shown when the AI summary is unavailable. */
export function rulesSummary(r: RiskReport): string {
  const a = r.assessment;
  const p = r.profile;
  const driver =
    a.capped_by === "horizon"
      ? "Because you need this money soon, your profile is capped regardless of your other answers."
      : a.willingness - a.capacity >= 25
        ? "You are comfortable with more risk than your finances can absorb, so the profile follows your financial capacity."
        : a.capacity - a.willingness >= 25
          ? "Your finances could carry more risk, but the profile respects how much ups and downs you are comfortable with."
          : "Your ability to absorb losses and your comfort with them point in the same direction.";
  const cur = currentAllocation(r);
  const gaps = cur ? BUCKETS.map((b) => ({ b, d: Math.round(cur[b] - p.allocation[b]) })).filter((g) => Math.abs(g.d) >= 10) : [];
  const above = r.holdings.filter((h) => h.above_profile);
  const portfolio = !cur
    ? `You have no holdings yet. A suggested starting mix is ${BUCKETS.filter((b) => p.allocation[b]).map((b) => `${p.allocation[b]}% ${b.toLowerCase()}`).join(", ")}.`
    : above.length
      ? `${above.length === 1 ? `${above[0].name} carries` : `${above.length} of your funds carry`} more risk than your profile allows (up to ${p.max_risk}).`
      : gaps.length
        ? `Your portfolio is ${gaps.map((g) => `${Math.abs(g.d)} points ${g.d > 0 ? "over" : "under"} target in ${g.b.toLowerCase()}`).join(" and ")}.`
        : "Your current holdings are close to the suggested mix for your profile.";
  const pick = r.recommendations[0];
  const next = pick ? ` A suitable fund to look at is ${pick.name} (${pick.category}, ${pick.risk.toLowerCase()} risk).` : "";
  return `Your profile is ${p.name} (score ${a.score} of 100). ${p.summary} ${driver}\n\n${portfolio}${next}\n\nThis is general guidance based on your answers, not personal financial advice.`;
}

/** AI-written explanation from the server. Resolves to null when AI is not configured or fails. */
export async function fetchRiskInsight(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  try {
    const res = await fetch("/api/risk-insight", { method: "POST", headers: { Authorization: `Bearer ${data.session.access_token}` } });
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) return null;
    const body = (await res.json()) as { text?: string };
    return body.text ?? null;
  } catch {
    return null;
  }
}
