import { Fragment, useState } from "react";
import { Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@wealthfolio/ui";
import { ChevronRight } from "lucide-react";
import { cn } from "@wealthfolio/ui";
import { dateTime, money, q, supabase, units, useQuery, type Holding } from "../../lib/api";
import { PROFILE_TONE, PROFILES, type ProfileName } from "../../lib/risk";
import { Empty, ErrorNote, FullSpinner, PageHeader, ReturnText, Page } from "../../components/layout";

interface Investor {
  id: string;
  name: string;
  email: string;
  created_at: string;
  orders: number;
  pending: number;
  invested: number;
  value: number;
  holdings: Holding[];
  above_profile_orders: number;
  risk_profile: ProfileName | null;
  risk_score: number | null;
  risk_assessed_at: string | null;
}

export default function AdminInvestors() {
  const { data, error } = useQuery("admin-investors", () => q<Investor[]>(supabase.rpc("admin_investors")));
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const shown = (data || []).filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <Page className="space-y-6">
      <PageHeader title="Investors" description="Registered investors and their approved holdings." actions={<Input placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />} />
      <ErrorNote>{error}</ErrorNote>
      {data && data.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {PROFILES.map((p) => {
            const n = data.filter((u) => u.risk_profile === p).length;
            return n ? <span key={p} className={cn("rounded-full px-2.5 py-1 font-medium", PROFILE_TONE[p])}>{p} · {n}</span> : null;
          })}
          <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">Not assessed · {data.filter((u) => !u.risk_profile).length}</span>
        </div>
      )}
      {!data ? (
        <FullSpinner />
      ) : !shown.length ? (
        <Empty title="No investors found" />
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Investor</TableHead>
                <TableHead className="hidden md:table-cell">Joined</TableHead>
                <TableHead>Risk profile</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Invested</TableHead>
                <TableHead className="pr-5 text-right">Current value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((u) => (
                <Fragment key={u.id}>
                  <TableRow className="cursor-pointer" onClick={() => setOpen(open === u.id ? null : u.id)}>
                    <TableCell className="pl-5">
                      <div className="flex items-center gap-2">
                        <ChevronRight className={`size-4 text-muted-foreground transition-transform ${open === u.id ? "rotate-90" : ""}`} />
                        <div>
                          <div className="font-medium">{u.name}</div>
                          <div className="text-xs text-muted-foreground">{u.email}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{dateTime(u.created_at)}</TableCell>
                    <TableCell>
                      {u.risk_profile ? (
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", PROFILE_TONE[u.risk_profile])}>{u.risk_profile}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not assessed</span>
                      )}
                      {u.above_profile_orders > 0 && <div className="mt-1 text-2xs text-warning">{u.above_profile_orders} order{u.above_profile_orders > 1 ? "s" : ""} above profile</div>}
                    </TableCell>
                    <TableCell className="tnum text-right">
                      {u.orders}
                      {u.pending > 0 && <span className="ml-1.5 text-xs text-warning">({u.pending} pending)</span>}
                    </TableCell>
                    <TableCell className="tnum text-right">{money(u.invested)}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <div className="tnum">{money(u.value)}</div>
                      {u.invested > 0 && <ReturnText value={u.value / u.invested - 1} className="text-xs" />}
                    </TableCell>
                  </TableRow>
                  {open === u.id && (
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell colSpan={6} className="px-5 py-3">
                        {u.risk_profile && <div className="mb-2 pl-6 text-xs text-muted-foreground">Risk score {u.risk_score}/100 · assessed {dateTime(u.risk_assessed_at!)}</div>}
                        {u.holdings.length ? (
                          <div className="space-y-2 pl-6">
                            {u.holdings.map((h) => (
                              <div key={h.fund_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                <span>{h.name}</span>
                                <span className="tnum text-muted-foreground">
                                  {units(h.units)} units · {money(h.value)} · <ReturnText value={h.gain_pct} />
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="pl-6 text-sm text-muted-foreground">No approved holdings.</div>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Page>
  );
}
