import { useEffect, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { useToast } from "../components/Toast";
import { agent, avatarUrl, listPages, type Page } from "../lib/data";
import { latestReport, loadInsights, monthUsage, type PageInsight, type Report, type Usage } from "../lib/insights";

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
const change = (now: number, prev: number) => (prev > 0 ? Math.round(((now - prev) / prev) * 100) : null);
const LABEL = { good: "Healthy", watch: "Keep an eye on it", bad: "Needs you" } as const;

export function Insights({ goPages }: { goPages: () => void }) {
  const toast = useToast();
  const [pages, setPages] = useState<Page[] | null>(null);
  const [data, setData] = useState<PageInsight[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    const p = await listPages().catch(() => [] as Page[]);
    setPages(p);
    const [d, r, u] = await Promise.all([loadInsights(p), latestReport(), monthUsage()]);
    setData(d); setReport(r); setUsage(u);
  }
  useEffect(() => { load(); }, []);

  async function refresh() {
    setRefreshing(true);
    try { await agent("refresh_insights"); await load(); toast("Insights updated"); }
    catch (e) { toast((e as Error).message); }
    finally { setRefreshing(false); }
  }

  if (pages && !pages.length) {
    return <div className="screen"><h1 className="h1">Insights</h1><div className="empty rise"><div className="empty-icon"><Icon name="insights" /></div><p className="sub">Add a page and post for a few days to see how it does.</p><button className="btn btn-primary" onClick={goPages}>Go to Pages</button></div></div>;
  }

  return (
    <div className="screen">
      <div className="spread">
        <h1 className="h1">Insights</h1>
        <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={refresh} disabled={refreshing}>{refreshing ? <span className="spinner" /> : <Icon name="insights" />}{refreshing ? "Updating…" : "Refresh"}</button>
      </div>
      <p className="sub">This week, per page. Numbers come from Instagram once a day.</p>

      {!data ? (
        <div className="stack" style={{ marginTop: 20 }}>{[0, 1].map((i) => <div key={i} className="card" style={{ height: 220 }}><div className="shimmer" /></div>)}</div>
      ) : (
        <div className="stack rise" style={{ marginTop: 20, gap: 14 }}>
          {data.map((d) => {
            const pct = change(d.reach, d.prevReach);
            return (
              <article className="card" key={d.page.id}>
                <div className="card-body stack" style={{ gap: 14 }}>
                  <div className="row">
                    <Avatar src={avatarUrl(d.page.avatar_path)} name={d.page.name} size={36} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{d.page.name}</div>
                      <div className="row muted" style={{ gap: 6, fontSize: 13 }}><span className={`mark ${d.health}`} />{LABEL[d.health]}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div className="mono" style={{ fontSize: 22 }}>{compact(d.reach)}</div>
                      <div className="hint">reach{pct != null && <> · <span className="mono">{pct > 0 ? "+" : ""}{pct}%</span></>}</div>
                    </div>
                  </div>
                  {d.health !== "good" && <div className="hint" style={{ color: "var(--ink-2)" }}>{d.reasons.join(" · ")}</div>}

                  <div className="field" style={{ gap: 6 }}>
                    <div className="spread"><span className="label">Copied vs original (30 days)</span><span className="mono muted">{Math.round(d.copiedShare * 100)}% copied</span></div>
                    <div className="meter"><i style={{ width: `${Math.min(100, d.copiedShare * 100)}%` }} /><b title="Half: the limit" /></div>
                  </div>

                  {(d.best || d.worst) ? (
                    <div className="grid2">
                      {[["Best", d.best], ["Worst", d.worst]].map(([label, s]) => s && typeof s !== "string" ? (
                        <div key={label as string} className="stack" style={{ gap: 6 }}>
                          <div className="thumb">{s.image_url && <img src={s.image_url} alt="" loading="lazy" />}<span className="badge">{label as string} · {compact(s.reach)}</span></div>
                          <div className="hint" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{s.quote}</div>
                        </div>
                      ) : null)}
                    </div>
                  ) : <p className="hint">{d.account ? "No posted results this week yet." : "Connect Instagram to see results."}</p>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <section className="section">
        <div className="h2" style={{ marginBottom: 10 }}>Weekly report</div>
        {report?.body?.best ? (
          <div className="list rise">
            {[["Best", report.body.best], ["Worst", report.body.worst], ["What's changing", report.body.changing]].map(([k, v]) => (
              <div className="quote-row" key={k}><span className="label">{k}</span><span>{v}</span></div>
            ))}
          </div>
        ) : <p className="sub">Arrives every Sunday morning.</p>}
      </section>

      <section className="section">
        <div className="h2" style={{ marginBottom: 10 }}>Cost this month</div>
        {usage && (
          <div className="list rise">
            <div className="list-item"><span style={{ flex: 1 }}>Gemini (your free key)</span><span className="mono">{usage.gemini_calls} calls · $0</span></div>
            <div className="list-item"><span style={{ flex: 1 }}>Claude Haiku (backup)</span><span className="mono">${usage.claude_usd.toFixed(2)}</span></div>
            <div className="list-item"><span style={{ flex: 1 }}>Gemini images</span><span className="mono">{usage.images} · ~${usage.images_usd.toFixed(2)}</span></div>
            <div className="list-item"><span style={{ flex: 1 }}>Instagram API</span><span className="mono">{usage.ig_calls} calls · free</span></div>
          </div>
        )}
      </section>
    </div>
  );
}
