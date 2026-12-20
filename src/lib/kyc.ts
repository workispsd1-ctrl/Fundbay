import { supabase } from "./api";

export interface KycSubmission {
  id: number;
  user_id: string;
  full_name: string;
  pan: string;
  dob: string;
  gender: string;
  mobile: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
  occupation: string;
  annual_income: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc: string;
  nominee_name: string;
  nominee_relation: string;
  address_proof_type: string;
  pan_doc: string;
  address_doc: string;
  photo_doc: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  created_at: string;
  decided_at: string | null;
  profiles?: { email: string };
}

// Must match the check constraints in supabase/migrations/0021_kyc.sql.
export const GENDERS = ["Female", "Male", "Other"] as const;
export const OCCUPATIONS = ["Salaried", "Self-employed", "Business", "Professional", "Retired", "Homemaker", "Student", "Other"] as const;
export const INCOMES = ["Below 1 lakh", "1-5 lakh", "5-10 lakh", "10-25 lakh", "25 lakh-1 crore", "Above 1 crore"] as const;
export const ADDRESS_PROOFS = ["Aadhaar", "Passport", "Driving licence", "Voter ID"] as const;
export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand",
  "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
  "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

export const DOCS = [
  { key: "pan_doc", label: "PAN card" },
  { key: "address_doc", label: "Address proof" },
  { key: "photo_doc", label: "Photo" },
] as const;

/** Short-lived links to a submission's documents (admins and the owner only, enforced by storage policies). */
export async function docLinks(s: KycSubmission): Promise<Record<(typeof DOCS)[number]["key"], string | null>> {
  const { data } = await supabase.storage.from("kyc").createSignedUrls([s.pan_doc, s.address_doc, s.photo_doc], 600);
  const url = (path: string) => data?.find((d) => d.path === path)?.signedUrl ?? null;
  return { pan_doc: url(s.pan_doc), address_doc: url(s.address_doc), photo_doc: url(s.photo_doc) };
}

export const isPdf = (path: string) => path.toLowerCase().endsWith(".pdf");
