import { useState } from "react";
import { Link } from "react-router";
import { Button, buttonVariants, Checkbox, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label } from "@wealthfolio/ui";
import { CheckCircle2, Lock, Minus, Plus } from "lucide-react";
import { dateTime, money, q, supabase, type Ipo, type IpoApplication, type IpoPhase } from "../lib/api";
import { ErrorNote } from "./layout";
import { CardFields, cardError, DEFAULT_CARD, type CardDetails } from "./CardFields";

const PHASE: Record<IpoPhase, { label: string; cls: string }> = {
  open: { label: "Open now", cls: "bg-success-subtle text-success-subtle-foreground" },
  upcoming: { label: "Upcoming", cls: "bg-info-subtle text-info-subtle-foreground" },
  closed: { label: "Allotment pending", cls: "bg-warning-subtle text-warning-subtle-foreground" },
  allotted: { label: "Allotted · listing soon", cls: "bg-warning-subtle text-warning-subtle-foreground" },
  listed: { label: "Listed", cls: "bg-secondary text-secondary-foreground" },
};
export const PhaseBadge = ({ phase }: { phase: IpoPhase }) => (
  <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", PHASE[phase].cls)}>{PHASE[phase].label}</span>
);

const APP_STATUS: Record<IpoApplication["status"], { label: string; cls: string }> = {
  applied: { label: "Bid placed", cls: "bg-info-subtle text-info-subtle-foreground" },
  cancelled: { label: "Cancelled · refunded", cls: "bg-secondary text-muted-foreground" },
  allotted: { label: "Allotted", cls: "bg-success-subtle text-success-subtle-foreground" },
  not_allotted: { label: "Not allotted · refunded", cls: "bg-destructive-subtle text-destructive-subtle-foreground" },
};
export const AppStatusBadge = ({ status }: { status: IpoApplication["status"] }) => (
  <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", APP_STATUS[status].cls)}>{APP_STATUS[status].label}</span>
);

export const IpoLogo = ({ symbol, size = "size-10" }: { symbol: string; size?: string }) => (
  <span className={cn("grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-[#5856d6] text-xs font-bold text-white", size)}>{symbol.slice(0, 2)}</span>
);

export function Timeline({ ipo }: { ipo: Ipo }) {
  const steps = [
    { label: "Bidding opens", date: ipo.open_date, done: ipo.phase !== "upcoming" },
    { label: "Bidding closes", date: ipo.close_date, done: ["closed", "allotted", "listed"].includes(ipo.phase) },
    { label: "Allotment", date: ipo.allotment_date, done: ["allotted", "listed"].includes(ipo.phase) },
    { label: "Listing", date: ipo.listing_date, done: ipo.phase === "listed" },
  ];
  return (
    <ol className="grid grid-cols-4 gap-2">
      {steps.map((s, i) => (
        <li key={s.label} className="relative">
          <div className="flex items-center">
            <span className={cn("z-10 size-3 shrink-0 rounded-full border-2", s.done ? "border-primary bg-primary" : "border-input bg-card")} />
            {i < steps.length - 1 && <span className={cn("h-0.5 flex-1", steps[i + 1].done ? "bg-primary" : "bg-input")} />}
          </div>
          <div className="mt-2 pr-2 text-xs font-medium">{s.label}</div>
          <div className="text-xs text-muted-foreground">{dateTime(s.date)}</div>
        </li>
      ))}
    </ol>
  );
}

export function SubscriptionMeter({ ipo }: { ipo: Ipo }) {
  const x = ipo.subscription;
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">Retail subscription</span>
        <span className="tnum font-semibold">{x.toFixed(2)}×</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", x >= 1 ? "bg-success" : "bg-primary")} style={{ width: `${Math.min(x, 1) * 100}%` }} />
      </div>
      <div className="mt-1.5 text-xs text-muted-foreground">
        {ipo.lots_applied} of {Math.floor(ipo.retail_shares / ipo.lot_size)} lots bid · {ipo.applications} application{ipo.applications === 1 ? "" : "s"}
        {x > 1 && " · oversubscribed, allotment by lottery"}
      </div>
    </div>
  );
}


