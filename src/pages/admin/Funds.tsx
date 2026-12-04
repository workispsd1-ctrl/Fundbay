import { useState, type FormEvent } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@wealthfolio/ui";
import { Pencil, Plus, TrendingUp } from "lucide-react";
import { CATEGORIES, crore, dateTime, money, q, RISKS, supabase, useQuery, type Fund } from "../../lib/api";
import { FundAvatar } from "../../components/charts";
import { ErrorNote, FullSpinner, PageHeader, ReturnText, RiskBadge, Page } from "../../components/layout";

type Draft = Partial<Record<keyof Fund, string | number>>;
const EMPTY: Draft = { category: "Equity", risk: "Moderately High", min_investment: 500, expense_ratio: 1, exit_load: "Nil", aum: 0 };
const selectCls = "h-(--input-height) w-full rounded-(--control-radius) border border-(--field-border) bg-input-bg px-3 text-sm";

export default function AdminFunds() {
  const { data, error, reload } = useQuery("admin-funds", () => q<Fund[]>(supabase.from("fund_list").select("*").order("created_at", { ascending: false }).order("id", { ascending: false })));
  const [editing, setEditing] = useState<Draft | null>(null);
  const [navFund, setNavFund] = useState<Fund | null>(null);
  const [toggleError, setToggleError] = useState("");

  async function toggle(f: Fund) {
    setToggleError("");
    try {
      await q(supabase.from("funds").update({ status: f.status === "active" ? "suspended" : "active" }).eq("id", f.id).select().single());
      reload();
    } catch (e) {
      setToggleError((e as Error).message);
    }
  }

  return (
    <Page className="space-y-6">
      <PageHeader
        title="Funds"
        description="List new schemes, publish daily NAVs and pause schemes from accepting orders."
        actions={<Button onClick={() => setEditing(EMPTY)}><Plus className="size-4" /> Add fund</Button>}
      />
      <ErrorNote>{error || toggleError}</ErrorNote>
      {!data ? (
        <FullSpinner />
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Fund</TableHead>
                <TableHead className="hidden lg:table-cell">Risk</TableHead>
                <TableHead className="text-right">NAV</TableHead>
                <TableHead className="hidden text-right md:table-cell">1Y</TableHead>
                <TableHead className="hidden text-right lg:table-cell">AUM</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Investors</TableHead>
                <TableHead className="text-center">Live</TableHead>
                <TableHead className="pr-5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="py-3 pl-5">
                    <div className="flex items-center gap-3">
                      <FundAvatar name={f.name} category={f.category} />
                      <div className="min-w-0">
                        <div className="font-medium">{f.name}</div>
                        <div className="text-xs text-muted-foreground">{f.amc}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell"><RiskBadge risk={f.risk} /></TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="tnum">{money(f.nav, 4)}</div>
                    <div className="text-xs text-muted-foreground">{dateTime(f.nav_date)}</div>
                  </TableCell>
                  <TableCell className="hidden text-right md:table-cell"><ReturnText value={f.return_1y} /></TableCell>
                  <TableCell className="tnum hidden text-right whitespace-nowrap text-muted-foreground lg:table-cell">{crore(f.aum)}</TableCell>
                  <TableCell className="tnum hidden text-right lg:table-cell">{f.investors}</TableCell>
                  <TableCell className="text-center">
                    <Switch checked={f.status === "active"} onCheckedChange={() => toggle(f)} aria-label="Accepting orders" />
                  </TableCell>
                  <TableCell className="pr-5">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setNavFund(f)}><TrendingUp className="size-4" /> NAV</Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => setEditing(f as unknown as Draft)} aria-label="Edit fund"><Pencil className="size-4" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && <FundForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {navFund && <NavForm fund={navFund} onClose={() => setNavFund(null)} onSaved={() => { setNavFund(null); reload(); }} />}
    </Page>
  );
}

const FIELDS = ["name", "amc", "category", "risk", "nav", "min_investment", "expense_ratio", "exit_load", "aum", "fund_manager", "benchmark", "description"] as const;

function FundForm({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: () => void }) {
  const isNew = !initial.id;
  const [d, setD] = useState<Draft>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Fund) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const row = Object.fromEntries(FIELDS.filter((k) => !(k === "nav" && !isNew)).map((k) => [k, d[k] ?? ""])) as Partial<Fund>;
    try {
      await q(isNew ? supabase.from("funds").insert(row).select().single() : supabase.from("funds").update(row).eq("id", initial.id!).select().single());
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof Fund, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} value={d[k] ?? ""} onChange={set(k)} {...props} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? "Add a fund" : "Edit fund"}</DialogTitle>
          <DialogDescription>{isNew ? "New funds are listed publicly and open for orders immediately." : "Use the NAV button in the list to publish a new NAV."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">{field("name", "Scheme name", { required: true })}</div>
            {field("amc", "Fund house (AMC)", { required: true })}
            {field("fund_manager", "Fund manager")}
            <div className="space-y-1.5">
              <Label htmlFor="category">Category</Label>
              <select id="category" className={selectCls} value={d.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="risk">Riskometer</Label>
              <select id="risk" className={selectCls} value={d.risk} onChange={set("risk")}>{RISKS.map((r) => <option key={r}>{r}</option>)}</select>
            </div>
            {isNew && field("nav", "Launch NAV (₹)", { type: "number", step: "0.0001", min: "0.0001", required: true })}
            {field("min_investment", "Minimum investment (₹)", { type: "number", step: "1", min: "0", required: true })}
            {field("expense_ratio", "Expense ratio (%)", { type: "number", step: "0.01", min: "0" })}
            {field("aum", "AUM (₹ Cr)", { type: "number", step: "0.01", min: "0" })}
            {field("exit_load", "Exit load")}
            {field("benchmark", "Benchmark")}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="description">Investment objective</Label>
              <Textarea id="description" rows={3} value={d.description ?? ""} onChange={set("description")} />
            </div>
          </div>
          <ErrorNote>{error}</ErrorNote>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : isNew ? "List fund" : "Save changes"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NavForm({ fund, onClose, onSaved }: { fund: Fund; onClose: () => void; onSaved: () => void }) {
  const [nav, setNav] = useState(String(fund.nav));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const change = Number(nav) / fund.nav - 1;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await q(supabase.from("funds").update({ nav: Number(nav) }).eq("id", fund.id).select().single());
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Publish NAV</DialogTitle>
          <DialogDescription>{fund.name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nav">Today's NAV (₹)</Label>
            <Input id="nav" type="number" step="0.0001" min="0.0001" required autoFocus className="tnum" value={nav} onChange={(e) => setNav(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Previous {money(fund.nav, 4)} · change <ReturnText value={Number.isFinite(change) ? change : null} />
            </p>
          </div>
          <p className="text-xs text-muted-foreground">New orders will be priced at this NAV, and investor portfolios revalue instantly.</p>
          <ErrorNote>{error}</ErrorNote>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>Publish NAV</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
