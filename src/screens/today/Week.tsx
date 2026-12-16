import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { agent, listPostsBetween, type Page, type Post } from "../../lib/data";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const days = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i + 1); return d; });
const STATUS: Record<string, string> = { ready: "Ready", scheduled: "Scheduled", publishing: "Posting", posted: "Posted", by_hand: "By hand", failed: "Didn't post" };

// Plan the whole week: next 7 days, approve in one sitting.
export function Week({ pages }: { pages: Page[] }) {
  const toast = useToast();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [busy, setBusy] = useState<"plan" | "approve" | null>(null);
  const [day, setDay] = useState(iso(days()[0]));
  const ds = days();
  const load = () => listPostsBetween(iso(ds[0]), iso(ds[6])).then(setPosts).catch(() => setPosts([]));
  useEffect(() => { load(); }, []);

  async function plan() {
    setBusy("plan");
    try {
      await agent("plan_week");
      toast("Writing next week's posts. This takes a few minutes.");
      for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 15000)); await load(); }
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(null); }
  }
  async function approveWeek() {
    setBusy("approve");
    try { const r = await agent<unknown[]>("approve_week"); toast(`${r.length} posts approved`); await load(); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(null); }
  }

  const ready = (posts || []).filter((p) => p.status === "ready" && p.image_url).length;
  const onDay = (posts || []).filter((p) => p.for_date === day);
  const name = (id: string) => pages.find((p) => p.id === id)?.name || "";

  return (
    <div className="stack rise" style={{ marginTop: 18, gap: 16 }}>
      <div className="row">
        <button className="btn btn-secondary" style={{ flex: 1 }} disabled={!!busy} onClick={plan}>{busy === "plan" ? <span className="spinner" /> : <Icon name="sparkle" />}{busy === "plan" ? "Writing…" : "Plan next week"}</button>
        <button className="btn btn-primary" style={{ flex: 1 }} disabled={!!busy || !ready} onClick={approveWeek}>{busy === "approve" ? <span className="spinner" /> : <Icon name="check" />}Approve week{ready ? ` (${ready})` : ""}</button>
      </div>
      <div className="days">
        {ds.map((d) => {
          const k = iso(d), n = (posts || []).filter((p) => p.for_date === k).length;
          return (
            <button key={k} className={k === day ? "on" : ""} onClick={() => setDay(k)}>
              <span className="muted" style={{ fontSize: 11.5 }}>{d.toLocaleDateString([], { weekday: "short" })}</span>
              <span className="mono" style={{ fontSize: 17 }}>{d.getDate()}</span>
              <span className="dots">{Array.from({ length: Math.min(n, 3) }, (_, i) => <i key={i} />)}</span>
            </button>
          );
        })}
      </div>
      {!posts ? <div className="card" style={{ height: 120 }}><div className="shimmer" /></div> : onDay.length === 0 ? (
        <p className="sub">Nothing planned for this day yet. Tap “Plan next week”.</p>
      ) : (
        <div className="grid2">
          {onDay.map((p) => (
            <div key={p.id} className="stack" style={{ gap: 6 }}>
              <div className="thumb">{p.image_url && <img src={p.image_url} alt={p.quote} loading="lazy" />}<span className="badge">{STATUS[p.status]}</span></div>
              <div className="hint">{name(p.page_id)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
