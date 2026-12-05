import { Input, Label } from "@wealthfolio/ui";

export interface CardDetails {
  name: string;
  card_number: string;
  expiry: string;
  cvv: string;
}

export const DEFAULT_CARD: CardDetails = { name: "", card_number: "4242 4242 4242 4242", expiry: "12/30", cvv: "123" };

export function cardError(c: CardDetails) {
  if (!/^\d{16}$/.test(c.card_number.replace(/\s/g, ""))) return "Enter a 16-digit card number";
  const m = /^(\d{2})\/(\d{2})$/.exec(c.expiry);
  if (!m || +m[1] < 1 || +m[1] > 12) return "Enter expiry as MM/YY";
  const now = new Date();
  if (2000 + +m[2] < now.getFullYear() || (2000 + +m[2] === now.getFullYear() && +m[1] < now.getMonth() + 1)) return "This card has expired";
  if (!/^\d{3}$/.test(c.cvv)) return "Enter the 3-digit CVV";
  return "";
}

const formatExpiry = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};

export function CardFields({ card, onChange }: { card: CardDetails; onChange: (c: CardDetails) => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="cname">Name on card</Label>
        <Input id="cname" autoComplete="cc-name" value={card.name} onChange={(e) => onChange({ ...card, name: e.target.value })} placeholder="As printed on card" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cnum">Card number</Label>
        <Input
          id="cnum"
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="1234 5678 9012 3456"
          className="tnum"
          value={card.card_number}
          onChange={(e) => onChange({ ...card, card_number: e.target.value.replace(/\D/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ") })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="cexp">Expiry</Label>
          <Input id="cexp" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY" className="tnum" value={card.expiry} onChange={(e) => onChange({ ...card, expiry: formatExpiry(e.target.value) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ccvv">CVV</Label>
          <Input id="ccvv" type="password" inputMode="numeric" autoComplete="cc-csc" placeholder="•••" className="tnum" value={card.cvv} onChange={(e) => onChange({ ...card, cvv: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
        </div>
      </div>
    </div>
  );
}
