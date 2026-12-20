import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
/** The highest-points answer to every question. */
const topAnswers = (qs) => Object.fromEntries(qs.map((q) => [q.id, q.options.reduce((b, o, i, a) => (o.points > a[b].points ? i : b), 0)]));
/** A new investor whose KYC is already approved, for tests about what happens after onboarding. */
async function kycApprovedInvestor(email) {
  const { data } = await service.auth.admin.createUser({ email, password: "flowtest123", email_confirm: true });
  await service.from("profiles").update({ kyc_status: "approved" }).eq("id", data.user.id);
  return data.user.id;
}
const client = () => createClient(url, anon, { auth: { persistSession: false } });

test("buy → approve → holdings → redeem flow (live Supabase)", async () => {
  const email = `flowtest+${Date.now()}@fundbay.local`;
  const uid = await kycApprovedInvestor(email);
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
  const uid = await kycApprovedInvestor(email);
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
  const uid = await kycApprovedInvestor(email);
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
    assert.equal(questions.length, 11);
    const top = topAnswers(questions);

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
    const mismatch = await inv.rpc("submit_risk_assessment", { p_answers: { ...top, age: 4, income: 0, emergency: 0, share: 0, horizon: 2, dependents: 3, liabilities: 0 } });
    assert.ok(mismatch.data.flags.some((f) => f.code === "appetite_above_capacity"));
    assert.ok(mismatch.data.score < 50);

    assert.match((await inv.rpc("admin_risk_report", { p_user: uid })).error.message, /Not allowed/);
    assert.equal((await adm.rpc("admin_risk_report", { p_user: uid })).data.history.length, 3);
    const row = (await adm.rpc("admin_investors")).data.find((u) => u.id === uid);
    assert.equal(row.risk_profile, mismatch.data.profile);
    assert.equal(row.above_profile_orders, 1);
    assert.equal(mismatch.data.scoring.method, "weaker_leads");
    assert.equal(mismatch.data.scoring.questions.age.weight, 1);
  } finally {
    await service.from("orders").delete().eq("user_id", uid);
    await service.auth.admin.deleteUser(uid);
  }
});

