import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createClient } from "@supabase/supabase-js";

export const CURRENCY = "INR";
export const LOCALE = "en-IN";

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

export type Role = "investor" | "admin";
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  kyc_status: KycStatus;
  kyc_note: string | null;
}
export type KycStatus = "not_submitted" | "pending" | "approved" | "rejected";
/** Investors can only use their account once KYC is approved. Admins are never gated. */
export const kycCleared = (u: User) => u.role !== "investor" || u.kyc_status === "approved";
export interface Fund {
  id: number;
  name: string;
  amc: string;
  category: string;
  risk: string;
  nav: number;
  nav_date: string;
  min_investment: number;
  expense_ratio: number;
  exit_load: string;
  aum: number;
  fund_manager: string;
  benchmark: string;
  description: string;
  status: "active" | "suspended";
  return_1y: number | null;
  return_3y: number | null;
  investors: number;
}
export interface Order {
  id: number;
  user_id: string;
  fund_id: number;
  type: "buy" | "sell";
  units: number;
  nav: number;
  amount: number;
  payment_ref: string | null;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  suitability: "within" | "above" | "unassessed" | null;
  created_at: string;
  decided_at: string | null;
  funds?: { name: string; category?: string };
  profiles?: { name: string; email: string };
}
export interface Holding {
  fund_id: number;
  name: string;
  category: string;
  amc: string;
  nav: number;
  units: number;
  avg_cost: number;
  invested: number;
  value: number;
  gain: number;
  gain_pct: number;
}

export const CATEGORIES = ["Equity", "ELSS", "Index", "Hybrid", "Debt"];
export const RISKS = ["Low", "Low to Moderate", "Moderate", "Moderately High", "High", "Very High"];

export async function q<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

export function useQuery<T>(key: string | null, fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key) return;
    let live = true;
    setError(null);
    fn()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
  /** Re-read the signed-in user's profile (e.g. after submitting KYC). */
  refresh: () => Promise<User | null>;
}
const AuthContext = createContext<AuthState>(null!);
export const useAuth = () => useContext(AuthContext);

const loadProfile = (id: string) => q<User>(supabase.from("profiles").select("id, name, email, role, kyc_status, kyc_note").eq("id", id).single());

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) setUser(await loadProfile(data.session.user.id).catch(() => null));
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event) => event === "SIGNED_OUT" && setUser(null));
    return () => data.subscription.unsubscribe();
  }, []);

  const signedIn = async (r: { data: { user: { id: string } | null }; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    const u = await loadProfile(r.data.user!.id);
    setUser(u);
    return u;
  };

  const value: AuthState = {
    user,
    ready,
    login: async (email, password) => signedIn(await supabase.auth.signInWithPassword({ email, password })),
    register: async (name, email, password) => signedIn(await supabase.auth.signUp({ email, password, options: { data: { name } } })),
    refresh: async () => {
      const { data } = await supabase.auth.getSession();
      const u = data.session ? await loadProfile(data.session.user.id).catch(() => null) : null;
      setUser(u);
      return u;
    },
    logout: () => {
      supabase.auth.signOut();
      setUser(null);
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const units = (v: number) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 }).format(v);
export const money = (v: number, dp = 2) =>
  new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY, minimumFractionDigits: dp, maximumFractionDigits: dp }).format(v);
export const crore = (v: number) => `${money(v, 0)} Cr`;
export const dateTime = (s: string) =>
  new Date(s.length <= 10 ? `${s}T00:00:00` : s).toLocaleString(LOCALE, { dateStyle: "medium", ...(s.length > 10 ? { timeStyle: "short" } : {}) });

export type IpoPhase = "upcoming" | "open" | "closed" | "allotted" | "listed";
export interface Ipo {
  id: number;
  company: string;
  symbol: string;
  sector: string;
  description: string;
  price_low: number;
  price_high: number;
  lot_size: number;
  max_lots: number;
  retail_shares: number;
  issue_size_cr: number;
  open_date: string;
  close_date: string;
  allotment_date: string;
  listing_date: string;
  issue_price: number | null;
  listing_price: number | null;
  phase: IpoPhase;
  applications: number;
  lots_applied: number;
  subscription: number;
}
export interface IpoApplication {
  id: number;
  ipo_id: number;
  user_id: string;
  lots: number;
  bid_price: number;
  cutoff: boolean;
  amount_blocked: number;
  card_last4: string | null;
  mandate_ref: string;
  status: "applied" | "cancelled" | "allotted" | "not_allotted";
  allotted_shares: number;
  amount_debited: number;
  created_at: string;
  ipos?: { company: string; symbol: string; issue_price: number | null; listing_price: number | null };
  profiles?: { name: string; email: string };
}
