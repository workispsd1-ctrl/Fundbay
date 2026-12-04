import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@wealthfolio/ui";
import { dateTime, money, q, supabase, units, useAuth, useQuery, type Order } from "../lib/api";
import { FundAvatar } from "../components/charts";
import { Empty, ErrorNote, FullSpinner, Page, PageHeader, StatusBadge } from "../components/layout";

export default function OrdersPage() {
  const { user } = useAuth();
  const { data, error } = useQuery("orders", () =>
    q<Order[]>(supabase.from("orders").select("*, funds(name, category)").eq("user_id", user!.id).order("id", { ascending: false })),
  );
  return (
    <Page>
      <PageHeader title="Activity" description="Every purchase and redemption, with its approval status." />
      <ErrorNote>{error}</ErrorNote>
      {!data ? (
        <FullSpinner />
      ) : !data.length ? (
        <Empty title="No orders yet">Browse funds and place your first order.</Empty>
      ) : (
        <div className="overflow-hidden rounded-(--card-radius) bg-card shadow-(--card-shadow)">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Fund</TableHead>
                <TableHead className="hidden sm:table-cell">Type</TableHead>
                <TableHead className="hidden text-right md:table-cell">Units × NAV</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="pr-5 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="py-3 pl-5">
                    <div className="flex items-center gap-3">
                      <FundAvatar name={o.funds?.name ?? ""} category={o.funds?.category ?? ""} size="size-8" />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{o.funds?.name}</div>
                        <div className="text-xs text-muted-foreground">#{o.id} · {dateTime(o.created_at)}{o.payment_ref && ` · ${o.payment_ref}`}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{o.type === "buy" ? "Purchase" : "Redemption"}</TableCell>
                  <TableCell className="tnum hidden text-right md:table-cell">
                    {units(o.units)} <span className="text-muted-foreground">× {money(o.nav, 4)}</span>
                  </TableCell>
                  <TableCell className="tnum text-right font-medium">{money(o.amount)}</TableCell>
                  <TableCell className="pr-5 text-right">
                    <StatusBadge status={o.status} />
                    {o.status === "rejected" && o.admin_note && <div className="mt-1 text-xs text-muted-foreground">{o.admin_note}{o.type === "buy" && " · refund initiated"}</div>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Page>
  );
}