test("admin risk weights → preview → save → re-score (live Supabase)", async () => {
  const email = `weighttest+${Date.now()}@fundbay.local`;
  const uid = await kycApprovedInvestor(email);
  const adm = client();
  await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });
  const { data: before } = await adm.from("risk_questions").select("*").order("ord");
  const { data: beforeSettings } = await adm.from("risk_settings").select("*").single();
  const draftOf = (qs) => qs.map((q) => ({ id: q.id, prompt: q.prompt, help: q.help, dimension: q.dimension, weight: Number(q.weight), active: q.active, options: q.options }));
  const startedAt = new Date().toISOString();
  const original = { p_settings: { method: beforeSettings.method, capacity_weight: beforeSettings.capacity_weight, nudge: beforeSettings.nudge }, p_questions: draftOf(before) };
  try {
    const inv = client();
    await inv.auth.signInWithPassword({ email, password: "flowtest123" });
    const top = topAnswers(before);
    // Strong finances, cautious attitude: capacity 100, willingness 0 -> weaker factor leads, score 25.
    const cautious = { ...top, drop: 0, goal: 0, tradeoff: 0, experience: 0 };
    const first = await inv.rpc("submit_risk_assessment", { p_answers: cautious });
    assert.deepEqual([first.data.capacity, first.data.willingness, first.data.score], [100, 0, 25]);

    // Only admins, and only valid drafts.
    assert.match((await inv.rpc("admin_preview_risk_scoring", original)).error.message, /Not allowed/);
    assert.ok((await inv.from("risk_settings").update({ nudge: 90 }).eq("id", true).select()).error);
    const bad = (patch) => adm.rpc("admin_preview_risk_scoring", { ...original, ...patch });
    assert.match((await bad({ p_questions: original.p_questions.slice(1) })).error.message, /can.t be deleted/);
    assert.match((await bad({ p_questions: original.p_questions.map((q) => ({ ...q, weight: 11 })) })).error.message, /Weight must be between 0 and 10/);
    assert.match((await bad({ p_questions: original.p_questions.map((q) => (q.dimension === "willingness" ? { ...q, weight: 0 } : q)) })).error.message, /Both factors/);
    assert.match((await bad({ p_settings: { ...original.p_settings, capacity_weight: 50.5 } })).error.message, /whole number/);

    // Weighted 70/30 instead: 100*0.7 + 0*0.3 = 70 for this investor.
    const weighted = { ...original, p_settings: { method: "weighted", capacity_weight: 70, nudge: 25 } };
    const preview = (await adm.rpc("admin_preview_risk_scoring", weighted)).data;
    assert.equal(preview.applied, false);
    const mine = preview.investors.find((r) => r.user_id === uid);
    assert.deepEqual([mine.old_score, mine.new_score, mine.new_profile], [25, 70, "Moderately Aggressive"]);
    assert.equal((await inv.rpc("my_risk_profile")).data.assessment.score, 25); // preview changes nothing

    // Doubling the age question's weight changes capacity only when age is not the top answer.
    const heavier = { ...weighted, p_questions: original.p_questions.map((q) => (q.id === "age" ? { ...q, weight: 2 } : q)) };
    const saved = await adm.rpc("admin_save_risk_scoring", { ...heavier, p_rescore: true });
    assert.equal(saved.error, null);
    assert.equal(saved.data.applied, true);
    const report = (await inv.rpc("my_risk_profile")).data;
    assert.equal(report.assessment.source, "rescore");
    assert.equal(report.assessment.score, 70);
    assert.equal(report.assessment.scoring.questions.age.weight, 2);
    assert.equal(report.history[1].source, "investor");

    // New submissions use the saved weights: age 55-64 (1 of 4 points) at weight 2.
    const older = await inv.rpc("submit_risk_assessment", { p_answers: { ...cautious, age: 3 } });
    // Expected, from the saved weights: age "55 to 64" scores 1 point at weight 2, every other capacity answer is the top one.
    const pts = (q) => (q.id === "age" ? q.options[3].points : Math.max(...q.options.map((o) => o.points)));
    const capQs = heavier.p_questions.filter((q) => q.active && q.dimension === "capacity");
    const cap = Math.round((100 * capQs.reduce((t, q) => t + q.weight * pts(q), 0)) / capQs.reduce((t, q) => t + q.weight * Math.max(...q.options.map((o) => o.points)), 0));
    assert.ok(cap < 100);
    assert.deepEqual([older.data.capacity, older.data.score, older.data.scoring.method], [cap, Math.round(cap * 0.7), "weighted"]);
  } finally {
    // Put the live weights back and undo the re-score for every other investor it touched.
    await adm.rpc("admin_save_risk_scoring", { ...original, p_rescore: false });
    await service.from("risk_assessments").delete().eq("source", "rescore").gte("created_at", startedAt);
    await service.auth.admin.deleteUser(uid);
  }
});