export function ApplyIpoDialog({ ipo, onClose }: { ipo: Ipo; onClose: (applied: boolean) => void }) {
  const [lots, setLots] = useState(1);
  const [cutoff, setCutoff] = useState(true);
  const [bid, setBid] = useState(String(ipo.price_high));
  const [card, setCard] = useState<CardDetails>(DEFAULT_CARD);
  const [step, setStep] = useState<"bid" | "pay" | "done">("bid");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<IpoApplication | null>(null);

  const price = cutoff ? ipo.price_high : Number(bid);
  const shares = lots * ipo.lot_size;
  const amount = shares * (Number.isFinite(price) ? price : 0);

  function next() {
    if (!cutoff && !(price >= ipo.price_low && price <= ipo.price_high)) return setError(`Bid between ${money(ipo.price_low)} and ${money(ipo.price_high)}`);
    setError("");
    setStep("pay");
  }

  async function submit() {
    if (cardError(card)) return setError(cardError(card));
    setBusy(true);
    setError("");
    try {
      setApp(await q<IpoApplication>(supabase.rpc("apply_ipo", { p_ipo: ipo.id, p_lots: lots, p_bid: cutoff ? null : price, p_cutoff: cutoff, p_card: card.card_number, p_expiry: card.expiry, p_cvv: card.cvv })));
      setStep("done");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(step === "done")}>
      <DialogContent className="sm:max-w-md">
        {step === "bid" && (
          <>
            <DialogHeader>
              <DialogTitle>Apply for {ipo.company}</DialogTitle>
              <DialogDescription>Price band {money(ipo.price_low, 0)} – {money(ipo.price_high, 0)} · {ipo.lot_size} shares per lot</DialogDescription>
            </DialogHeader>
            <div className="space-y-5">
              <div>
                <Label>Number of lots</Label>
                <div className="mt-2 flex items-center gap-3">
                  <Button size="icon" variant="outline" onClick={() => setLots(Math.max(1, lots - 1))} disabled={lots <= 1} aria-label="Fewer lots"><Minus className="size-4" /></Button>
                  <div className="tnum w-14 text-center text-2xl font-semibold">{lots}</div>
                  <Button size="icon" variant="outline" onClick={() => setLots(Math.min(ipo.max_lots, lots + 1))} disabled={lots >= ipo.max_lots} aria-label="More lots"><Plus className="size-4" /></Button>
                  <span className="text-sm text-muted-foreground">= {shares} shares</span>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">Retail investors can bid up to {ipo.max_lots} lots.</p>
              </div>
              <label className="flex items-start gap-3 rounded-xl bg-muted/60 p-3">
                <Checkbox checked={cutoff} onCheckedChange={(v) => setCutoff(!!v)} className="mt-0.5" />
                <span className="text-sm">
                  <span className="font-medium">Bid at cut-off price</span>
                  <span className="block text-xs text-muted-foreground">You agree to buy at whatever final price is set within the band. Recommended, since bids below the final price are rejected.</span>
                </span>
              </label>
              {!cutoff && (
                <div className="space-y-1.5">
                  <Label htmlFor="bid">Your bid price per share</Label>
                  <Input id="bid" type="number" min={ipo.price_low} max={ipo.price_high} step="1" className="tnum" value={bid} onChange={(e) => setBid(e.target.value)} />
                </div>
              )}
              <div className="flex items-baseline justify-between border-t pt-4">
                <span className="text-sm text-muted-foreground">Amount payable</span>
                <span className="tnum text-2xl font-semibold">{money(amount)}</span>
              </div>
              <ErrorNote>{error}</ErrorNote>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onClose(false)}>Cancel</Button>
              <Button onClick={next}>Continue</Button>
            </DialogFooter>
          </>
        )}

        {step === "pay" && (
          <>
            <DialogHeader>
              <DialogTitle>Card details</DialogTitle>
              <DialogDescription>
                Pay <span className="tnum font-medium text-foreground">{money(amount)}</span> for {lots} {lots === 1 ? "lot" : "lots"} ({shares} shares)
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <CardFields card={card} onChange={setCard} />
              <ErrorNote>{error}</ErrorNote>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep("bid")} disabled={busy}>Back</Button>
              <Button onClick={submit} disabled={busy}><Lock className="size-4" /> {busy ? "Processing…" : `Pay ${money(amount)}`}</Button>
            </DialogFooter>
          </>
        )}

        {step === "done" && app && (
          <>
            <div className="flex flex-col items-center pt-4 text-center">
              <CheckCircle2 className="size-12 text-success" strokeWidth={1.5} />
              <DialogTitle className="mt-4">Bid placed</DialogTitle>
              <DialogDescription className="mt-1">Allotment is on {dateTime(ipo.allotment_date)}. We'll show the result on this page.</DialogDescription>
            </div>
            <dl className="space-y-2 rounded-xl bg-muted/60 p-4 text-sm">
              <Row k="Lots" v={`${app.lots} (${app.lots * ipo.lot_size} shares)`} />
              <Row k="Price" v={app.cutoff ? `Cut-off (${money(app.bid_price)})` : money(app.bid_price)} />
              <Row k="Amount" v={money(app.amount_blocked)} />
              <Row k="Card" v={`•••• ${app.card_last4 ?? ""}`} />
              <Row k="Reference" v={app.mandate_ref} />
            </dl>
            <DialogFooter>
              <Link to="/ipos" className={buttonVariants({ variant: "outline" })}>All IPOs</Link>
              <Button onClick={() => onClose(true)}>Done</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted-foreground">{k}</dt>
    <dd className="tnum text-right font-medium">{v}</dd>
  </div>
);
