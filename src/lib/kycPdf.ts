import { dateTime } from "./api";
import { DOCS, docLinks, isPdf, type KycSubmission } from "./kyc";

/** Builds and downloads "KYC-<name>-<PAN>.pdf": the details, the photo, and the PAN card and address proof images. */
export async function downloadKycPdf(s: KycSubmission) {
  const [{ jsPDF }, links] = await Promise.all([import("jspdf"), docLinks(s)]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, M = 16;
  let y = 20;

  doc.setFont("helvetica", "bold").setFontSize(16).text("Investor KYC profile", M, y);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(110);
  doc.text(`Fundbay · submission #${s.id} · submitted ${dateTime(s.created_at)} · status: ${s.status.toUpperCase()}`, M, (y += 6));
  if (s.admin_note) doc.text(`Note: ${s.admin_note}`, M, (y += 5));
  doc.setTextColor(0);

  const photo = links.photo_doc && !isPdf(s.photo_doc) ? await toImage(links.photo_doc) : null;
  if (photo) fit(doc, photo, W - M - 35, 14, 35, 45);

  const sections: [string, [string, string][]][] = [
    ["Personal", [["Full name", s.full_name], ["PAN", s.pan], ["Date of birth", s.dob], ["Gender", s.gender], ["Mobile", s.mobile], ["Email", s.profiles?.email ?? ""]]],
    ["Address", [["Address", s.address_line], ["City", s.city], ["State", s.state], ["PIN code", s.pincode], ["Address proof", s.address_proof_type]]],
    ["Occupation and income", [["Occupation", s.occupation], ["Annual income", s.annual_income]]],
    ["Bank account", [["Account holder", s.bank_account_name], ["Account number", s.bank_account_number], ["IFSC", s.ifsc]]],
    ["Nominee", [["Name", s.nominee_name || "—"], ["Relationship", s.nominee_relation || "—"]]],
  ];
  y = Math.max(y + 8, 40);
  for (const [title, rows] of sections) {
    doc.setFont("helvetica", "bold").setFontSize(11).text(title, M, (y += 4));
    doc.setDrawColor(220).line(M, y + 2, W - M - (photo && y < 62 ? 40 : 0), y + 2);
    y += 4;
    doc.setFontSize(10);
    for (const [k, v] of rows) {
      const lines = doc.splitTextToSize(v || "—", 110) as string[];
      doc.setFont("helvetica", "normal").setTextColor(110).text(k, M, (y += 5.5));
      doc.setTextColor(0).text(lines, M + 45, y);
      y += (lines.length - 1) * 4.5;
    }
    y += 3;
  }

  for (const d of DOCS.filter((x) => x.key !== "photo_doc")) {
    doc.addPage();
    doc.setFont("helvetica", "bold").setFontSize(13).text(d.key === "address_doc" ? `Address proof (${s.address_proof_type})` : d.label, M, 20);
    const path = s[d.key];
    const url = links[d.key];
    const img = url && !isPdf(path) ? await toImage(url) : null;
    doc.setFont("helvetica", "normal").setFontSize(10);
    if (img) fit(doc, img, M, 28, W - 2 * M, 240);
    else doc.text(isPdf(path) ? "Uploaded as a PDF. Download it separately from the KYC review screen." : "The document could not be loaded.", M, 30);
  }

  doc.save(`KYC-${s.full_name.replace(/[^A-Za-z0-9]+/g, "-")}-${s.pan}.pdf`);
}

interface Img { data: string; w: number; h: number; type: "PNG" | "JPEG" }

async function toImage(url: string): Promise<Img | null> {
  try {
    const blob = await (await fetch(url)).blob();
    const data = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
    const el = new Image();
    el.src = data;
    await el.decode();
    return { data, w: el.naturalWidth, h: el.naturalHeight, type: blob.type === "image/png" ? "PNG" : "JPEG" };
  } catch {
    return null;
  }
}

function fit(doc: import("jspdf").jsPDF, img: Img, x: number, y: number, maxW: number, maxH: number) {
  const k = Math.min(maxW / img.w, maxH / img.h);
  doc.addImage(img.data, img.type, x, y, img.w * k, img.h * k);
}
