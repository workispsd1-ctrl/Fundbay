import { useEffect, useMemo, useState } from "react";
import { Button, Checkbox, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Switch } from "@wealthfolio/ui";
import { ArrowDown, ArrowUp, ChevronDown, Plus, RotateCcw, Scale, Trash2, X } from "lucide-react";
import { dateTime, q, supabase, useQuery } from "../../lib/api";
import { combineRule, PROFILE_TONE, type ProfileName, type RiskQuestion, type RiskSettings, type ScoringMethod } from "../../lib/risk";
import { DashboardCard } from "../../components/charts";
import { ErrorNote, FullSpinner, Page, PageHeader } from "../../components/layout";

type Dimension = RiskQuestion["dimension"];
interface Draft {
  settings: Pick<RiskSettings, "method" | "capacity_weight" | "nudge">;
  questions: RiskQuestion[];
}
interface Impact {
  assessed: number;
  skipped: number;
  profile_changed: number;
  score_changed: number;
  applied: boolean;
  investors: { user_id: string; name: string; email: string; old_profile: ProfileName; new_profile: ProfileName; old_score: number; new_score: number }[];
}

const DIMENSIONS: { id: Dimension; title: string; hint: string }[] = [
  { id: "capacity", title: "Financial capacity", hint: "Can the investor afford losses? Age, horizon, income, savings." },
  { id: "willingness", title: "Attitude to risk", hint: "Is the investor comfortable with losses? Reactions, goals, experience." },
];
const selectCls = "h-(--input-height) rounded-(--control-radius) border border-(--field-border) bg-input-bg px-3 text-sm";
const topPoints = (qn: RiskQuestion) => Math.max(0, ...qn.options.map((o) => o.points));

/** The full question list in display order, plus settings. */
const payload = (d: Draft) => ({
  p_settings: d.settings,
  p_questions: d.questions.map((qn) => ({
    id: qn.id,
    prompt: qn.prompt,
    help: qn.help,
    dimension: qn.dimension,
    weight: qn.weight,
    active: qn.active,
    options: qn.options.map((o) => ({ label: o.label, points: o.points, max_profile: o.max_profile ?? null, flag: o.flag ?? null })),
  })),
});

