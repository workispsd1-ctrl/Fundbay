import { useEffect, useState } from "react";
import { AnimatedToggleGroup, Button, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@wealthfolio/ui";
import { Check, Download, ExternalLink, FileText, X } from "lucide-react";
import { dateTime, q, supabase, useQuery } from "../../lib/api";
import { DOCS, docLinks, isPdf, type KycSubmission } from "../../lib/kyc";
import { downloadKycPdf } from "../../lib/kycPdf";
import { Empty, ErrorNote, FullSpinner, Page, PageHeader } from "../../components/layout";

const TABS = ["pending", "approved", "rejected", "all"] as const;
const STATUS_CLS = {
  pending: "bg-warning-subtle text-warning-subtle-foreground",
  approved: "bg-success-subtle text-success-subtle-foreground",
  rejected: "bg-destructive-subtle text-destructive-subtle-foreground",
};

export default function AdminKyc() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("pending");
  const { data, error, reload } = useQuery(`kyc:${tab}`, () => {
    let query = supabase.from("kyc_submissions").select("*, profiles!kyc_submissions_user_id_fkey(email)").order("created_at", { ascending: tab === "pending" }).limit(500);
    if (tab !== "all") query = query.eq("status", tab);
    return q<KycSubmission[]>(query);
  });
  const [open, setOpen] = useState<KycSubmission | null>(null);

  return (
    <Page className="space-y-6">
      <PageHeader title="KYC approvals" description="Check each new investor's details and documents. Investors can only sign in to invest once you approve their KYC." />
      <AnimatedToggleGroup size="sm" items={TABS.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))} value={tab} onValueChange={setTab} aria-label="Status" />
      <ErrorNote>{error}</ErrorNote>
      {!data ? (
        <FullSpinner />
      ) : !data.length ? (
        <Empty title={tab === "pending" ? "No KYC waiting for review" : "Nothing here"}>{tab === "pending" && "New sign-ups appear here once they submit their KYC."}</Empty>
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Investor</TableHead>
                <TableHead>PAN</TableHead>
                <TableHead className="hidden md:table-cell">Mobile</TableHead>
                <TableHead className="hidden md:table-cell">Submitted</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => setOpen(s)}>
                  <TableCell className="py-3 pl-5">
                    <div className="font-medium">{s.full_name}</div>
                    <div className="text-xs text-muted-foreground">{s.profiles?.email}</div>
                  </TableCell>
                  <TableCell className="tnum">{s.pan}</TableCell>
                  <TableCell className="tnum hidden md:table-cell">{s.mobile}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{dateTime(s.created_at)}</TableCell>
                  <TableCell><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_CLS[s.status])}>{s.status[0].toUpperCase() + s.status.slice(1)}</span></TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button size="sm" variant={s.status === "pending" ? "default" : "outline"} onClick={(e) => { e.stopPropagation(); setOpen(s); }}>
                      {s.status === "pending" ? "Review" : "View"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {open && <ReviewDialog s={open} onClose={() => setOpen(null)} onDecided={() => { setOpen(null); reload(); }} />}
    </Page>
  );
}

