import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { Button, Card, CardContent, Input, Label } from "@wealthfolio/ui";
import { kycCleared, useAuth, type User } from "../lib/api";
import { ErrorNote } from "../components/layout";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, login, register } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";
  const next = params.get("next");

  const home = (u: User) => (u.role === "admin" ? "/admin" : !kycCleared(u) ? "/kyc" : next || "/portfolio");
  if (user) return <Navigate to={home(user)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const u = isLogin ? await login(form.email, form.password) : await register(form.name, form.email, form.password);
      navigate(home(u), { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="mx-auto max-w-sm px-4 py-12">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{isLogin ? "Welcome back" : "Open your account"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{isLogin ? "Sign in to manage your investments." : "Step 1 of 2: create your login. Next you'll complete KYC."}</p>
      </div>
      <Card className="p-2">
        <CardContent className="pt-6">
          <form onSubmit={submit} className="space-y-4">
            {!isLogin && (
              <div className="space-y-1.5">
                <Label htmlFor="name">Full name</Label>
                <Input id="name" required autoComplete="name" value={form.name} onChange={set("name")} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" required minLength={8} autoComplete={isLogin ? "current-password" : "new-password"} value={form.password} onChange={set("password")} />
            </div>
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Please wait…" : isLogin ? "Sign in" : "Continue to KYC"}</Button>
          </form>
        </CardContent>
      </Card>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        {isLogin ? "New to Fundbay? " : "Already have an account? "}
        <Link to={`/${isLogin ? "register" : "login"}${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-foreground underline-offset-4 hover:underline">
          {isLogin ? "Open an account" : "Sign in"}
        </Link>
      </p>
      {isLogin && (
        <div className="mt-6 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          Demo accounts — investor: <b>investor@fundbay.local</b> / investor123 · admin: <b>admin@fundbay.local</b> / admin123
        </div>
      )}
    </div>
  );
}