const newId = () => `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function loadConfig() {
  const [questions, settings] = await Promise.all([
    q<RiskQuestion[]>(supabase.from("risk_questions").select("*").order("ord")),
    q<RiskSettings>(supabase.from("risk_settings").select("*").single()),
  ]);
  const answered = await q<string[]>(supabase.rpc("admin_answered_questions"));
  return { questions: questions.map((qn) => ({ ...qn, weight: Number(qn.weight) })), settings, answered: new Set(answered) };
}

export default function AdminRiskScoring() {
  const { data, error, reload } = useQuery("risk-scoring", loadConfig);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [notice, setNotice] = useState("");

  const original = useMemo<Draft | null>(
    () => (data ? { settings: { method: data.settings.method, capacity_weight: data.settings.capacity_weight, nudge: data.settings.nudge }, questions: data.questions } : null),
    [data],
  );
  useEffect(() => setDraft(original), [original]);
  const dirty = !!draft && !!original && JSON.stringify(payload(draft)) !== JSON.stringify(payload(original));

  if (error) return <Page><ErrorNote>{error}</ErrorNote></Page>;
  if (!draft || !data) return <FullSpinner />;

  const setSettings = (s: Partial<Draft["settings"]>) => setDraft({ ...draft, settings: { ...draft.settings, ...s } });
  const setQuestion = (id: string, patch: Partial<RiskQuestion>) =>
    setDraft({ ...draft, questions: draft.questions.map((qn) => (qn.id === id ? { ...qn, ...patch } : qn)) });

  const addQuestion = (dimension: Dimension) => {
    const qn: RiskQuestion = {
      id: newId(),
      ord: draft.questions.length + 1,
      dimension,
      prompt: "",
      help: "",
      options: [{ label: "", points: 0 }, { label: "", points: 4 }],
      weight: 1,
      active: true,
    };
    setDraft({ ...draft, questions: [...draft.questions, qn] });
    setOpen(qn.id);
  };
  const removeQuestion = (id: string) => setDraft({ ...draft, questions: draft.questions.filter((qn) => qn.id !== id) });
  /** Swap with the nearest question above/below in the same factor. */
  const move = (id: string, dir: -1 | 1) => {
    const list = [...draft.questions];
    const i = list.findIndex((qn) => qn.id === id);
    let j = i + dir;
    while (j >= 0 && j < list.length && list[j].dimension !== list[i].dimension) j += dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setDraft({ ...draft, questions: list });
  };
  const savedOptionCount = (id: string) => (data.answered.has(id) ? data.questions.find((qn) => qn.id === id)?.options.length ?? 0 : 0);

  const totals = Object.fromEntries(
    DIMENSIONS.map((d) => [d.id, draft.questions.filter((qn) => qn.active && qn.dimension === d.id).reduce((s, qn) => s + qn.weight * topPoints(qn), 0)]),
  ) as Record<Dimension, number>;
  const s = draft.settings;

  return (
    <Page className="space-y-6">
      <PageHeader
        title="Risk scoring"
        description="Add and edit the risk questions, and set how much each question and each factor counts towards an investor's risk profile."
        actions={
          <>
            <Button variant="outline" disabled={!dirty} onClick={() => setDraft(original)}><RotateCcw className="size-4" /> Discard</Button>
            <Button disabled={!dirty} onClick={() => setReviewing(true)}><Scale className="size-4" /> Review & save</Button>
          </>
        }
      />
      {notice && <div className="rounded-xl bg-success-subtle px-3 py-2 text-sm text-success-subtle-foreground">{notice}</div>}

      <DashboardCard title="How the two factors combine" meta={<span className="text-xs text-muted-foreground">Last changed {dateTime(data.settings.updated_at)}</span>}>
        <div className="grid gap-3 md:grid-cols-2">
          {([
            ["weaker_leads", "Weaker factor leads", "Recommended. An investor who can't afford losses, or doesn't want them, is never pushed into a riskier profile by the other factor."],
            ["weighted", "Weighted average", "Blend the two factors by the weights you set. Lets a strong factor make up for a weak one."],
          ] as [ScoringMethod, string, string][]).map(([id, title, hint]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSettings({ method: id })}
              className={cn("rounded-xl border p-4 text-left transition-colors", s.method === id ? "border-primary bg-primary/5" : "hover:bg-muted/50")}
              aria-pressed={s.method === id}
            >
              <div className="font-medium">{title}</div>
              <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-6">
          {s.method === "weaker_leads" ? (
            <NumField id="nudge" label="Stronger factor adds (% of the gap)" value={s.nudge} min={0} max={100} step={1} onChange={(v) => setSettings({ nudge: v })} />
          ) : (
            <>
              <NumField id="cw" label="Financial capacity (%)" value={s.capacity_weight} min={0} max={100} step={1} onChange={(v) => setSettings({ capacity_weight: v })} />
              <div className="space-y-1.5">
                <Label>Attitude to risk (%)</Label>
                <div className="tnum flex h-(--input-height) items-center text-sm">{100 - s.capacity_weight}</div>
              </div>
            </>
          )}
          <p className="pb-2 text-xs text-muted-foreground">{combineRule(s)}</p>
        </div>
      </DashboardCard>

      <div className="grid gap-6 lg:grid-cols-2">
        {DIMENSIONS.map((d) => {
          const list = draft.questions.filter((qn) => qn.dimension === d.id);
          return (
            <DashboardCard
              key={d.id}
              title={d.title}
              meta={<span className="text-xs text-muted-foreground">{d.hint}</span>}
              action={<Button size="sm" variant="outline" onClick={() => addQuestion(d.id)}><Plus className="size-4" /> Add question</Button>}
              padded={false}
            >
              {totals[d.id] === 0 && (
                <div className="m-4"><ErrorNote>This factor needs at least one active question with weight above 0.</ErrorNote></div>
              )}
              <div className="divide-y">
                {list.map((qn, idx) => (
                  <QuestionRow
                    key={qn.id}
                    qn={qn}
                    share={qn.active && totals[d.id] ? (qn.weight * topPoints(qn)) / totals[d.id] : 0}
                    expanded={open === qn.id}
                    answered={data.answered.has(qn.id)}
                    lockedOptions={savedOptionCount(qn.id)}
                    first={idx === 0}
                    last={idx === list.length - 1}
                    onToggle={() => setOpen(open === qn.id ? null : qn.id)}
                    onChange={(patch) => setQuestion(qn.id, patch)}
                    onMove={(dir) => move(qn.id, dir)}
                    onDelete={() => removeQuestion(qn.id)}
                  />
                ))}
                {!list.length && <p className="p-4 text-sm text-muted-foreground">No questions count towards this factor yet.</p>}
              </div>
            </DashboardCard>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        The bar shows each question's share of its factor: its weight times its highest answer's points, out of the factor's total. Every assessment
        keeps the weights it was scored with, so past ratings stay explainable.
      </p>

      {reviewing && (
        <ReviewDialog
          draft={draft}
          onClose={() => setReviewing(false)}
          onSaved={(r) => {
            setReviewing(false);
            setNotice(
              r.applied
                ? `Scoring saved. ${r.score_changed} investor${r.score_changed === 1 ? "" : "s"} re-scored, ${r.profile_changed} with a new profile.`
                : "Scoring saved. New assessments use it from now on; existing profiles are unchanged.",
            );
            reload();
          }}
        />
      )}
    </Page>
  );
}

const PROFILE_NAMES: ProfileName[] = ["Conservative", "Moderately Conservative", "Moderate", "Moderately Aggressive", "Aggressive"];

function QuestionRow({ qn, share, expanded, answered, lockedOptions, first, last, onToggle, onChange, onMove, onDelete }: {
  qn: RiskQuestion;
  share: number;
  expanded: boolean;
  answered: boolean;
  /** Answers investors may have picked: these can be edited but not removed. */
  lockedOptions: number;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<RiskQuestion>) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const setOption = (i: number, patch: Partial<RiskQuestion["options"][number]>) =>
    onChange({ options: qn.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  return (
    <div className={cn("px-4 py-3", !qn.active && "opacity-60")}>
      <div className="flex items-center gap-3">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={onToggle} aria-expanded={expanded}>
          <div className="flex items-start gap-1.5 text-sm font-medium">
            <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
            {qn.prompt || <span className="text-muted-foreground italic">New question</span>}
          </div>
          <div className="mt-2 ml-5.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${share * 100}%` }} />
            </div>
            <span className="tnum w-10 text-right text-xs text-muted-foreground">{qn.active ? `${Math.round(share * 100)}%` : "off"}</span>
          </div>
        </button>
        <NumField id={`w-${qn.id}`} label="Weight" value={qn.weight} min={0} max={10} step={0.5} compact onChange={(v) => onChange({ weight: v })} />
        <Switch checked={qn.active} onCheckedChange={(v) => onChange({ active: v })} aria-label={`Ask: ${qn.prompt || "new question"}`} />
      </div>
      {expanded && (
        <div className="mt-4 ml-5.5 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`prompt-${qn.id}`}>Question</Label>
            <Input id={`prompt-${qn.id}`} value={qn.prompt} maxLength={200} autoFocus={!qn.prompt} placeholder="e.g. How would you describe your knowledge of investing?" onChange={(e) => onChange({ prompt: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`help-${qn.id}`}>Help text <span className="font-normal text-muted-foreground">(optional, shown under the question)</span></Label>
            <Input id={`help-${qn.id}`} value={qn.help} maxLength={300} onChange={(e) => onChange({ help: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Label htmlFor={`dim-${qn.id}`} className="text-xs">Counts towards</Label>
            <select id={`dim-${qn.id}`} className={selectCls} value={qn.dimension} onChange={(e) => onChange({ dimension: e.target.value as Dimension })}>
              {DIMENSIONS.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_4rem_2rem] items-center gap-2 text-xs text-muted-foreground">
              <span>Answers</span>
              <span className="text-right">Points</span>
              <span />
            </div>
            {qn.options.map((o, i) => (
              <div key={i} className="space-y-1.5 rounded-lg bg-muted/40 p-2">
                <div className="grid grid-cols-[minmax(0,1fr)_4rem_2rem] items-center gap-2">
                  <Input aria-label={`Answer ${i + 1}`} className="h-8" value={o.label} maxLength={120} placeholder={`Answer ${i + 1}`} onChange={(e) => setOption(i, { label: e.target.value })} />
                  <NumField id={`p-${qn.id}-${i}`} label="Points" value={o.points} min={0} max={10} step={1} compact onChange={(v) => setOption(i, { points: v })} />
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Remove answer"
                    title={i < lockedOptions ? "Investors may have picked this answer, so it can't be removed" : "Remove answer"}
                    disabled={i < lockedOptions || qn.options.length <= 2}
                    onClick={() => onChange({ options: qn.options.filter((_, j) => j !== i) })}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    aria-label="Profile cap"
                    className={cn(selectCls, "h-7 text-xs")}
                    value={o.max_profile ?? ""}
                    onChange={(e) => setOption(i, { max_profile: e.target.value || undefined })}
                  >
                    <option value="">No profile cap</option>
                    {PROFILE_NAMES.slice(0, -1).map((p) => <option key={p} value={p}>Cap at {p}</option>)}
                  </select>
                  <Input
                    aria-label="Warning shown to investor"
                    className="h-7 min-w-48 flex-1 text-xs"
                    maxLength={300}
                    placeholder="Warning shown to investor (optional)"
                    value={o.flag?.message ?? ""}
                    onChange={(e) => setOption(i, { flag: e.target.value ? { code: o.flag?.code ?? "", message: e.target.value } : undefined })}
                  />
                </div>
              </div>
            ))}
            <Button size="sm" variant="ghost" disabled={qn.options.length >= 8} onClick={() => onChange({ options: [...qn.options, { label: "", points: 0 }] })}>
              <Plus className="size-4" /> Add answer
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Points rank the answers (0 = least room for risk). The weight scales the whole question. A profile cap limits the result whatever the other
            answers are; caps and warnings apply even at weight 0.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div className="flex gap-1">
              <Button size="sm" variant="outline" disabled={first} onClick={() => onMove(-1)}><ArrowUp className="size-4" /> Up</Button>
              <Button size="sm" variant="outline" disabled={last} onClick={() => onMove(1)}><ArrowDown className="size-4" /> Down</Button>
            </div>
            {answered ? (
              <span className="text-xs text-muted-foreground">Investors have answered this, so switch it off instead of deleting.</span>
            ) : (
              <Button size="sm" variant="ghost" className="text-destructive" onClick={onDelete}><Trash2 className="size-4" /> Delete question</Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewDialog({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: (r: Impact) => void }) {
  const [impact, setImpact] = useState<Impact | null>(null);
  const [error, setError] = useState("");
  const [rescore, setRescore] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    q<Impact>(supabase.rpc("admin_preview_risk_scoring", payload(draft))).then(setImpact, (e: Error) => setError(e.message));
  }, [draft]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      onSaved(await q<Impact>(supabase.rpc("admin_save_risk_scoring", { ...payload(draft), p_rescore: rescore })));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Review scoring change</DialogTitle>
          <DialogDescription>Every investor's last answers, scored again with the new weights.</DialogDescription>
        </DialogHeader>
        {!impact && !error && <div className="py-8 text-center text-sm text-muted-foreground">Working out the impact…</div>}
        {impact && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              {([
                ["Assessed investors", impact.assessed],
                ["New profile", impact.profile_changed],
                ["New score", impact.score_changed],
              ] as const).map(([label, n]) => (
                <div key={label} className="rounded-xl bg-muted/50 p-3">
                  <div className="tnum font-heading text-xl">{n}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
            {impact.skipped > 0 && (
              <p className="text-xs text-muted-foreground">
                {impact.skipped} investor{impact.skipped === 1 ? " hasn't" : "s haven't"} answered a question that is now active, so their profile
                can't be re-scored. They keep their current profile until they retake the assessment.
              </p>
            )}
            {impact.investors.length > 0 && (
              <div className="max-h-64 divide-y overflow-y-auto rounded-xl border">
                {impact.investors.map((r) => (
                  <div key={r.user_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.name || r.email}</div>
                      <div className="tnum text-xs text-muted-foreground">score {r.old_score} → {r.new_score}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <span className={cn("rounded-full px-2 py-0.5 font-medium", PROFILE_TONE[r.old_profile])}>{r.old_profile}</span>
                      {r.new_profile !== r.old_profile && (
                        <>→<span className={cn("rounded-full px-2 py-0.5 font-medium", PROFILE_TONE[r.new_profile])}>{r.new_profile}</span></>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {impact.score_changed > 0 ? (
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox checked={rescore} onCheckedChange={(v) => setRescore(v === true)} className="mt-0.5" />
                <span>
                  Re-score these {impact.score_changed} investor{impact.score_changed === 1 ? "" : "s"} now
                  <span className="block text-xs text-muted-foreground">
                    Adds a new assessment from their last answers. Their suitability checks and recommendations follow it. Leave unticked to apply the
                    new weights only to assessments taken from now on.
                  </span>
                </span>
              </label>
            ) : (
              <p className="text-sm text-muted-foreground">No existing investor's score changes. New assessments will use these weights.</p>
            )}
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!impact || busy}>{busy ? "Saving…" : rescore ? "Save and re-score" : "Save scoring"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Number input that lets the field be cleared while typing and only reports valid values. */
function NumField({ id, label, value, min, max, step, compact, onChange }: {
  id: string; label: string; value: number; min: number; max: number; step: number; compact?: boolean; onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (Number(t) === value && t !== "" ? t : String(value))), [value]);
  const n = Number(text);
  const invalid = text === "" || !Number.isFinite(n) || n < min || n > max;
  const input = (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={text}
      aria-label={compact ? label : undefined}
      aria-invalid={invalid}
      className={cn("tnum", compact ? "h-8 w-16 px-2 text-right" : "w-28", invalid && "border-destructive")}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v);
      }}
      onBlur={() => invalid && setText(String(value))}
    />
  );
  if (compact) return input;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {input}
    </div>
  );
}
