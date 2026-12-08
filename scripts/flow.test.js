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

    const second = await order({ p_units: 10 });
    assert.match((await inv.rpc("approve_orders", { p_ids: [second.data.id] })).error.message, /Not allowed/);
    assert.equal((await adm.rpc("approve_orders", { p_ids: [second.data.id, buy.data.id] })).data, 1);
    assert.equal((await inv.rpc("available_units", { p_fund: fund.id })).data, 50);
  } finally {
    await service.from("orders").delete().eq("user_id", uid);
    await service.auth.admin.deleteUser(uid);
  }
});

test("IPO bid → close → allotment → listing (live Supabase)", async () => {
  const email = `ipotest+${Date.now()}@fundbay.local`;
  const { data: created } = await service.auth.admin.createUser({ email, password: "flowtest123", email_confirm: true });
  const uid = created.user.id;
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const { data: ipo } = await service
    .from("ipos")
    .insert({ company: "Test Co", symbol: `T${Date.now() % 1e8}`, price_low: 100, price_high: 110, lot_size: 10, max_lots: 5, retail_shares: 20, open_date: d(0), close_date: d(2), allotment_date: d(3), listing_date: d(5) })
    .select()
    .single();
  try {
    const inv = client();
    await inv.auth.signInWithPassword({ email, password: "flowtest123" });
    const adm = client();
    await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });
    const apply = (args) => inv.rpc("apply_ipo", { p_ipo: ipo.id, p_lots: 3, p_bid: null, p_cutoff: true, p_card: "4242 4242 4242 4242", p_expiry: "12/30", p_cvv: "123", ...args });

    assert.match((await apply({ p_lots: 6 })).error.message, /1 to 5 lots/);
    assert.match((await apply({ p_cutoff: false, p_bid: 95 })).error.message, /price band/);
    assert.match((await apply({ p_card: "4000000000000000" })).error.message, /declined/);
    assert.match((await apply({ p_expiry: "01/20" })).error.message, /expired/);
    const bid = await apply({});
    assert.equal(bid.error, null);
    assert.equal(bid.data.amount_blocked, 3300);
    assert.equal(bid.data.card_last4, "4242");
    assert.match((await apply({})).error.message, /already applied/);

    assert.match((await inv.rpc("allot_ipo", { p_ipo: ipo.id, p_price: 110 })).error.message, /Not allowed/);
    assert.match((await adm.rpc("allot_ipo", { p_ipo: ipo.id, p_price: 110 })).error.message, /after bidding closes/);
    assert.equal((await adm.rpc("close_ipo_now", { p_ipo: ipo.id })).error, null);
    assert.match((await inv.rpc("cancel_ipo_application", { p_app: bid.data.id })).error.message, /only be cancelled while/);
    assert.ok((await inv.from("ipos").update({ issue_price: 100 }).eq("id", ipo.id)).error);

    const res = await adm.rpc("allot_ipo", { p_ipo: ipo.id, p_price: 110 });
    assert.equal(res.error, null);
    assert.deepEqual(res.data, { applicants: 1, lots_available: 2, lots_applied: 3, allotted: 1 });
    const { data: mine } = await inv.from("ipo_applications").select("*").eq("id", bid.data.id).single();
    assert.equal(mine.status, "allotted");
    assert.equal(mine.allotted_shares, 20);
    assert.equal(Number(mine.amount_debited), 2200);

    assert.equal((await adm.rpc("list_ipo", { p_ipo: ipo.id, p_price: 131 })).error, null);
    const listed = (await client().rpc("ipo_list")).data.find((i) => i.id === ipo.id);
    assert.equal(listed.phase, "listed");
  } finally {
    await service.from("ipos").delete().eq("id", ipo.id);
    await service.auth.admin.deleteUser(uid);
  }
});

