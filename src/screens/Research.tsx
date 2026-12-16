import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { useToast } from "../components/Toast";
import { agent, listPages, listQuotes, listReferences, listTemplates, listTrends, pageNotes, skipQuote, topRefPosts, type Page, type Quote, type RefPost, type Trend } from "../lib/data";

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));

export function Research({ goPages, goToday }: { goPages: () => void; goToday: () => void }) {
  const toast = useToast();
  const [pages, setPages] = useState<Page[] | null>(null);
  const [pageId, setPageId] = useState<string | null>(null);
  const [posts, setPosts] = useState<RefPost[] | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [trends, setTrends] = useState<Trend[]>([]);
  const [shapes, setShapes] = useState<{ pattern: string; why: string | null }[]>([]);
  const [refCount, setRefCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => { listPages().then((p) => { setPages(p); setPageId((cur) => cur || p[0]?.id || null); }).catch(() => setPages([])); }, []);

  async function load(id: string) {
    setPosts(null); setProblem("");
    const refs = await listReferences(id).catch(() => []);
    setRefCount(refs.length);
    const names = refs.map((r) => r.username);
    const [p, q, n, t, sh] = await Promise.all([topRefPosts(names), listQuotes(id), pageNotes(id), listTrends(id), listTemplates()]);
    setPosts(p); setQuotes(q); setNotes(n); setTrends(t); setShapes(sh);
  }
  useEffect(() => { if (pageId) load(pageId); }, [pageId]);

  async function refresh() {
    if (!pageId) return;
    setRefreshing(true); setProblem("");
    try {
      const r = await agent<{ ok: boolean; reason?: string }>("research_page", { page_id: pageId });
      if (!r.ok) setProblem(r.reason === "needs_instagram" ? "needs_instagram" : "no_references");
      else { toast("Research updated"); await load(pageId); }
    } catch (e) { toast((e as Error).message); }
    finally { setRefreshing(false); }
  }

  async function run(id: string, action: string, body: Record<string, unknown>, done: string) {
    setBusyId(id);
    try { await agent(action, body); toast(done); goToday(); }
    catch (e) { toast((e as Error).message); }
    finally { setBusyId(null); }
  }

  if (pages && !pages.length) {
    return (
      <div className="screen">
        <h1 className="h1">Research</h1>
        <div className="empty rise"><div className="empty-icon"><Icon name="research" /></div><p className="sub">Add a page first, then its reference accounts.</p><button className="btn btn-primary" onClick={goPages}>Go to Pages</button></div>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="spread">
        <h1 className="h1">Research</h1>
        <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={refresh} disabled={refreshing || !pageId}>{refreshing ? <span className="spinner" /> : <Icon name="research" />}{refreshing ? "Studying…" : "Refresh"}</button>
      </div>
      <div className="chips" style={{ marginTop: 10 }}>
        {(pages || []).map((p) => <button key={p.id} className={p.id === pageId ? "on" : ""} onClick={() => setPageId(p.id)}>{p.name}</button>)}
      </div>

      {problem === "needs_instagram" && <Notice text="Connect an Instagram account first. Research uses Instagram's official API through your own account." action="Pages → Connect" onClick={goPages} />}
      {(problem === "no_references" || (posts && refCount === 0)) && <Notice text="This page has no reference accounts yet." action="Add references" onClick={goPages} />}

      {trends.length > 0 && (
        <section className="section">
          <div className="h2" style={{ marginBottom: 10 }}>Trend alert</div>
          <div className="list rise">
            {trends.map((t) => (
              <div className="quote-row" key={t.id}>
                <div className="spread"><span style={{ fontWeight: 600 }}>{t.topic}</span><span className="muted" style={{ fontSize: 13 }}><span className="mono">{t.accounts}</span> accounts</span></div>
                {t.note && <span className="hint">{t.note}</span>}
                <button className="btn btn-secondary btn-sm" style={{ alignSelf: "flex-start" }} disabled={busyId === t.id || !pageId}
                  onClick={() => run(t.id, "write_like", { page_id: pageId, text: `A post about: ${t.topic}` }, "Your new card is on Today")}>
                  {busyId === t.id ? <span className="spinner" /> : <Icon name="sparkle" />}Write on this
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {notes.length > 0 && (
        <section className="section">
          <div className="h2" style={{ marginBottom: 10 }}>What's working</div>
          <div className="list rise">{notes.map((n, i) => <div className="list-item" key={i} style={{ alignItems: "flex-start" }}><span className="mono muted">{i + 1}</span><span>{n}</span></div>)}</div>
        </section>
      )}

      <section className="section">
        <div className="h2" style={{ marginBottom: 10 }}>Top posts</div>
        {!posts ? (
          <div className="grid2">{[0, 1, 2, 3].map((i) => <div key={i} className="thumb"><div className="shimmer" /></div>)}</div>
        ) : posts.length === 0 ? (
          <p className="sub">Nothing studied yet. Tap Refresh.</p>
        ) : (
          <div className="grid2 rise">
            {posts.map((p) => (
              <div key={p.ig_media_id} className="stack" style={{ gap: 8 }}>
                <a className="thumb" href={p.permalink || undefined} target="_blank" rel="noreferrer">
                  {p.media_url && <img src={p.media_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                  <span className="badge">{Number(p.score).toFixed(1)}× usual</span>
                </a>
                <div className="muted" style={{ fontSize: 12.5 }}>@{p.username} · <span className="mono">{compact(p.likes)}</span> likes · <span className="mono">{compact(p.comments)}</span></div>
                <button className="btn btn-secondary btn-sm" disabled={busyId === p.ig_media_id || !pageId}
                  onClick={() => run(p.ig_media_id, "write_like", { page_id: pageId, text: p.quote || p.caption || "" }, "Your new card is on Today")}>
                  {busyId === p.ig_media_id ? <span className="spinner" /> : <Icon name="sparkle" />}Write one like this
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {shapes.length > 0 && (
        <section className="section">
          <div className="h2" style={{ marginBottom: 4 }}>Proven across the community</div>
          <p className="hint" style={{ marginBottom: 10 }}>Line shapes that did best for Forge members this week. No names, no copied words.</p>
          <div className="list rise">{shapes.map((t, i) => <div className="quote-row" key={i}><span className="mono">{t.pattern}</span>{t.why && <span className="hint">{t.why}</span>}</div>)}</div>
        </section>
      )}

      <section className="section">
        <div className="spread" style={{ marginBottom: 10 }}><div className="h2">Quote bank</div><span className="muted mono" style={{ fontSize: 13 }}>{quotes.length}</span></div>
        {quotes.length === 0 ? <p className="sub">Quotes the agent reads from top posts land here, with their author.</p> : (
          <div className="list rise">
            {quotes.map((q) => (
              <div className="quote-row" key={q.id}>
                <div className="quote-text">{q.text}</div>
                <div className="spread">
                  <span className="muted" style={{ fontSize: 13 }}>— {q.author}</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn btn-ghost btn-sm" onClick={async () => { await skipQuote(q.id); setQuotes((l) => l.filter((x) => x.id !== q.id)); }}>Skip</button>
                    <button className="btn btn-primary btn-sm" disabled={busyId === q.id} onClick={() => run(q.id, "use_quote", { quote_id: q.id }, "Added to Today")}>
                      {busyId === q.id && <span className="spinner" />}Use this quote
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Notice({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="list" style={{ marginTop: 16, animation: "rise .4s var(--ease) both" }}>
      <div className="list-item"><span className="mark watch" /><span style={{ flex: 1 }}>{text}</span><button className="btn btn-secondary btn-sm" onClick={onClick}>{action}</button></div>
    </div>
  );
}
