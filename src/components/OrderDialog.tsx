import { useState } from "react";
import { Link } from "react-router";
import { Button, buttonVariants, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label } from "@wealthfolio/ui";
import { AlertTriangle, CheckCircle2, CreditCard, Lock, ShieldCheck } from "lucide-react";
import { q, supabase, money, units as fmtUnits, useQuery, type Fund, type Order } from "../lib/api";
import { loadRiskReport, riskRank } from "../lib/risk";
import { ErrorNote } from "./layout";
import { CardFields, cardError, DEFAULT_CARD, type CardDetails } from "./CardFields";

type Step = "units" | "pay" | "done";

export function OrderDialog({ fund, type, availableUnits, onClose }: { fund: Fund; type: "buy" | "sell"; availableUnits: number; onClose: () => void }) {
  const [step, setStep] = useState<Step>("units");
  const [qty, setQty] = useState("");
  const [card, setCard] = useState<CardDetails>(DEFAULT_CARD);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<Order | null>(null);
  const [ackRisk, setAckRisk] = useState(false);
  const risk = useQuery(type === "buy" ? "risk-report" : null, async () => ({ report: await loadRiskReport() }));
  const profile = risk.data?.report?.profile;
  const aboveProfile = !!profile && riskRank(fund.risk) > profile.max_rank;

  const n = Number(qty);
  const amount = Number.isFinite(n) ? Math.round(n * fund.nav * 100) / 100 : 0;
  const isBuy = type === "buy";

  function validateUnits() {
    if (!(n > 0)) return "Enter the number of units";
    if (!/^\d+(\.\d{1,3})?$/.test(qty)) return "Units can have at most 3 decimal places";
    if (isBuy && amount < fund.min_investment) return `Minimum investment is ${money(fund.min_investment, 0)} (${fmtUnits(Math.ceil((fund.min_investment / fund.nav) * 1000) / 1000)} units)`;
    if (!isBuy && n > availableUnits) return `You can redeem up to ${fmtUnits(availableUnits)} units`;
    if (isBuy && aboveProfile && !ackRisk) return "Please confirm you understand this fund is riskier than your profile";
    return "";
  }

  async function submit() {
    if (isBuy && cardError(card)) return setError(cardError(card));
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
              {isBuy && risk.data && <Suitability fundRisk={fund.risk} profile={profile} above={aboveProfile} ack={ackRisk} onAck={setAckRisk} />}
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
              <CardFields card={card} onChange={setCard} />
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

function Suitability({ fundRisk, profile, above, ack, onAck }: { fundRisk: string; profile?: { name: string; max_risk: string }; above: boolean; ack: boolean; onAck: (v: boolean) => void }) {
  if (!profile) {
    return (
      <div className="flex gap-2 rounded-lg bg-info-subtle px-3 py-2 text-xs text-info-subtle-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
        <span>You haven't taken the risk assessment yet. <Link to="/risk-profile" className="font-semibold underline">Find your profile</Link> to see which funds suit you.</span>
      </div>
    );
  }
  if (!above) {
    return (
      <div className="flex gap-2 rounded-lg bg-success-subtle px-3 py-2 text-xs text-success-subtle-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" /> Fits your {profile.name} profile.
      </div>
    );
  }
  return (
    <div className="rounded-lg bg-warning-subtle px-3 py-2.5 text-xs text-warning-subtle-foreground">
      <div className="flex gap-2 font-semibold"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Riskier than your profile</div>
      <p className="mt-1">This fund is rated {fundRisk} risk. Your {profile.name} profile suits funds up to {profile.max_risk} risk. The order will be flagged for review.</p>
      <label className="mt-2 flex cursor-pointer items-start gap-2 font-medium">
        <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => onAck(e.target.checked)} />
        I understand and want to go ahead
      </label>
    </div>
  );
}