function ReviewDialog({ s, onClose, onDecided }: { s: KycSubmission; onClose: () => void; onDecided: () => void }) {
  const [links, setLinks] = useState<Awaited<ReturnType<typeof docLinks>> | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "approve" | "reject" | "pdf">("");
  const [error, setError] = useState("");

  useEffect(() => {
    docLinks(s).then(setLinks, () => setLinks({ pan_doc: null, address_doc: null, photo_doc: null }));
  }, [s]);

  async function decide(decision: "approved" | "rejected") {
    setBusy(decision === "approved" ? "approve" : "reject");
    setError("");
    try {
      await q(supabase.rpc("admin_decide_kyc", { p_id: s.id, p_decision: decision, p_note: decision === "rejected" ? note : null }));
      onDecided();
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  async function pdf() {
    setBusy("pdf");
    setError("");
    try {
      await downloadKycPdf(s);
    } catch (e) {
      setError(`Couldn't build the PDF: ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  }

  const rows: [string, [string, string][]][] = [
    ["Personal", [["PAN", s.pan], ["Date of birth", s.dob], ["Gender", s.gender], ["Mobile", s.mobile], ["Email", s.profiles?.email ?? ""]]],
    ["Address", [["Address", `${s.address_line}, ${s.city}, ${s.state} ${s.pincode}`], ["Proof", s.address_proof_type]]],
    ["Finances", [["Occupation", s.occupation], ["Annual income", s.annual_income]]],
    ["Bank", [["Holder", s.bank_account_name], ["Account", s.bank_account_number], ["IFSC", s.ifsc]]],
    ["Nominee", [["Name", s.nominee_name || "—"], ["Relationship", s.nominee_relation || "—"]]],
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{s.full_name}</DialogTitle>
          <DialogDescription>
            KYC #{s.id} · submitted {dateTime(s.created_at)}
            {s.decided_at && ` · ${s.status} ${dateTime(s.decided_at)}`}
          </DialogDescription>
        </DialogHeader>
        {s.admin_note && <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm">Note to investor: {s.admin_note}</div>}

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_9rem]">
          <dl className="space-y-4 text-sm">
            {rows.map(([title, items]) => (
              <div key={title}>
                <div className="mb-1 text-2xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">{title}</div>
                {items.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-0.5">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-words">{v}</dd>
                  </div>
                ))}
              </div>
            ))}
          </dl>
          <div className="order-first md:order-none">
            <Doc url={links?.photo_doc} path={s.photo_doc} label="Photo" tall />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {DOCS.filter((d) => d.key !== "photo_doc").map((d) => (
            <Doc key={d.key} url={links?.[d.key]} path={s[d.key]} label={d.key === "address_doc" ? `Address proof · ${s.address_proof_type}` : d.label} />
          ))}
        </div>

        {rejecting && (
          <div className="space-y-1.5">
            <Label htmlFor="kyc-note">Reason (shown to the investor)</Label>
            <Textarea id="kyc-note" autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The PAN card photo is blurred. Please upload a clearer copy." />
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={pdf} disabled={!!busy}>
            <Download className="size-4" /> {busy === "pdf" ? "Preparing…" : "Download profile"}
          </Button>
          {s.status === "pending" && (
            <div className="flex gap-2">
              {rejecting ? (
                <>
                  <Button variant="ghost" onClick={() => setRejecting(false)} disabled={!!busy}>Back</Button>
                  <Button variant="destructive" onClick={() => decide("rejected")} disabled={!!busy || !note.trim()}>
                    {busy === "reject" ? "Rejecting…" : "Reject KYC"}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setRejecting(true)} disabled={!!busy}><X className="size-4" /> Reject</Button>
                  <Button onClick={() => decide("approved")} disabled={!!busy}><Check className="size-4" /> {busy === "approve" ? "Approving…" : "Approve"}</Button>
                </>
              )}
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Doc({ url, path, label, tall }: { url: string | null | undefined; path: string; label: string; tall?: boolean }) {
  const box = cn("grid w-full place-items-center overflow-hidden rounded-xl border bg-muted/40", tall ? "aspect-[3/4]" : "aspect-[16/10]");
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{label}</span>
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 hover:text-foreground">
            Open <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      {url === undefined ? (
        <div className={cn(box, "animate-pulse")} />
      ) : !url ? (
        <div className={cn(box, "text-xs text-muted-foreground")}>Couldn't load</div>
      ) : isPdf(path) ? (
        <a href={url} target="_blank" rel="noreferrer" className={cn(box, "gap-1 text-xs text-muted-foreground hover:bg-muted")}>
          <span className="grid justify-items-center gap-1"><FileText className="size-6" /> PDF · open to view</span>
        </a>
      ) : (
        <a href={url} target="_blank" rel="noreferrer" className={box}>
          <img src={url} alt={label} className="size-full object-contain" />
        </a>
      )}
    </div>
  );
}
