import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const client = () => createClient(url, anon, { auth: { persistSession: false } });

test("buy → approve → holdings → redeem flow (live Supabase)", async () => {
  const email = `flowtest+${Date.now()}@fundbay.local`;
  const { data: created } = await service.auth.admin.createUser({ email, password: "flowtest123", email_confirm: true });
  const uid = created.user.id;
  try {
    const inv = client();
    await inv.auth.signInWithPassword({ email, password: "flowtest123" });
    const adm = client();
    await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });

    const { data: funds } = await client().from("fund_list").select("*").order("aum", { ascending: false });
    assert.ok(funds.length >= 10);
    const fund = funds[0];
    const card = { p_card: "4242424242424242", p_expiry: "12/30", p_cvv: "123" };
    const order = (args) => inv.rpc("place_order", { p_fund: fund.id, p_type: "buy", ...card, ...args });

    assert.match((await order({ p_units: 100, p_card: "4000000000000000" })).error.message, /declined/);
    assert.match((await order({ p_units: 1.23456 })).error.message, /3 decimal/);
    assert.match((await order({ p_type: "sell", p_units: 1 })).error.message, /enough approved units/);
    assert.ok((await inv.from("orders").insert({ user_id: uid, fund_id: fund.id, type: "buy", units: 1, nav: 1, amount: 1, status: "approved" })).error);
    assert.ok((await inv.from("profiles").update({ role: "admin" }).eq("id", uid)).error);

    const buy = await order({ p_units: 100 });
    assert.equal(buy.error, null);
    assert.equal(buy.data.status, "pending");
    assert.equal((await inv.rpc("my_holdings")).data.length, 0);

    assert.match((await inv.rpc("decide_order", { p_order: buy.data.id, p_decision: "approved" })).error.message, /Not allowed/);
    assert.equal((await adm.rpc("decide_order", { p_order: buy.data.id, p_decision: "approved" })).error, null);
    assert.match((await adm.rpc("decide_order", { p_order: buy.data.id, p_decision: "rejected", p_note: "x" })).error.message, /already approved/);

    const [h] = (await inv.rpc("my_holdings")).data;
    assert.equal(h.units, 100);
    assert.equal(h.value, Math.round(100 * fund.nav * 100) / 100);

    assert.equal((await order({ p_type: "sell", p_units: 60 })).error, null);
    assert.match((await order({ p_type: "sell", p_units: 60 })).error.message, /enough approved units/);
    assert.equal((await inv.rpc("available_units", { p_fund: fund.id })).data, 40);
  } finally {
    await service.from("orders").delete().eq("user_id", uid);
    await service.auth.admin.deleteUser(uid);
  }
});
