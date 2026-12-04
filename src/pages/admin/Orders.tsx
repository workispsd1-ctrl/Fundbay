import { useState } from "react";
import { AnimatedToggleGroup, Button, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@wealthfolio/ui";
import { Check, X } from "lucide-react";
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
      <PageHeader title="Order approvals" description="Verify payments and allot units, or approve redemptions. Orders are processed at the NAV captured when placed." />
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
