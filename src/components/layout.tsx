import { useEffect, useRef, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { buttonVariants, cn, Spinner } from "@wealthfolio/ui";
import { ArrowUpRight, BadgeCheck, ClipboardCheck, Compass, Rocket, Landmark, LayoutDashboard, ListOrdered, LogIn, LogOut, Scale, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { kycCleared, q, supabase, useAuth, useQuery, type Role } from "../lib/api";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-2">
      <span className="grid size-8 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-sm">
        <Landmark className="size-4" strokeWidth={2.2} />
      </span>
      <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">Fundbay</span>
    </Link>
  );
}

export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <FullSpinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (user.role !== role) return <Navigate to={user.role === "admin" ? "/admin" : "/portfolio"} replace />;
  if (!kycCleared(user)) return <Navigate to="/kyc" replace />;
  return children;
}

export const FullSpinner = () => (
  <div className="grid min-h-[50vh] place-items-center text-muted-foreground">
    <Spinner />
  </div>
);

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: number;
}

function Shell({ items, footer, children }: { items: NavItem[]; footer: ReactNode; children: ReactNode }) {
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // The nav scrolls sideways when the links don't fit; keep the current page's link in view.
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 md:h-16 md:flex-nowrap md:gap-6 md:px-8 md:py-0">
          <Logo />
          <nav
            ref={navRef}
            className="order-last -mx-1 flex w-full min-w-0 items-center gap-1 nav-scroll overflow-x-auto px-1 pt-1 pb-2.5 md:order-none md:mt-1.5 md:mx-0 md:w-auto md:flex-1"
          >
            {items.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.end}
                className={({ isActive }) =>
                  cn(
                    "flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors",
                    isActive ? "bg-card font-semibold text-primary shadow-(--card-shadow)" : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                <i.icon className="hidden size-4 lg:block" strokeWidth={1.9} />
                {i.label}
                {!!i.badge && <span className="tnum rounded-full bg-warning px-1.5 text-2xs font-semibold text-white">{i.badge}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1 text-sm">{footer}</div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

const footLink = "flex items-center gap-2 rounded-full px-3 py-1.5 text-muted-foreground transition-colors hover:bg-card hover:text-foreground";

export function PublicLayout() {
  const { user, logout } = useAuth();
  const items: NavItem[] =
    user?.role === "investor" && !kycCleared(user)
      ? [
          { to: "/kyc", label: user.kyc_status === "pending" ? "KYC pending" : "Complete KYC", icon: BadgeCheck },
          { to: "/", label: "Funds", icon: Compass, end: true },
          { to: "/ipos", label: "IPOs", icon: Rocket },
        ]
      : user?.role === "investor"
      ? [
          { to: "/portfolio", label: "Dashboard", icon: LayoutDashboard },
          { to: "/", label: "Funds", icon: Compass, end: true },
          { to: "/ipos", label: "IPOs", icon: Rocket },
          { to: "/orders", label: "Activity", icon: ListOrdered },
          { to: "/risk-profile", label: "Risk profile", icon: ShieldCheck },
        ]
      : user?.role === "admin"
        ? [
            { to: "/", label: "Funds", icon: Compass, end: true },
            { to: "/ipos", label: "IPOs", icon: Rocket },
            { to: "/admin", label: "Admin", icon: LayoutDashboard },
          ]
        : [
            { to: "/", label: "Funds", icon: Compass, end: true },
            { to: "/ipos", label: "IPOs", icon: Rocket },
            { to: "/login", label: "Sign in", icon: LogIn },
          ];
  return (
    <Shell
      items={items}
      footer={
        user ? (
          <>
            <span className="hidden max-w-48 truncate px-2 text-xs text-muted-foreground lg:block">{user.name}</span>
            <button onClick={logout} className={footLink} aria-label="Sign out"><LogOut className="size-4" /><span className="hidden sm:inline">Sign out</span></button>
          </>
        ) : (
          <Link to="/register" className={buttonVariants({ size: "sm" })}>Open account</Link>
        )
      }
    >
      <Outlet />
      <footer className="mx-auto max-w-6xl px-4 py-8 text-2xs text-muted-foreground md:px-8">
        Mutual fund investments are subject to market risks. Read all scheme-related documents carefully. Demo platform: payments are simulated.
      </footer>
    </Shell>
  );
}

export function AdminLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const { data: stats } = useQuery(`stats:${pathname}`, () => q<{ pending_orders: number }>(supabase.rpc("admin_stats")));
  const { data: kycPending } = useQuery(`kyc-pending:${pathname}`, async () => {
    const { count, error } = await supabase.from("kyc_submissions").select("id", { count: "exact", head: true }).eq("status", "pending");
    if (error) throw new Error(error.message);
    return count || null;
  });
  return (
    <Shell
      items={[
        { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
        { to: "/admin/orders", label: "Approvals", icon: ClipboardCheck, badge: stats?.pending_orders },
        { to: "/admin/kyc", label: "KYC", icon: BadgeCheck, badge: kycPending ?? undefined },
        { to: "/admin/funds", label: "Funds", icon: Landmark },
        { to: "/admin/ipos", label: "IPOs", icon: Rocket },
        { to: "/admin/investors", label: "Investors", icon: Users },
        { to: "/admin/risk-scoring", label: "Risk scoring", icon: Scale },
      ]}
      footer={
        <>
          <span className="hidden max-w-48 truncate px-2 text-xs text-muted-foreground lg:block">{user?.email}</span>
          <Link to="/" className={footLink} aria-label="Public site"><ArrowUpRight className="size-4" /><span className="hidden sm:inline">Public site</span></Link>
          <button onClick={logout} className={footLink} aria-label="Sign out"><LogOut className="size-4" /><span className="hidden sm:inline">Sign out</span></button>
        </>
      }
    >
      <Outlet />
    </Shell>
  );
}

export const Page = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn("mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8", className)}>{children}</div>
);

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl md:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-(--card-radius) bg-card p-4 shadow-(--card-shadow)">
      <div className="text-2xs font-semibold tracking-[0.1em] text-muted-foreground uppercase">{label}</div>
      <div className="tnum font-heading mt-2 text-xl">{children}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

const badgeCls = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";

const STATUS_CLS = {
  pending: "bg-warning-subtle text-warning-subtle-foreground",
  approved: "bg-success-subtle text-success-subtle-foreground",
  rejected: "bg-destructive-subtle text-destructive-subtle-foreground",
};
export function StatusBadge({ status }: { status: keyof typeof STATUS_CLS }) {
  return <span className={cn(badgeCls, STATUS_CLS[status])}>{status[0].toUpperCase() + status.slice(1)}</span>;
}

const RISK_COLOR: Record<string, string> = {
  Low: "bg-success-subtle text-success-subtle-foreground",
  "Low to Moderate": "bg-success-subtle text-success-subtle-foreground",
  Moderate: "bg-info-subtle text-info-subtle-foreground",
  "Moderately High": "bg-warning-subtle text-warning-subtle-foreground",
  High: "bg-warning-subtle text-warning-subtle-foreground",
  "Very High": "bg-destructive-subtle text-destructive-subtle-foreground",
};
export const RiskBadge = ({ risk }: { risk: string }) => <span className={cn(badgeCls, RISK_COLOR[risk])}>{risk} risk</span>;

export const ReturnText = ({ value, className }: { value: number | null; className?: string }) => (
  <span className={cn("tnum", value == null ? "text-muted-foreground" : value >= 0 ? "text-gain" : "text-loss", className)}>
    {value == null ? "—" : `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`}
  </span>
);

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-(--card-radius) border border-dashed px-6 py-12 text-center">
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export const ErrorNote = ({ children }: { children: ReactNode }) =>
  children ? <div className="rounded-xl bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">{children}</div> : null;
