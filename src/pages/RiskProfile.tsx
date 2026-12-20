import { Fragment, useState } from "react";
import { Link } from "react-router";
import { Button, cn, Skeleton } from "@wealthfolio/ui";
import { AlertTriangle, ArrowLeft, ChevronRight, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import { dateTime, money, q, supabase, useQuery } from "../lib/api";
import { answerBreakdown, BUCKETS, combineRule, currentAllocation, fetchRiskInsight, loadRiskReport, PROFILE_TONE, PROFILES, rulesSummary, SHOW_AI_SUMMARY, type RiskQuestion, type RiskReport } from "../lib/risk";
import { DashboardCard, FundAvatar, ItemSeparator } from "../components/charts";
import { ErrorNote, FullSpinner, Page, ReturnText, RiskBadge } from "../components/layout";
import { cagr } from "./Funds";

export default function RiskProfilePage() {
  // Wrapped so that "loading" (data null) differs from "no assessment yet" (report null).
  const res = useQuery("risk-report", async () => ({ report: await loadRiskReport() }));
  const [retake, setRetake] = useState(false);

  if (res.error) return <div className="p-8"><ErrorNote>{res.error}</ErrorNote></div>;
  if (!res.data) return <FullSpinner />;
  const { report } = res.data;
  if (!report || retake) {
    return (
      <Questionnaire
        onCancel={report ? () => setRetake(false) : undefined}
        onDone={() => {
          setRetake(false);
          res.reload();
        }}
      />
    );
  }
  return <Result report={report} onRetake={() => setRetake(true)} />;
}

function Questionnaire({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const { data: questions, error } = useQuery("risk-questions", () => q<RiskQuestion[]>(supabase.from("risk_questions").select("*").eq("active", true).order("ord")));
  const [step, setStep] = useState(-1);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");

  if (error) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!questions) return <FullSpinner />;

  async function submit(final: Record<string, number>) {
    setBusy(true);
    setSubmitError("");
    try {
      await q(supabase.rpc("submit_risk_assessment", { p_answers: final }));
      onDone();
    } catch (e) {
      setSubmitError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (step < 0) {
    return (
      <Page className="max-w-2xl">
        <div className="rounded-(--card-radius) bg-card p-6 shadow-(--card-shadow) md:p-8">
          <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></span>
          <h1 className="mt-4 text-2xl md:text-3xl">Find your risk profile</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {questions.length} quick questions about your finances and how you feel about market ups and downs. Takes about two minutes.
          </p>
          <ul className="mt-5 space-y-2 text-sm">
            <li className="flex gap-2"><span className="text-primary">1.</span> You get a risk rating from Conservative to Aggressive, with the reasons behind it.</li>
            <li className="flex gap-2"><span className="text-primary">2.</span> We suggest a mix of equity, hybrid and debt funds, and funds that fit.</li>
            <li className="flex gap-2"><span className="text-primary">3.</span> We check your current holdings against it and flag anything riskier than your profile.</li>
          </ul>
          <div className="mt-6 flex gap-2">
            {onCancel && <Button variant="outline" onClick={onCancel}>Cancel</Button>}
            <Button onClick={() => setStep(0)}>Start</Button>
          </div>
        </div>
      </Page>
    );
  }

  const qn = questions[step];
  const chosen = answers[qn.id];
  const choose = (i: number) => {
    const next = { ...answers, [qn.id]: i };
    setAnswers(next);
    if (step < questions.length - 1) setTimeout(() => setStep(step + 1), 180);
  };
  const last = step === questions.length - 1;

  return (
    <Page className="max-w-2xl">
      <div className="mb-4 flex items-center justify-between text-xs text-muted-foreground">
        <button className="inline-flex items-center gap-1 font-medium text-primary disabled:opacity-40" disabled={busy} onClick={() => (step ? setStep(step - 1) : onCancel ? onCancel() : setStep(-1))}>
          <ArrowLeft className="size-3.5" /> Back
        </button>
        <span className="tnum">Question {step + 1} of {questions.length}</span>
      </div>
      <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${((step + (chosen != null ? 1 : 0)) / questions.length) * 100}%` }} />
      </div>
      <div className="rounded-(--card-radius) bg-card p-6 shadow-(--card-shadow) md:p-8">
        <div className="text-2xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">{qn.dimension === "capacity" ? "Your finances" : "Your attitude to risk"}</div>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">{qn.prompt}</h2>
        {qn.help && <p className="mt-1.5 text-sm text-muted-foreground">{qn.help}</p>}
        <div className="mt-5 grid gap-2">
          {qn.options.map((o, i) => (
            <button
              key={i}
              onClick={() => choose(i)}
              disabled={busy}
              className={cn(
                "rounded-xl border px-4 py-3 text-left text-sm transition-colors",
                chosen === i ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:border-primary/50 hover:bg-muted/50",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        <ErrorNote>{submitError}</ErrorNote>
        {last && (
          <div className="mt-6 flex justify-end">
            <Button disabled={chosen == null || busy} onClick={() => submit(answers)}>{busy ? "Calculating…" : "See my profile"}</Button>
          </div>
        )}
      </div>
    </Page>
  );
}

function Result({ report, onRetake }: { report: RiskReport; onRetake: () => void }) {
  const a = report.assessment;
  const p = report.profile;
  const ai = useQuery(SHOW_AI_SUMMARY ? `risk-insight:${a.id}` : null, async () => ({ text: await fetchRiskInsight() }));
  const { data: questions } = useQuery("risk-questions", () => q<RiskQuestion[]>(supabase.from("risk_questions").select("*").order("ord")));
  const answers = questions ? answerBreakdown(a, questions) : [];
  const unanswered = (questions ?? []).filter((qn) => qn.active && a.answers[qn.id] == null);
  const cur = currentAllocation(report);
  const above = report.holdings.filter((h) => h.above_profile);

  return (
    <Page className="space-y-8">
      <div className="rounded-(--card-radius) bg-card p-6 shadow-(--card-shadow) md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <div className="text-2xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Your risk profile</div>
            <h1 className="mt-1 text-3xl md:text-4xl">{p.name}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{p.summary}</p>
            <p className="mt-1 text-xs text-muted-foreground">Funds up to <span className="font-medium text-foreground">{p.max_risk}</span> risk fit this profile · assessed {dateTime(a.created_at)}</p>
          </div>
          <Button variant="outline" onClick={onRetake}><RotateCcw className="size-4" /> Retake</Button>
        </div>
        <Scale ord={p.ord} score={a.score} />
        {unanswered.length > 0 && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-info-subtle px-4 py-3 text-sm text-info-subtle-foreground">
            <span>
              The questionnaire has been updated with {unanswered.length} new {unanswered.length === 1 ? "question" : "questions"}. Retake it so your profile
              reflects your full situation.
            </span>
            <Button size="sm" onClick={onRetake}><RotateCcw className="size-4" /> Retake now</Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
        <DashboardCard
          title="What this means for you"
          action={
            SHOW_AI_SUMMARY && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                <Sparkles className="size-3.5" />
                {!ai.data ? "Writing…" : ai.data.text ? "AI summary" : "Summary"}
              </span>
            )
          }
        >
          <Insight text={!questions ? undefined : SHOW_AI_SUMMARY ? (ai.data ? ai.data.text : undefined) : null} report={report} questions={questions ?? []} />
        </DashboardCard>

        <DashboardCard title="How your score was built">
          <div className="space-y-4">
            <Bar label="Ability to absorb losses" hint="Age, time horizon, income, savings" value={a.capacity} />
            <Bar label="Comfort with ups and downs" hint="Reactions, goals, experience" value={a.willingness} />
            <div className="border-t pt-3 text-xs text-muted-foreground">
              {combineRule(a.scoring)} Overall score <span className="tnum font-semibold text-foreground">{a.score}</span> of 100.
            </div>
            {a.flags.map((f) => (
              <div key={f.code} className="flex gap-2 rounded-lg bg-warning-subtle px-3 py-2 text-xs text-warning-subtle-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {f.message}
              </div>
            ))}
          </div>
        </DashboardCard>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <DashboardCard title="Suggested mix" meta={cur ? "target vs yours" : "target"}>
          <div className="space-y-4">
            {BUCKETS.map((b) => (
              <div key={b}>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span>{b}</span>
                  <span className="tnum text-muted-foreground">
                    {p.allocation[b]}%{cur && <> · yours <span className={cn("font-medium", Math.abs(cur[b] - p.allocation[b]) >= 10 ? "text-warning" : "text-foreground")}>{Math.round(cur[b])}%</span></>}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-muted">
                  <div className="absolute inset-y-0 left-0 rounded-full bg-primary/35" style={{ width: `${p.allocation[b]}%` }} />
                  {cur && <div className="absolute -top-0.5 h-3 w-1 rounded-full bg-primary" style={{ left: `calc(${Math.min(cur[b], 100)}% - 2px)` }} />}
                </div>
              </div>
            ))}
            {cur && report.portfolio_risk && <p className="text-xs text-muted-foreground">Your portfolio's average risk is <span className="font-medium text-foreground">{report.portfolio_risk}</span>.</p>}
          </div>
          {above.length > 0 && (
            <div className="mt-4 rounded-lg bg-destructive-subtle px-3 py-2.5 text-xs text-destructive-subtle-foreground">
              <div className="font-semibold">Riskier than your profile</div>
              {above.map((h) => (
                <div key={h.fund_id} className="mt-1 flex justify-between gap-2"><span className="truncate">{h.name} · {h.risk}</span><span className="tnum">{money(h.value, 0)}</span></div>
              ))}
            </div>
          )}
        </DashboardCard>

        <DashboardCard title="Funds that fit your profile" padded={false}>
          {report.recommendations.length ? (
            report.recommendations.map((f, i) => (
              <Fragment key={f.id}>
                {i > 0 && <ItemSeparator />}
                <Link to={`/funds/${f.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                  <FundAvatar name={f.name} category={f.category} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{f.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{f.bucket} · min {money(f.min_investment, 0)} <RiskBadge risk={f.risk} /></div>
                  </div>
                  <div className="text-right text-xs">
                    <ReturnText value={cagr(f.return_3y, 3)} className="text-sm" />
                    <div className="text-muted-foreground">3Y CAGR</div>
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground/60" />
                </Link>
              </Fragment>
            ))
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No active funds match this profile right now.</p>
          )}
        </DashboardCard>
      </div>

      {answers.length > 0 && (
        <DashboardCard title="Your answers" padded={false}>
          {(["capacity", "willingness"] as const).map((dim) => (
            <div key={dim}>
              <div className="px-4 pt-3 pb-1 text-2xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                {dim === "capacity" ? "Your finances" : "Your attitude to risk"} · {dim === "capacity" ? a.capacity : a.willingness} of 100
              </div>
              {answers.filter((r) => r.dimension === dim).map((r) => (
                <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem]">
                  <span className="text-muted-foreground">{r.prompt}</span>
                  <span className="font-medium sm:order-none">{r.answer}</span>
                  <span className="col-span-2 flex items-center gap-2 sm:col-span-1">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${r.max ? (r.points / r.max) * 100 : 0}%` }} />
                    </span>
                    <span className="tnum w-12 text-right text-xs text-muted-foreground" title={r.weight !== 1 ? `Counts ×${r.weight}` : undefined}>
                      {r.points}/{r.max}{r.weight !== 1 && ` ×${r.weight}`}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ))}
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">More points means more room for risk. ×2 marks a question that counts double.</p>
        </DashboardCard>
      )}

      {report.history.length > 1 && (
        <DashboardCard title="Past assessments" padded={false}>
          {report.history.map((h, i) => (
            <Fragment key={h.id}>
              {i > 0 && <ItemSeparator />}
              <div className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", PROFILE_TONE[h.profile])}>{h.profile}</span>
                <span className="tnum text-xs text-muted-foreground">{h.source === "rescore" && "Updated scoring · "}score {h.score} · {dateTime(h.created_at)}</span>
              </div>
            </Fragment>
          ))}
        </DashboardCard>
      )}
      <p className="text-xs text-muted-foreground">
        {SHOW_AI_SUMMARY
          ? "Ratings come from fixed, auditable rules. The written summary is generated by AI from your result and does not change it."
          : "Your profile and this summary come only from your answers, scored with fixed, auditable rules."}
      </p>
    </Page>
  );
}

/** text: undefined while loading, null when AI is unavailable (falls back to the rules summary). */
function Insight({ text, report, questions }: { text: string | null | undefined; report: RiskReport; questions: RiskQuestion[] }) {
  if (text === undefined) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-4 h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }
  const body = text ?? rulesSummary(report, questions);
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {body.split(/\n\s*\n/).map((para, i) => <p key={i}>{para}</p>)}
    </div>
  );
}

function Scale({ ord, score }: { ord: number; score: number }) {
  return (
    <div className="mt-6">
      <div className="grid grid-cols-5 gap-1">
        {PROFILES.map((name, i) => (
          <div key={name}>
            <div className={cn("h-2 rounded-full", i + 1 === ord ? "bg-primary" : i + 1 < ord ? "bg-primary/30" : "bg-muted")} />
            <div className={cn("mt-1.5 hidden text-2xs sm:block", i + 1 === ord ? "font-semibold text-foreground" : "text-muted-foreground")}>{name}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 text-xs text-muted-foreground sm:hidden">Score {score} of 100</div>
    </div>
  );
}

function Bar({ label, hint, value }: { label: string; hint: string; value: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span>{label}</span>
        <span className="tnum font-medium">{value}</span>
      </div>
      <div className="mt-1.5 h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} /></div>
      <div className="mt-1 text-2xs text-muted-foreground">{hint}</div>
    </div>
  );
}
