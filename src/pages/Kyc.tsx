import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Navigate } from "react-router";
import { Button, Checkbox, cn, Input, Label } from "@wealthfolio/ui";
import { AlertTriangle, CheckCircle2, Clock, FileUp, LogOut, RefreshCw } from "lucide-react";
import { dateTime, q, supabase, useAuth } from "../lib/api";
import { ADDRESS_PROOFS, GENDERS, INCOMES, INDIAN_STATES, OCCUPATIONS, type KycSubmission } from "../lib/kyc";
import { DashboardCard } from "../components/charts";
import { ErrorNote, FullSpinner, Page } from "../components/layout";

type Form = Omit<KycSubmission, "id" | "user_id" | "status" | "admin_note" | "created_at" | "decided_at" | "profiles"> & { bank_account_confirm: string };
type DocKey = "pan_doc" | "address_doc" | "photo_doc";

const EMPTY: Form = {
  full_name: "", pan: "", dob: "", gender: "", mobile: "", address_line: "", city: "", state: "", pincode: "",
  occupation: "", annual_income: "", bank_account_name: "", bank_account_number: "", bank_account_confirm: "", ifsc: "",
  nominee_name: "", nominee_relation: "", address_proof_type: "Aadhaar", pan_doc: "", address_doc: "", photo_doc: "",
};
const selectCls = "h-(--input-height) w-full rounded-(--control-radius) border border-(--field-border) bg-input-bg px-3 text-sm";
const MAX_BYTES = 5 * 1024 * 1024;

export default function KycPage() {
  const { user, ready, refresh, logout } = useAuth();
  const [last, setLast] = useState<KycSubmission | null | undefined>(undefined);

  useEffect(() => {
    if (!user || user.role !== "investor") return;
    q<KycSubmission[]>(supabase.from("kyc_submissions").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1))
      .then((rows) => setLast(rows[0] ?? null))
      .catch(() => setLast(null));
  }, [user]);

  if (!ready) return <FullSpinner />;
  if (!user) return <Navigate to="/login?next=/kyc" replace />;
  if (user.role === "admin") return <Navigate to="/admin" replace />;
  if (user.kyc_status === "approved") return <Navigate to="/portfolio" replace />;
  if (last === undefined) return <FullSpinner />;

  if (user.kyc_status === "pending") {
    return (
      <Page className="max-w-xl">
        <div className="rounded-(--card-radius) bg-card p-6 text-center shadow-(--card-shadow) md:p-8">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-warning-subtle text-warning-subtle-foreground"><Clock className="size-6" /></span>
          <h1 className="mt-4 text-2xl">KYC pending approval</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Thanks{user.name ? `, ${user.name.split(" ")[0]}` : ""}. Our team is checking your details and documents. You can start investing as soon as
            they're approved. This usually takes one working day.
          </p>
          {last && <p className="mt-3 text-xs text-muted-foreground">Submitted {dateTime(last.created_at)} · PAN {last.pan}</p>}
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="outline" onClick={() => refresh()}><RefreshCw className="size-4" /> Check status</Button>
            <Button variant="ghost" onClick={logout}><LogOut className="size-4" /> Sign out</Button>
          </div>
        </div>
      </Page>
    );
  }

  return <KycForm previous={last} rejectedNote={user.kyc_status === "rejected" ? user.kyc_note : null} onSubmitted={refresh} userId={user.id} />;
}

