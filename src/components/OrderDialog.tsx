import { useState } from "react";
import { Link } from "react-router";
import { Button, buttonVariants, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label } from "@wealthfolio/ui";
import { CheckCircle2, CreditCard, Lock } from "lucide-react";
import { q, supabase, money, units as fmtUnits, type Fund, type Order } from "../lib/api";
import { ErrorNote } from "./layout";

type Step = "units" | "pay" | "done";

export function OrderDialog({ fund, type, availableUnits, onClose }: { fund: Fund; type: "buy" | "sell"; availableUnits: number; onClose: () => void }) {
  const [step, setStep] = useState<Step>("units");
  const [qty, setQty] = useState("");
  const [card, setCard] = useState({ name: "", card_number: "4242 4242 4242 4242", expiry: "12/30", cvv: "123" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<Order | null>(null);

  const n = Number(qty);
  const amount = Number.isFinite(n) ? Math.round(n * fund.nav * 100) / 100 : 0;
  const isBuy = type === "buy";

  function validateUnits() {
    if (!(n > 0)) return "Enter the number of units";
    if (!/^\d+(\.\d{1,3})?$/.test(qty)) return "Units can have at most 3 decimal places";
    if (isBuy && amount < fund.min_investment) return `Minimum investment is ${money(fund.min_investment, 0)} (${fmtUnits(Math.ceil((fund.min_investment / fund.nav) * 1000) / 1000)} units)`;
    if (!isBuy && n > availableUnits) return `You can redeem up to ${fmtUnits(availableUnits)} units`;
    return "";
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      setPlaced(await q<Order>(supabase.rpc("place_order", { p_fund: fund.id, p_type: type, p_units: n, ...(isBuy && { p_card: card.card_number, p_expiry: card.expiry, p_cvv: card.cvv }) })));
      setStep("done");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function next() {
    const v = validateUnits();
    if (v) return setError(v);
    setError("");
    if (isBuy) setStep("pay");
    else submit();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {step === "units" && (
          <>
            <DialogHeader>
              <DialogTitle>{isBuy ? "Buy units" : "Redeem units"}</DialogTitle>
              <DialogDescription>{fund.name}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex justify-between rounded-lg bg-muted px-4 py-3 text-sm">
                <span className="text-muted-foreground">Current NAV</span>
                <span className="tnum font-medium">{money(fund.nav, 4)}</span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <Label htmlFor="units">Number of units</Label>
                  {!isBuy && (
                    <button type="button" className="text-xs font-medium text-info" onClick={() => setQty(String(availableUnits))}>
                      Max {fmtUnits(availableUnits)}
                    </button>
                  )}
                </div>
                <Input id="units" inputMode="decimal" autoFocus value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={(e) => e.key === "Enter" && next()} placeholder="e.g. 25" className="tnum text-lg" />
              </div>
              <div className="flex items-baseline justify-between border-t pt-4">
                <span className="text-sm text-muted-foreground">{isBuy ? "Amount payable" : "Estimated redemption value"}</span>
                <span className="tnum text-2xl font-semibold">{money(amount)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {isBuy
                  ? `Min. investment ${money(fund.min_investment, 0)}. Units are allotted once our team approves the order.`
                  : "Redemptions are processed after approval. The final amount depends on the NAV at processing."}
              </p>
              <ErrorNote>{error}</ErrorNote>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              <Button onClick={next} disabled={busy}>{isBuy ? "Continue to payment" : busy ? "Submitting…" : "Place redemption"}</Button>
            </DialogFooter>
          </>
        )}

        {step === "pay" && (
          <>
            <DialogHeader>
              <DialogTitle>Payment</DialogTitle>
              <DialogDescription>
                Pay <span className="tnum font-medium text-foreground">{money(amount)}</span> for {fmtUnits(n)} units
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-lg bg-info-subtle px-3 py-2 text-xs text-info-subtle-foreground">
                <CreditCard className="size-4 shrink-0" /> Test mode: no real money moves. Cards ending in 0000 are declined.
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cname">Name on card</Label>
                <Input id="cname" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} placeholder="As printed on card" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cnum">Card number</Label>
                <Input id="cnum" inputMode="numeric" className="tnum" value={card.card_number} onChange={(e) => setCard({ ...card, card_number: e.target.value.replace(/[^\d]/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ") })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cexp">Expiry</Label>
                  <Input id="cexp" placeholder="MM/YY" className="tnum" value={card.expiry} onChange={(e) => setCard({ ...card, expiry: e.target.value.slice(0, 5) })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ccvv">CVV</Label>
                  <Input id="ccvv" type="password" inputMode="numeric" className="tnum" value={card.cvv} onChange={(e) => setCard({ ...card, cvv: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
                </div>
              </div>
              <ErrorNote>{error}</ErrorNote>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep("units")} disabled={busy}>Back</Button>
              <Button onClick={submit} disabled={busy}>
                <Lock className="size-4" /> {busy ? "Processing…" : `Pay ${money(amount)}`}
              </Button>
            </DialogFooter>
          </>
        )}

        {step === "done" && placed && (
          <>
            <div className="flex flex-col items-center pt-4 text-center">
              <CheckCircle2 className="size-12 text-success" strokeWidth={1.5} />
              <DialogTitle className="mt-4">{isBuy ? "Payment successful" : "Redemption requested"}</DialogTitle>
              <DialogDescription className="mt-1">Order #{placed.id} is awaiting approval from our operations team.</DialogDescription>
            </div>
            <dl className="space-y-2 rounded-lg bg-muted p-4 text-sm">
              <Row k="Units" v={fmtUnits(placed.units)} />
              <Row k="NAV" v={money(placed.nav, 4)} />
              <Row k="Amount" v={money(placed.amount)} />
              {placed.payment_ref && <Row k="Payment reference" v={placed.payment_ref} />}
            </dl>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Close</Button>
              <Link to="/portfolio" className={buttonVariants()}>View portfolio</Link>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between">
    <dt className="text-muted-foreground">{k}</dt>
    <dd className="tnum font-medium">{v}</dd>
  </div>
);
