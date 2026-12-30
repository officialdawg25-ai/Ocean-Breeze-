// Read-only status for Orion Ventures (Rigel). Counts and totals only: no names, contacts or content.
// Deployed with verify_jwt = false; it checks its own secret, ORION_STATUS_TOKEN (32+ characters).
import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

type Metric = { key: string; label: string; value: number; unit: string };
type Issue = { key: string; severity: "warning" | "critical"; title: string; detail: string };
// deno-lint-ignore no-explicit-any
type Narrow = (q: any) => any;

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json(405, { error: "method_not_allowed" });
  const token = Deno.env.get("ORION_STATUS_TOKEN") ?? "", url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (token.length < 32 || !url || !service) return json(503, { error: "not_configured" });
  if (!sameText(req.headers.get("Authorization") ?? "", `Bearer ${token}`)) return json(401, { error: "unauthorized" });

  const db = createClient(url, service, { auth: { persistSession: false } });
  const count = async (table: string, narrow: Narrow = (q) => q) => {
    const { count: n, error } = await narrow(db.from(table).select("*", { count: "exact", head: true }));
    if (error || n === null) throw new Error(`count_failed:${table}`);
    return n as number;
  };
  const issue = (when: number, key: string, severity: Issue["severity"], title: string, detail: string): Issue[] =>
    when ? [{ key, severity, title, detail }] : [];
  try {
    const [total, fresh, waiting] = await Promise.all([
      count("enquiries"),
      count("enquiries", (q) => q.eq("status", "new")),
      count("enquiries", (q) => q.eq("status", "new").lt("created_at", ago(2))),
    ]);
    const metrics: Metric[] = [
      { key: "enquiries_total", label: "Enquiries received", value: total, unit: "" },
      { key: "enquiries_new", label: "New enquiries", value: fresh, unit: "" },
    ];
    const issues = issue(waiting, "enquiries_waiting", "warning", "Enquiries waiting more than two days", `${waiting} enquiries are still new.`);
    return json(200, { generated_at: new Date().toISOString(), metrics, issues });
  } catch (error) {
    console.error("status_failed", (error as Error).message);
    return json(502, { error: "data_unavailable" });
  }
});
