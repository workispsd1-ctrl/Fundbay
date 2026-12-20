import { useEffect, useRef, useState } from "react";
import { AnimatedToggleGroup, Button, cn, Dialog, Input, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@wealthfolio/ui";
import { Check, CheckCheck, Download, X } from "lucide-react";
import { dateTime, money, q, supabase, units, useQuery, type Order } from "../../lib/api";
import { Empty, ErrorNote, FullSpinner, PageHeader, StatusBadge, Page } from "../../components/layout";

const TABS = ["pending", "approved", "rejected", "all"] as const;

export default function AdminOrders() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("pending");
  const { data, error, reload } = useQuery(`orders:${tab}`, () => {
    let query = supabase.from("orders").select("*, funds(name), profiles!orders_user_id_fkey(name, email)").order("id", { ascending: tab !== "pending" ? false : true }).limit(500);
    if (tab !== "all") query = query.eq("status", tab);
    return q<Order[]>(query);
  });
  const [rejecting, setRejecting] = useState<Order | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [bulk, setBulk] = useState(false);
  const autoShown = useRef(false);
  const pending = tab === "pending" ? data ?? [] : [];

  useEffect(() => {
    if (tab === "pending" && data?.length && !autoShown.current) {
      autoShown.current = true;
      setBulk(true);
    }
  }, [tab, data]);

  async function decide(o: Order, decision: "approved" | "rejected", note?: string) {
    setBusyId(o.id);
    setActionError("");
    try {
      await q(supabase.rpc("decide_order", { p_order: o.id, p_decision: decision, p_note: note ?? null }));
      setRejecting(null);
      reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Page className="space-y-6">
      <PageHeader
        title="Order approvals"
        description="Verify payments and allot units, or approve redemptions. Orders are processed at the NAV captured when placed."
        actions={
          <>
            <Button variant="outline" disabled={!data?.length} onClick={() => downloadCsv(data ?? [], `orders-${tab}`)}>
              <Download className="size-4" /> Download
            </Button>
            {pending.length > 0 && (
              <Button onClick={() => setBulk(true)}>
                <CheckCheck className="size-4" /> Approve all ({pending.length})
              </Button>
            )}
          </>
        }
      />
      <AnimatedToggleGroup size="sm" items={TABS.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))} value={tab} onValueChange={setTab} aria-label="Status" />
      <ErrorNote>{error || (!rejecting && actionError)}</ErrorNote>
      {!data ? (
        <FullSpinner />
      ) : !data.length ? (
        <Empty title={tab === "pending" ? "You're all caught up" : "No orders"}>{tab === "pending" && "New purchase and redemption requests will appear here."}</Empty>
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Order</TableHead>
                <TableHead>Investor</TableHead>
                <TableHead>Fund</TableHead>
                <TableHead className="text-right">Units × NAV</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="pr-5 text-right">{tab === "pending" ? "Action" : "Status"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="pl-5">
                    <div className="flex items-center gap-2 font-medium">
                      #{o.id}
                      <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase", o.type === "buy" ? "bg-info-subtle text-info-subtle-foreground" : "bg-warning-subtle text-warning-subtle-foreground")}>
                        {o.type === "buy" ? "Buy" : "Redeem"}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">{dateTime(o.created_at)}</div>
                  </TableCell>
                  <TableCell>
                    <div>{o.profiles?.name}</div>
                    <div className="text-xs text-muted-foreground">{o.profiles?.email}</div>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-56 truncate">{o.funds?.name}</div>
                    {o.payment_ref && <div className="text-xs text-muted-foreground">Paid · {o.payment_ref}</div>}
                    {o.suitability === "above" && <span className="mt-1 inline-block rounded-full bg-warning-subtle px-2 py-0.5 text-2xs font-semibold text-warning-subtle-foreground">Above risk profile</span>}
                    {o.suitability === "unassessed" && <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">No risk profile</span>}
                  </TableCell>
                  <TableCell className="tnum text-right">
                    {units(o.units)} <span className="text-muted-foreground">× {money(o.nav, 4)}</span>
                  </TableCell>
                  <TableCell className="tnum text-right font-medium">{money(o.amount)}</TableCell>
                  <TableCell className="pr-5 text-right">
                    {o.status === "pending" ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" disabled={busyId === o.id} onClick={() => setRejecting(o)}>
                          <X className="size-4" /> Reject
                        </Button>
                        <Button size="sm" disabled={busyId === o.id} onClick={() => decide(o, "approved")}>
                          <Check className="size-4" /> Approve
                        </Button>
                      </div>
                    ) : (
                      <div>
                        <StatusBadge status={o.status} />
                        {o.admin_note && <div className="mt-1 max-w-48 truncate text-xs text-muted-foreground" title={o.admin_note}>{o.admin_note}</div>}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {bulk && pending.length > 0 && (
        <ApproveAllDialog
          orders={pending}
          onClose={() => setBulk(false)}
          onDone={() => {
            setBulk(false);
            reload();
          }}
        />
      )}
      {rejecting && <RejectDialog order={rejecting} busy={busyId === rejecting.id} error={actionError} onClose={() => { setRejecting(null); setActionError(""); }} onConfirm={(note) => decide(rejecting, "rejected", note)} />}
    </Page>
  );
}

function RejectDialog({ order, busy, error, onClose, onConfirm }: { order: Order; busy: boolean; error: string; onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reject order #{order.id}</DialogTitle>
          <DialogDescription>
            {order.type === "buy" ? `The investor's payment of ${money(order.amount)} will be marked for refund.` : "The units will be released back to the investor."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="note">Reason (shown to investor)</Label>
          <Textarea id="note" autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Payment could not be verified" />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy || !note.trim()} onClick={() => onConfirm(note)}>Reject order</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function downloadCsv(orders: Order[], name: string) {
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Order", "Date", "Investor", "Email", "Fund", "Type", "Units", "NAV", "Amount", "Payment ref", "Status", "Note"];
  const rows = orders.map((o) => [o.id, o.created_at, o.profiles?.name, o.profiles?.email, o.funds?.name, o.type === "buy" ? "Buy" : "Redeem", o.units, o.nav, o.amount, o.payment_ref, o.status, o.admin_note]);
  const blob = new Blob([[head, ...rows].map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

type DateRange = "all" | "today" | "yesterday" | "custom";
const RANGE_LABEL: Record<DateRange, string> = { all: "All", today: "Today", yesterday: "Yesterday", custom: "Custom date" };
const pad = (n: number) => String(n).padStart(2, "0");
/** Calendar day in the admin's local time, as yyyy-mm-dd (same format as <input type="date">). */
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDay = (k: string) => new Date(`${k}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
function rangeLabel(r: DateRange, from: string, to: string) {
  if (r === "today") return "today";
  if (r === "yesterday") return "yesterday";
  if (from && to) return from === to ? fmtDay(from) : `${fmtDay(from)} to ${fmtDay(to)}`;
  if (from) return `${fmtDay(from)} onwards`;
  if (to) return `up to ${fmtDay(to)}`;
  return "any date";
}

function ApproveAllDialog({ orders, onClose, onDone }: { orders: Order[]; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<number | null>(null);
  const [sort, setSort] = useState<"oldest" | "newest">("oldest");
  const [range, setRange] = useState<DateRange>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [approved, setApproved] = useState<Order[] | null>(null);
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000));
  const inRange = (o: Order) => {
    const day = dayKey(new Date(o.created_at));
    if (range === "today") return day === today;
    if (range === "yesterday") return day === yesterday;
    if (range === "custom") return (!from || day >= from) && (!to || day <= to);
    return true;
  };
  const sorted = [...(approved ?? orders.filter(inRange))].sort((a, b) => {
    const d = new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id - b.id;
    return sort === "oldest" ? d : -d;
  });
  const countFor = (r: DateRange) => (r === "today" ? orders.filter((o) => dayKey(new Date(o.created_at)) === today).length : r === "yesterday" ? orders.filter((o) => dayKey(new Date(o.created_at)) === yesterday).length : null);
  const buys = sorted.filter((o) => o.type === "buy");
  const sells = sorted.filter((o) => o.type === "sell");
  const sum = (l: Order[]) => l.reduce((t, o) => t + o.amount, 0);

  async function approveAll() {
    setBusy(true);
    setError("");
    try {
      const list = sorted;
      setDone(await q<number>(supabase.rpc("approve_orders", { p_ids: list.map((o) => o.id) })));
      setApproved(list);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && (done != null ? onDone() : onClose())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{done != null ? `${done} ${done === 1 ? "order" : "orders"} approved` : range === "all" ? `Approve all ${sorted.length} pending ${sorted.length === 1 ? "order" : "orders"}?` : `Approve ${sorted.length} pending ${sorted.length === 1 ? "order" : "orders"} from ${rangeLabel(range, from, to)}?`}</DialogTitle>
          <DialogDescription>
            {done != null
              ? "Units are allotted and investors' portfolios are updated."
              : !sorted.length
                ? `No pending orders from ${rangeLabel(range, from, to)}. ${orders.length} pending in total.`
                : `${buys.length} ${buys.length === 1 ? "purchase" : "purchases"} (${money(sum(buys))}) and ${sells.length} ${sells.length === 1 ? "redemption" : "redemptions"} (${money(sum(sells))}).`}
          </DialogDescription>
        </DialogHeader>
        {done == null && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date placed">
                {(["all", "today", "yesterday", "custom"] as const).map((r) => {
                  const n = r === "all" ? orders.length : countFor(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={range === r}
                      onClick={() => setRange(r)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        range === r ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {RANGE_LABEL[r]}
                      {n != null && <span className="tnum ml-1 opacity-70">{n}</span>}
                    </button>
                  );
                })}
              </div>
              <AnimatedToggleGroup
                size="sm"
                items={[
                  { value: "oldest", label: "Oldest first" },
                  { value: "newest", label: "Newest first" },
                ]}
                value={sort}
                onValueChange={setSort}
                aria-label="Sort by date"
              />
            </div>
            {range === "custom" && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="from" className="text-xs">From</Label>
                  <Input id="from" type="date" className="h-8 w-40" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="to" className="text-xs">To</Label>
                  <Input id="to" type="date" className="h-8 w-40" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
                </div>
                {(from || to) && <Button size="sm" variant="ghost" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</Button>}
              </div>
            )}
          </div>
        )}
        <div className="max-h-[50vh] overflow-y-auto rounded-xl bg-muted/50">
          {!sorted.length && <div className="px-4 py-8 text-center text-sm text-muted-foreground">No pending orders for {rangeLabel(range, from, to)}.</div>}
          {sorted.map((o, i) => (
            <div key={o.id} className={cn("flex items-center gap-3 px-4 py-2.5 text-sm", i > 0 && "border-t border-border/70")}>
              <span className={cn("rounded px-1.5 py-0.5 text-2xs font-semibold uppercase", o.type === "buy" ? "bg-info-subtle text-info-subtle-foreground" : "bg-warning-subtle text-warning-subtle-foreground")}>
                {o.type === "buy" ? "Buy" : "Redeem"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate">{o.profiles?.name} · {o.funds?.name}</div>
                <div className="text-xs text-muted-foreground">#{o.id} · {units(o.units)} units × {money(o.nav, 4)} · {dateTime(o.created_at)}</div>
              </div>
              <div className="tnum font-medium">{money(o.amount)}</div>
              {done != null && <Check className="size-4 text-success" />}
            </div>
          ))}
        </div>
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" disabled={!sorted.length} onClick={() => downloadCsv(sorted, "pending-orders")}>
            <Download className="size-4" /> Download list
          </Button>
          {done != null ? (
            <Button onClick={onDone}>Done</Button>
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose} disabled={busy}>Not now</Button>
              <Button onClick={approveAll} disabled={busy || !sorted.length}>
                <CheckCheck className="size-4" /> {busy ? "Approving…" : range === "all" ? `Approve all (${sorted.length})` : `Approve ${sorted.length}`}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