test("admin adds, edits and deletes a risk question (live Supabase)", async () => {
  const email = `questiontest+${Date.now()}@fundbay.local`;
  const startedAt = new Date().toISOString();
  const uid = await kycApprovedInvestor(email);
  const adm = client();
  await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });
  const { data: before } = await adm.from("risk_questions").select("*").order("ord");
  const { data: st } = await adm.from("risk_settings").select("*").single();
  const settings = { method: st.method, capacity_weight: st.capacity_weight, nudge: st.nudge };
  const draftOf = (qs) => qs.map((q) => ({ id: q.id, prompt: q.prompt, help: q.help, dimension: q.dimension, weight: Number(q.weight), active: q.active, options: q.options }));
  const save = (qs) => adm.rpc("admin_save_risk_scoring", { p_settings: settings, p_questions: qs, p_rescore: false });
  const id = `q_test${Date.now().toString(36)}`;
  const added = {
    id, prompt: "  How well do you understand market-linked products?  ", help: "", dimension: "willingness", weight: 2, active: true,
    options: [
      { label: "Not at all", points: 0, max_profile: "Moderate", flag: { message: "Learn the basics before investing in equity." } },
      { label: "Somewhat", points: 2 },
      { label: "Very well", points: 4 },
    ],
  };
  try {
    // Validation.
    assert.match((await save([...draftOf(before), { ...added, prompt: " " }])).error.message, /has no text/);
    assert.match((await save([...draftOf(before), { ...added, options: added.options.slice(0, 1) }])).error.message, /Give 2 to 8 answers/);
    assert.match((await save([...draftOf(before), { ...added, options: [added.options[1], added.options[1]] }])).error.message, /Two answers are the same/);
    assert.match((await save([...draftOf(before), { ...added, options: [{ ...added.options[0], max_profile: "Reckless" }, added.options[2]] }])).error.message, /Unknown profile cap/);
    assert.match((await save(draftOf(before).filter((q) => q.id !== "age"))).error.message, /can't be deleted/); // age has answers

    // The investor takes the assessment before the new question exists.
    const inv = client();
    await inv.auth.signInWithPassword({ email, password: "flowtest123" });
    const earlier = await inv.rpc("submit_risk_assessment", { p_answers: topAnswers(before) });
    assert.equal(earlier.error, null);

    // Add it as the first question, and also double the horizon weight, then save with "re-score investors" on.
    const reweighted = draftOf(before).map((q) => (q.id === "horizon" ? { ...q, weight: Number(q.weight) * 2 } : q));
    const addedRes = await adm.rpc("admin_save_risk_scoring", { p_settings: settings, p_questions: [added, ...reweighted], p_rescore: true });
    assert.equal(addedRes.error, null);
    assert.ok(addedRes.data.skipped >= 1);
    assert.ok(!addedRes.data.investors.some((r) => r.user_id === uid));

    // Existing investor is untouched until they retake: same assessment, same score, old weights recorded.
    const kept = (await inv.rpc("my_risk_profile")).data.assessment;
    assert.equal(kept.id, earlier.data.id);
    assert.equal(kept.score, earlier.data.score);
    assert.equal(kept.scoring.questions.horizon.weight, Number(before.find((q) => q.id === "horizon").weight));
    assert.equal(kept.scoring.questions[id], undefined);
    const { data: live } = await inv.from("risk_questions").select("*").eq("active", true).order("ord");
    assert.equal(live[0].id, id);
    assert.equal(live[0].prompt, "How well do you understand market-linked products?");
    assert.equal(live[0].options[0].flag.code, `${id}_1`);

    // Investor answers it: the cap and warning apply, and the weight is recorded.
    const top = topAnswers(live);
    const r = await inv.rpc("submit_risk_assessment", { p_answers: { ...top, [id]: 0 } });
    assert.equal(r.error, null);
    assert.equal(r.data.profile, "Moderate");
    assert.equal(r.data.capped_by, id);
    assert.ok(r.data.flags.some((f) => f.message.startsWith("Learn the basics")));
    assert.equal(r.data.scoring.questions[id].weight, 2);

    // Now answered: answers can be renamed or added, not removed; the question can't be deleted.
    const { data: after } = await adm.from("risk_questions").select("*").order("ord");
    const mine = draftOf(after).find((q) => q.id === id);
    const others = draftOf(after).filter((q) => q.id !== id);
    assert.match((await save([{ ...mine, options: mine.options.slice(0, 2) }, ...others])).error.message, /can't be removed/);
    assert.match((await save(others)).error.message, /can't be deleted/);
    const renamed = { ...mine, options: [{ ...mine.options[0], label: "Not really" }, ...mine.options.slice(1), { label: "I work in finance", points: 4 }] };
    assert.equal((await save([renamed, ...others])).error, null);
  } finally {
    await service.auth.admin.deleteUser(uid); // removes the answers, so the question can be deleted
    const res = await save(draftOf(before));
    await service.from("risk_assessments").delete().eq("source", "rescore").gte("created_at", startedAt);
    assert.equal(res.error, null, res.error?.message);
  }
});

test("sign-up → KYC → pending → admin approves → can invest (live Supabase)", async () => {
  const email = `kyctest+${Date.now()}@fundbay.local`;
  const pan = `ZZ${"ABCDEFGHIJKLMNOPQRSTUVWXY"[Date.now() % 25]}TE${String(Date.now()).slice(-4)}K`;
  const inv = client();
  const { data: signed, error: signErr } = await inv.auth.signUp({ email, password: "flowtest123", options: { data: { name: "Kyc Test" } } });
  assert.equal(signErr, null);
  const uid = signed.user.id;
  const adm = client();
  await adm.auth.signInWithPassword({ email: "admin@fundbay.local", password: "admin123" });
  const other = client();
  try {
    const status = async () => (await inv.from("profiles").select("kyc_status, kyc_note").eq("id", uid).single()).data;
    assert.equal((await status()).kyc_status, "not_submitted");

    // Blocked from investing before KYC.
    const { data: funds } = await inv.from("fund_list").select("*").limit(1);
    const card = { p_card: "4242424242424242", p_expiry: "12/30", p_cvv: "123" };
    const buy = () => inv.rpc("place_order", { p_fund: funds[0].id, p_type: "buy", p_units: Math.ceil(funds[0].min_investment / funds[0].nav) + 1, ...card });
    assert.match((await buy()).error.message, /KYC is not approved/);
    const { data: qs } = await inv.from("risk_questions").select("*").eq("active", true);
    assert.match((await inv.rpc("submit_risk_assessment", { p_answers: Object.fromEntries(qs.map((q) => [q.id, 0])) })).error.message, /KYC is not approved/);

    // Documents: own folder only, private.
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const up = (path) => inv.storage.from("kyc").upload(path, png, { contentType: "image/png" });
    assert.ok((await up(`00000000-0000-0000-0000-000000000000/pan.png`)).error);
    for (const k of ["pan", "address", "photo"]) assert.equal((await up(`${uid}/${k}.png`)).error, null);
    assert.ok((await client().storage.from("kyc").createSignedUrl(`${uid}/pan.png`, 60)).error); // anonymous can't read
    await other.auth.signInWithPassword({ email: "investor@fundbay.local", password: "investor123" });
    assert.ok((await other.storage.from("kyc").createSignedUrl(`${uid}/pan.png`, 60)).error); // another investor can't read

    const kyc = {
      full_name: "Kyc Test", pan, dob: "1990-05-17", gender: "Female", mobile: "9876543210", address_line: "12 MG Road, Indiranagar",
      city: "Bengaluru", state: "Karnataka", pincode: "560038", occupation: "Salaried", annual_income: "10-25 lakh",
      bank_account_name: "Kyc Test", bank_account_number: "123456789012", ifsc: "hdfc0001234", nominee_name: "", nominee_relation: "",
      address_proof_type: "Aadhaar", pan_doc: `${uid}/pan.png`, address_doc: `${uid}/address.png`, photo_doc: `${uid}/photo.png`,
    };
    const submit = (p) => inv.rpc("submit_kyc", { p });
    assert.match((await submit({ ...kyc, pan: "ABC123" })).error.message, /PAN should look like/);
    assert.match((await submit({ ...kyc, dob: new Date().toISOString().slice(0, 10) })).error.message, /18 or older/);
    assert.match((await submit({ ...kyc, ifsc: "HDFC1234" })).error.message, /IFSC/);
    assert.match((await submit({ ...kyc, photo_doc: `${uid}/missing.png` })).error.message, /upload is missing/);
    assert.match((await submit({ ...kyc, pan_doc: "someone-else/pan.png" })).error.message, /upload is missing/);
    assert.ok((await inv.from("profiles").update({ kyc_status: "approved" }).eq("id", uid).select()).error || (await status()).kyc_status === "not_submitted");

    const first = await submit(kyc);
    assert.equal(first.error, null);
    assert.equal(first.data.ifsc, "HDFC0001234");
    assert.equal((await status()).kyc_status, "pending");
    assert.match((await submit(kyc)).error.message, /already with our team/);
    assert.match((await buy()).error.message, /KYC is not approved/);

    // Admin: only admins decide, a reject needs a reason, and the investor sees it.
    assert.match((await inv.rpc("admin_decide_kyc", { p_id: first.data.id, p_decision: "approved" })).error.message, /Not allowed/);
    assert.ok((await adm.storage.from("kyc").createSignedUrl(`${uid}/pan.png`, 60)).data?.signedUrl);
    assert.match((await adm.rpc("admin_decide_kyc", { p_id: first.data.id, p_decision: "rejected", p_note: " " })).error.message, /reason/);
    assert.equal((await adm.rpc("admin_decide_kyc", { p_id: first.data.id, p_decision: "rejected", p_note: "PAN photo is blurred" })).error, null);
    assert.deepEqual(await status(), { kyc_status: "rejected", kyc_note: "PAN photo is blurred" });
    assert.match((await buy()).error.message, /KYC is not approved/);

    // Resubmit, approve, invest.
    const second = await submit(kyc);
    assert.equal(second.error, null);
    assert.match((await adm.rpc("admin_decide_kyc", { p_id: first.data.id, p_decision: "approved" })).error.message, /already rejected/);
    assert.equal((await adm.rpc("admin_decide_kyc", { p_id: second.data.id, p_decision: "approved" })).error, null);
    assert.equal((await status()).kyc_status, "approved");
    assert.match((await adm.rpc("admin_decide_kyc", { p_id: second.data.id, p_decision: "rejected", p_note: "x" })).error.message, /already approved/);
    const order = await buy();
    assert.equal(order.error, null);
    assert.equal(order.data.status, "pending");
  } finally {
    await service.from("orders").delete().eq("user_id", uid);
    await service.storage.from("kyc").remove(["pan", "address", "photo"].map((k) => `${uid}/${k}.png`));
    await service.auth.admin.deleteUser(uid);
  }
});
