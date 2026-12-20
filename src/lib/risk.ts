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
  options: { label: string; points: number; max_profile?: string; flag?: RiskFlag }[];
  weight: number;
  active: boolean;
}
export type ScoringMethod = "weaker_leads" | "weighted";
export interface RiskSettings {
  method: ScoringMethod;
  capacity_weight: number;
  nudge: number;
  updated_at: string;
}
/** Weights an assessment was scored with. Null on assessments taken before scoring was configurable. */
export interface RiskScoring {
  method: ScoringMethod;
  capacity_weight: number;
  nudge: number;
  questions: Record<string, { dimension: "capacity" | "willingness"; weight: number; points: number; max: number }>;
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
  scoring: RiskScoring | null;
  source: "investor" | "rescore";
  created_at: string;
}
export interface RiskReport {
  assessment: RiskAssessment;
  profile: { name: ProfileName; ord: number; summary: string; max_risk: string; max_rank: number; allocation: Record<Bucket, number> };
  history: { id: number; profile: ProfileName; score: number; source: "investor" | "rescore"; created_at: string }[];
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

/** One line on how capacity and willingness were combined into the overall score. */
export function combineRule(s: Pick<RiskScoring, "method" | "capacity_weight" | "nudge"> | null): string {
  const m = s ?? { method: "weaker_leads", capacity_weight: 50, nudge: 25 };
  return m.method === "weighted"
    ? `Weighted ${m.capacity_weight}% on your finances and ${100 - m.capacity_weight}% on your attitude to risk.`
    : m.nudge
      ? `The lower of the two leads; the higher one adds ${m.nudge}% of the gap.`
      : "The lower of the two sets the score.";
}

/** The AI-written summary is switched off for now: the page shows the rules-based summary built from the answers. */
export const SHOW_AI_SUMMARY = false;

export interface AnswerRow {
  id: string;
  prompt: string;
  dimension: "capacity" | "willingness";
  answer: string;
  points: number;
  max: number;
  weight: number;
  /** Points lost on this question as a share of its factor's total, 0..1. Higher = held the profile back more. */
  drag: number;
}

/** Each answered question with the points, top points and weight the assessment was scored with. */
export function answerBreakdown(a: RiskAssessment, questions: RiskQuestion[]): AnswerRow[] {
  const rows = questions
    .filter((qn) => a.answers[qn.id] != null && qn.options[a.answers[qn.id]])
    .map((qn) => {
      const used = a.scoring?.questions[qn.id];
      const opt = qn.options[a.answers[qn.id]];
      return {
        id: qn.id,
        prompt: qn.prompt,
        dimension: used?.dimension ?? qn.dimension,
        answer: opt.label,
        points: used?.points ?? opt.points,
        max: used?.max ?? Math.max(...qn.options.map((o) => o.points)),
        weight: used?.weight ?? 1,
        drag: 0,
      };
    });
  for (const dim of ["capacity", "willingness"] as const) {
    const inDim = rows.filter((r) => r.dimension === dim);
    const total = inDim.reduce((t, r) => t + r.weight * r.max, 0);
    for (const r of inDim) r.drag = total ? (r.weight * (r.max - r.points)) / total : 0;
  }
  return rows;
}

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
export function rulesSummary(r: RiskReport, questions: RiskQuestion[] = []): string {
  const a = r.assessment;
  const p = r.profile;
  const weighted = a.scoring?.method === "weighted";
  const driver =
    a.capped_by === "horizon"
      ? "Because you need this money soon, your profile is capped regardless of your other answers."
      : weighted
        ? `Your score weighs your finances (${a.capacity} of 100) and your comfort with risk (${a.willingness} of 100). ${combineRule(a.scoring)}`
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
  const held = answerBreakdown(a, questions)
    .filter((x) => x.drag >= 0.08)
    .sort((x, y) => y.drag - x.drag)
    .slice(0, 2)
    .map((x) => `"${x.answer}" (${x.prompt.replace(/\?$/, "").toLowerCase()})`);
  const answers = held.length ? ` The answers that kept your score down most were ${held.join(" and ")}.` : "";
  return `Your profile is ${p.name} (score ${a.score} of 100). ${p.summary} ${driver}${answers}\n\n${portfolio}${next}\n\nThis is general guidance based on your answers, not personal financial advice.`;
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
