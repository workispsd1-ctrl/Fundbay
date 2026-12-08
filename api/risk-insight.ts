// Vercel function: POST /api/risk-insight
// Writes a plain-English explanation of the signed-in investor's risk report with Claude.
// The rating itself is computed in Postgres (submit_risk_assessment); Claude only explains it
// and may only mention funds from the report's own recommendation list.
// Needs ANTHROPIC_API_KEY on Vercel. Without it the endpoint returns 503 and the page shows
// its built-in rules-based summary instead.
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";

const SYSTEM = `You explain an investor's risk assessment result on a mutual fund platform.
You get a JSON report: the profile (score 0-100, capacity = ability to absorb losses, willingness = comfort with losses), flags, current holdings and the funds the platform's rules recommend.

Write 3 short paragraphs, 150 words at most, plain text with no markdown, headings or bullet points:
1. What the profile means for this person, naming the one or two answers that drove it (use the capacity, willingness, capped_by and flags fields).
2. How their current holdings compare with the model allocation, or, with no holdings, how they could start.
3. One or two concrete next steps. Name only funds from the recommendations list, and only in the role the list gives them.

Speak to the investor as "you". Be specific and calm. Never promise returns, never predict markets, never mention funds that are not in the report. End with: "This is general guidance based on your answers, not personal financial advice."`;

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: "AI summary is not configured" }, 503);
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in" }, 401);

  const supabase = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: report, error } = await supabase.rpc("my_risk_profile");
  if (error) return json({ error: error.message }, 401);
  if (!report) return json({ error: "Take the risk assessment first" }, 404);

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content: JSON.stringify(report) }],
    });
    if (response.stop_reason === "refusal") return json({ error: "AI summary unavailable" }, 502);
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
    if (!text) return json({ error: "AI summary unavailable" }, 502);
    return json({ text, model: response.model, assessment_id: report.assessment?.id });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "AI is busy, try again shortly" }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `AI error ${e.status}` }, 502);
    throw e;
  }
}