function KycForm({ previous, rejectedNote, onSubmitted, userId }: { previous: KycSubmission | null; rejectedNote: string | null; onSubmitted: () => Promise<unknown>; userId: string }) {
  const [f, setF] = useState<Form>(() => (previous ? { ...EMPTY, ...strip(previous), bank_account_confirm: previous.bank_account_number } : EMPTY));
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (f.bank_account_number !== f.bank_account_confirm) return setError("The two bank account numbers don't match.");
    if (!f.pan_doc || !f.address_doc || !f.photo_doc) return setError("Please upload your PAN card, address proof and photo.");
    setBusy(true);
    try {
      const { bank_account_confirm: _, ...body } = f;
      await q(supabase.rpc("submit_kyc", { p: body }));
      await onSubmitted();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const field = (k: keyof Form, label: string, props: React.ComponentProps<"input"> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} value={f[k]} onChange={set(k)} required {...props} />
    </div>
  );
  const select = (k: keyof Form, label: string, options: readonly string[], placeholder = "Select…") => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <select id={k} className={selectCls} value={f[k]} onChange={set(k)} required>
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
  const maxDob = new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10);

  return (
    <Page className="max-w-3xl space-y-6">
      <div>
        <div className="text-2xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Step 2 of 2</div>
        <h1 className="mt-1 text-2xl md:text-3xl">Complete your KYC</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          SEBI rules require us to verify every investor. Our team reviews your details and you can invest once they're approved.
        </p>
      </div>
      {rejectedNote && (
        <div className="flex gap-2 rounded-xl bg-destructive-subtle px-4 py-3 text-sm text-destructive-subtle-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <div className="font-medium">Your KYC needs changes</div>
            <div>{rejectedNote}</div>
            <div className="mt-1 text-xs opacity-80">Your earlier details are filled in below. Correct them and submit again.</div>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-6">
        <Section title="Personal details">
          <div className="sm:col-span-2">{field("full_name", "Full name (as on PAN card)", { autoComplete: "name", maxLength: 120 })}</div>
          {field("pan", "PAN", { maxLength: 10, pattern: "[A-Za-z]{5}[0-9]{4}[A-Za-z]", title: "e.g. ABCDE1234F", className: "uppercase", placeholder: "ABCDE1234F" })}
          {field("dob", "Date of birth", { type: "date", max: maxDob, min: "1900-01-01" })}
          {select("gender", "Gender", GENDERS)}
          {field("mobile", "Mobile number", { type: "tel", inputMode: "numeric", maxLength: 10, pattern: "[6-9][0-9]{9}", title: "10-digit mobile number", autoComplete: "tel-national" })}
        </Section>

        <Section title="Address">
          <div className="sm:col-span-2">{field("address_line", "Address", { autoComplete: "street-address", maxLength: 300 })}</div>
          {field("city", "City", { autoComplete: "address-level2", maxLength: 80 })}
          {select("state", "State / UT", INDIAN_STATES)}
          {field("pincode", "PIN code", { inputMode: "numeric", maxLength: 6, pattern: "[1-9][0-9]{5}", title: "6-digit PIN code", autoComplete: "postal-code" })}
        </Section>

        <Section title="Occupation and income">
          {select("occupation", "Occupation", OCCUPATIONS)}
          {select("annual_income", "Annual income", INCOMES)}
        </Section>

        <Section title="Bank account" hint="Redemptions are paid only into this account, which must be in your name.">
          <div className="sm:col-span-2">{field("bank_account_name", "Account holder name", { maxLength: 120 })}</div>
          {field("bank_account_number", "Account number", { inputMode: "numeric", pattern: "[0-9]{9,18}", title: "9 to 18 digits", maxLength: 18, autoComplete: "off" })}
          {field("bank_account_confirm", "Re-enter account number", { inputMode: "numeric", maxLength: 18, autoComplete: "off", onPaste: (e) => e.preventDefault() })}
          {field("ifsc", "IFSC", { maxLength: 11, pattern: "[A-Za-z]{4}0[A-Za-z0-9]{6}", title: "e.g. HDFC0001234", className: "uppercase", placeholder: "HDFC0001234" })}
        </Section>

        <Section title="Nominee" hint="Optional, but recommended.">
          {field("nominee_name", "Nominee name", { required: false, maxLength: 120 })}
          {field("nominee_relation", "Relationship", { required: false, maxLength: 40, placeholder: "e.g. Spouse" })}
        </Section>

        <Section title="Documents" hint="JPG, PNG or PDF, up to 5 MB each. Make sure every detail is readable.">
          <DocUpload userId={userId} kind="pan" label="PAN card" value={f.pan_doc} onChange={(v) => setF((x) => ({ ...x, pan_doc: v }))} />
          <div className="space-y-3">
            {select("address_proof_type", "Address proof", ADDRESS_PROOFS)}
            <DocUpload userId={userId} kind="address" label={`${f.address_proof_type} (front and back in one file if possible)`} value={f.address_doc} onChange={(v) => setF((x) => ({ ...x, address_doc: v }))} />
          </div>
          <DocUpload userId={userId} kind="photo" label="Recent passport-size photo" value={f.photo_doc} imagesOnly onChange={(v) => setF((x) => ({ ...x, photo_doc: v }))} />
        </Section>

        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
          <span>I confirm these details are true and the documents are mine. I agree to them being verified for KYC.</span>
        </label>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" size="lg" disabled={busy || !agree}>{busy ? "Submitting…" : "Submit KYC for approval"}</Button>
      </form>
    </Page>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <DashboardCard title={title} meta={hint && <span className="text-xs text-muted-foreground">{hint}</span>}>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </DashboardCard>
  );
}

function DocUpload({ userId, kind, label, value, imagesOnly, onChange }: { userId: string; kind: string; label: string; value: string; imagesOnly?: boolean; onChange: (path: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const id = `doc-${kind}`;

  async function upload(file: File) {
    setError("");
    const types = imagesOnly ? ["image/jpeg", "image/png"] : ["image/jpeg", "image/png", "application/pdf"];
    if (!types.includes(file.type)) return setError(imagesOnly ? "Use a JPG or PNG image." : "Use a JPG, PNG or PDF file.");
    if (file.size > MAX_BYTES) return setError("That file is over 5 MB.");
    setBusy(true);
    const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : "jpg";
    const path = `${userId}/${kind}-${Date.now()}.${ext}`;
    const { error: err } = await supabase.storage.from("kyc").upload(path, file, { contentType: file.type, upsert: false });
    setBusy(false);
    if (err) return setError(err.message);
    setName(file.name);
    onChange(path);
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <label
        htmlFor={id}
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-xl border border-dashed px-3 py-3 text-sm transition-colors hover:bg-muted/50",
          value && "border-solid border-success/40 bg-success-subtle/40",
        )}
      >
        {value ? <CheckCircle2 className="size-5 shrink-0 text-success" /> : <FileUp className="size-5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate">{busy ? "Uploading…" : value ? name || "Uploaded earlier" : "Choose a file"}</span>
        {value && !busy && <span className="text-xs text-muted-foreground">Replace</span>}
      </label>
      <input
        id={id}
        type="file"
        className="sr-only"
        accept={imagesOnly ? "image/jpeg,image/png" : "image/jpeg,image/png,application/pdf"}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload(file);
        }}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function strip(s: KycSubmission) {
  const { id: _i, user_id: _u, status: _s, admin_note: _n, created_at: _c, decided_at: _d, profiles: _p, ...rest } = s;
  return rest;
}
