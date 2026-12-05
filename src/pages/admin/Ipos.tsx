import { Fragment, useState, type FormEvent } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@wealthfolio/ui";
import { ChevronRight, Plus } from "lucide-react";
import { dateTime, money, q, supabase, useQuery, type Ipo, type IpoApplication } from "../../lib/api";
import { AppStatusBadge, IpoLogo, PhaseBadge } from "../../components/ipo";
import { ErrorNote, FullSpinner, Page, PageHeader } from "../../components/layout";

type Action = { kind: "edit"; ipo: Partial<Ipo> } | { kind: "allot"; ipo: Ipo } | { kind: "list"; ipo: Ipo } | null;

export default function AdminIpos() {
  const { data, error, reload } = useQuery("admin-ipos", () => q<Ipo[]>(supabase.rpc("ipo_list")));
  const [open, setOpen] = useState<number | null>(null);
  const [action, setAction] = useState<Action>(null);
  const [rowErr, setRowErr] = useState("");

  async function closeNow(ipo: Ipo) {
    setRowErr("");
    try {
      await q(supabase.rpc("close_ipo_now", { p_ipo: ipo.id }));
      reload();
    } catch (e) {
      setRowErr((e as Error).message);
    }
  }
  const done = () => {
    setAction(null);
    reload();
  };

  return (
    <Page>
      <PageHeader
        title="IPOs"
        description="List new issues, close bidding, run retail allotment and record the listing price."
        actions={<Button onClick={() => setAction({ kind: "edit", ipo: {} })}><Plus className="size-4" /> New IPO</Button>}
      />
      <ErrorNote>{error || rowErr}</ErrorNote>
      {!data ? (
        <FullSpinner />
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Company</TableHead>
                <TableHead className="hidden md:table-cell">Window</TableHead>
                <TableHead className="text-right">Band / price</TableHead>
                <TableHead className="text-right">Subscribed</TableHead>
                <TableHead className="pr-5 text-right">Next step</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((ipo) => (
                <Fragment key={ipo.id}>
                  <TableRow className="cursor-pointer" onClick={() => setOpen(open === ipo.id ? null : ipo.id)}>
                    <TableCell className="py-3 pl-5">
                      <div className="flex items-center gap-3">
                        <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${open === ipo.id ? "rotate-90" : ""}`} />
                        <IpoLogo symbol={ipo.symbol} size="size-9" />
                        <div className="min-w-0">
                          <div className="font-medium">{ipo.company}</div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">{ipo.symbol} <PhaseBadge phase={ipo.phase} /></div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{dateTime(ipo.open_date)} → {dateTime(ipo.close_date)}</TableCell>
                    <TableCell className="tnum text-right whitespace-nowrap">
                      {ipo.issue_price ? money(ipo.issue_price) : `${money(ipo.price_low, 0)}–${ipo.price_high}`}
                      {ipo.listing_price && <div className="text-xs text-muted-foreground">Listed {money(ipo.listing_price)}</div>}
                    </TableCell>
                    <TableCell className="tnum text-right">
                      {ipo.subscription.toFixed(2)}×<div className="text-xs text-muted-foreground">{ipo.applications} apps</div>
                    </TableCell>
                    <TableCell className="pr-5 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-2">
                        {(ipo.phase === "upcoming" || ipo.phase === "open") && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setAction({ kind: "edit", ipo })}>Edit</Button>
                            <Button size="sm" variant="outline" onClick={() => closeNow(ipo)}>Close bidding</Button>
                          </>
                        )}
                        {ipo.phase === "closed" && <Button size="sm" onClick={() => setAction({ kind: "allot", ipo })}>Run allotment</Button>}
                        {ipo.phase === "allotted" && <Button size="sm" onClick={() => setAction({ kind: "list", ipo })}>Record listing</Button>}
                        {ipo.phase === "listed" && <span className="text-xs text-muted-foreground">Complete</span>}
                      </div>
                    </TableCell>
                  </TableRow>
                  {open === ipo.id && (
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell colSpan={5} className="px-5 py-3"><Applications ipo={ipo} /></TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {action?.kind === "edit" && <IpoForm initial={action.ipo} onClose={() => setAction(null)} onSaved={done} />}
      {action?.kind === "allot" && <AllotDialog ipo={action.ipo} onClose={() => setAction(null)} onDone={done} />}
      {action?.kind === "list" && <ListingDialog ipo={action.ipo} onClose={() => setAction(null)} onDone={done} />}
    </Page>
  );
}

function Applications({ ipo }: { ipo: Ipo }) {
  const { data, error } = useQuery(`ipo-apps:${ipo.id}:${ipo.phase}`, () =>
    q<IpoApplication[]>(supabase.from("ipo_applications").select("*, profiles(name, email)").eq("ipo_id", ipo.id).order("id")),
  );
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <div className="text-sm text-muted-foreground">Loading…</div>;
  if (!data.length) return <div className="text-sm text-muted-foreground">No applications yet.</div>;
  return (
    <div className="space-y-2">
      {data.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{a.profiles?.name} <span className="text-xs text-muted-foreground">{a.profiles?.email}</span></span>
          <span className="tnum flex items-center gap-3 text-muted-foreground">
            {a.lots} lots @ {a.cutoff ? "cut-off" : money(a.bid_price)} · paid {money(a.amount_blocked)}
            {a.status === "allotted" && ` · ${a.allotted_shares} sh`}
            <AppStatusBadge status={a.status} />
          </span>
        </div>
      ))}
    </div>
  );
}

const FIELDS = ["company", "symbol", "sector", "description", "price_low", "price_high", "lot_size", "max_lots", "retail_shares", "issue_size_cr", "open_date", "close_date", "allotment_date", "listing_date"] as const;
const today = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

function IpoForm({ initial, onClose, onSaved }: { initial: Partial<Ipo>; onClose: () => void; onSaved: () => void }) {
  const isNew = !initial.id;
  const [d, setD] = useState<Record<string, string | number>>({
    max_lots: 13, open_date: today(1), close_date: today(3), allotment_date: today(4), listing_date: today(7), ...(initial as Record<string, string | number>),
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: k === "symbol" ? e.target.value.toUpperCase() : e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const row = Object.fromEntries(FIELDS.map((k) => [k, d[k] ?? ""])) as Partial<Ipo>;
    try {
      await q(isNew ? supabase.from("ipos").insert(row).select().single() : supabase.from("ipos").update(row).eq("id", initial.id!).select().single());
      onSaved();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg.includes("check constraint") ? "Check the price band and that dates run open → close → allotment → listing." : msg);
    } finally {
      setBusy(false);
    }
  }
  const field = (k: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} value={d[k] ?? ""} onChange={set(k)} {...props} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? "New IPO" : `Edit ${initial.company}`}</DialogTitle>
          <DialogDescription>Phase follows the dates: bidding is open from the open date through the close date.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">{field("company", "Company name", { required: true })}</div>
            {field("symbol", "Symbol", { required: true, pattern: "[A-Z0-9]{2,12}", title: "2–12 capital letters or digits" })}
            {field("sector", "Sector")}
            {field("price_low", "Band low (₹)", { type: "number", step: "0.01", min: "0.01", required: true })}
            {field("price_high", "Band high (₹)", { type: "number", step: "0.01", min: "0.01", required: true })}
            {field("lot_size", "Lot size (shares)", { type: "number", min: "1", required: true })}
            {field("max_lots", "Max lots (retail)", { type: "number", min: "1", required: true })}
            {field("retail_shares", "Retail quota (shares)", { type: "number", min: "1", required: true })}
            {field("issue_size_cr", "Issue size (₹ Cr)", { type: "number", step: "0.01", min: "0" })}
            {field("open_date", "Opens", { type: "date", required: true })}
            {field("close_date", "Closes", { type: "date", required: true })}
            {field("allotment_date", "Allotment", { type: "date", required: true })}
            {field("listing_date", "Listing", { type: "date", required: true })}
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="description">About the company</Label>
              <Textarea id="description" rows={3} value={String(d.description ?? "")} onChange={set("description")} />
            </div>
          </div>
          <ErrorNote>{error}</ErrorNote>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : isNew ? "Create IPO" : "Save changes"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AllotDialog({ ipo, onClose, onDone }: { ipo: Ipo; onClose: () => void; onDone: () => void }) {
  const [price, setPrice] = useState(String(ipo.price_high));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ applicants: number; lots_available: number; lots_applied: number; allotted: number } | null>(null);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(await q(supabase.rpc("allot_ipo", { p_ipo: ipo.id, p_price: Number(price) })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && (result ? onDone() : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Run allotment · {ipo.symbol}</DialogTitle>
          <DialogDescription>
            {ipo.subscription > 1
              ? `Retail is ${ipo.subscription.toFixed(2)}× subscribed. Each eligible applicant gets one lot by lottery while lots last; any lots left are shared in proportion to bids.`
              : "Retail is not oversubscribed, so every eligible bid is allotted in full."}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <dl className="space-y-2 rounded-xl bg-muted/60 p-4 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Eligible applicants</dt><dd className="tnum font-medium">{result.applicants}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Lots bid / available</dt><dd className="tnum font-medium">{result.lots_applied} / {result.lots_available}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Applicants allotted</dt><dd className="tnum font-medium">{result.allotted}</dd></div>
          </dl>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="price">Final issue price (₹)</Label>
            <Input id="price" type="number" min={ipo.price_low} max={ipo.price_high} step="0.01" className="tnum" value={price} onChange={(e) => setPrice(e.target.value)} />
            <p className="text-xs text-muted-foreground">Within {money(ipo.price_low)}–{money(ipo.price_high)}. Bids below this price (not at cut-off) are rejected and refunded.</p>
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter>
          {result ? (
            <Button onClick={onDone}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              <Button onClick={run} disabled={busy}>{busy ? "Allotting…" : "Run allotment"}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ListingDialog({ ipo, onClose, onDone }: { ipo: Ipo; onClose: () => void; onDone: () => void }) {
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const gain = ipo.issue_price && Number(price) > 0 ? Number(price) / ipo.issue_price - 1 : null;
  async function save() {
    setError("");
    try {
      await q(supabase.rpc("list_ipo", { p_ipo: ipo.id, p_price: Number(price) }));
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Record listing · {ipo.symbol}</DialogTitle>
          <DialogDescription>Issue price {money(ipo.issue_price ?? 0)}. Enter the opening price on listing day.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="lp">Listing price (₹)</Label>
          <Input id="lp" type="number" min="0.01" step="0.01" autoFocus className="tnum" value={price} onChange={(e) => setPrice(e.target.value)} />
          {gain != null && <p className={`text-xs ${gain >= 0 ? "text-gain" : "text-loss"}`}>Listing {gain >= 0 ? "gain" : "loss"} {(gain * 100).toFixed(2)}%</p>}
        </div>
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!(Number(price) > 0)}>Record listing</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