test("risk profile → recommendations → suitability flag (live Supabase)", async () => {
  const email = `risktest+${Date.now()}@fundbay.local`;
  const { data: created } = await service.auth.admin.createUser({ email, password: "flowtest123", email_confirm: true });
  const uid = created.user.id;
  try {
    const inv = client();
    await inv.auth.signInWithPassword({ email, password: "flowtest123" });
    const adm = client();
    await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });
    const { data: funds } = await client().from("fund_list").select("*");
    const veryHigh = funds.find((f) => f.risk === "Very High");
    const liquid = funds.find((f) => f.risk === "Low to Moderate");
    const card = { p_card: "4242424242424242", p_expiry: "12/30", p_cvv: "123" };
    const buy = (fund) => inv.rpc("place_order", { p_fund: fund.id, p_type: "buy", p_units: Math.ceil(fund.min_investment / fund.nav) + 1, ...card });

    assert.equal((await inv.rpc("my_risk_profile")).data, null);
    assert.equal((await buy(veryHigh)).data.suitability, "unassessed");

    const { data: questions } = await inv.from("risk_questions").select("*").order("ord");
    assert.equal(questions.length, 9);
    // Highest-points answer everywhere (age is ordered youngest first).
    const top = Object.fromEntries(questions.map((q) => [q.id, q.id === "age" ? 0 : q.options.length - 1]));

    assert.match((await inv.rpc("submit_risk_assessment", { p_answers: { age: 0 } })).error.message, /Please answer/);
    assert.match((await inv.rpc("submit_risk_assessment", { p_answers: { ...top, goal: 99 } })).error.message, /Invalid answer/);
    assert.ok((await inv.from("risk_assessments").insert({ user_id: uid, answers: {}, capacity: 100, willingness: 100, score: 100, profile: "Aggressive" })).error);
    assert.match((await adm.rpc("submit_risk_assessment", { p_answers: top })).error.message, /Only investor/);

    const aggressive = await inv.rpc("submit_risk_assessment", { p_answers: top });
    assert.equal(aggressive.error, null);
    assert.deepEqual([aggressive.data.capacity, aggressive.data.willingness, aggressive.data.score, aggressive.data.profile], [100, 100, 100, "Aggressive"]);
    assert.equal((await buy(veryHigh)).data.suitability, "within");

    // Same appetite, but the money is needed within a year: hard cap to Conservative.
    const short = await inv.rpc("submit_risk_assessment", { p_answers: { ...top, horizon: 0 } });
    assert.equal(short.data.profile, "Conservative");
    assert.equal(short.data.capped_by, "horizon");
    assert.ok(short.data.flags.some((f) => f.code === "short_horizon"));
    assert.equal((await buy(veryHigh)).data.suitability, "above");
    assert.equal((await buy(liquid)).data.suitability, "within");

    const report = (await inv.rpc("my_risk_profile")).data;
    assert.equal(report.profile.name, "Conservative");
    assert.equal(report.history.length, 2);
    assert.ok(report.recommendations.length > 0);
    assert.ok(report.recommendations.every((r) => r.bucket === "Debt" && ["Low", "Low to Moderate", "Moderate"].includes(r.risk)));

    // Willingness far above capacity: profile follows capacity, with a flag.
    const mismatch = await inv.rpc("submit_risk_assessment", { p_answers: { ...top, age: 4, income: 0, emergency: 0, share: 0, horizon: 2 } });
    assert.ok(mismatch.data.flags.some((f) => f.code === "appetite_above_capacity"));
    assert.ok(mismatch.data.score < 50);

    assert.match((await inv.rpc("admin_risk_report", { p_user: uid })).error.message, /Not allowed/);
    assert.equal((await adm.rpc("admin_risk_report", { p_user: uid })).data.history.length, 3);
    const row = (await adm.rpc("admin_investors")).data.find((u) => u.id === uid);
    assert.equal(row.risk_profile, mismatch.data.profile);
    assert.equal(row.above_profile_orders, 1);
  } finally {
    await service.from("orders").delete().eq("user_id", uid);
    await service.auth.admin.deleteUser(uid);
  }
});
