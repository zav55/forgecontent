import { useEffect, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { agent, avatarUrl, createPost, deletePost, getSettings, listIgAccounts, listPages, listPosts, listReferences, markPosted, renderPost, today, unapprove, updatePost, uploadReel, type Page, type Post } from "../lib/data";
import { startConnect } from "./page/Connect";
import { Week } from "./today/Week";
import { pageHealth } from "../lib/insights";
import { SetupSteps } from "./today/SetupSteps";
import { canMakeReel, makeReel } from "../lib/reel";
import { copyText, fetchBlob, saveFile, slug } from "../lib/share";

export function Today({ goPages, openSettings, goInsights }: { goPages: () => void; openSettings: () => void; goInsights?: () => void }) {
  const [view, setView] = useState<"today" | "week">("today");
  const [alerts, setAlerts] = useState<string[]>([]);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [err, setErr] = useState("");
  const [composeFor, setComposeFor] = useState<Page | null>(null);
  const [editing, setEditing] = useState<Post | null>(null);
  const [rendering, setRendering] = useState<Record<string, boolean>>({});
  const [making, setMaking] = useState(false);
  const [setup, setSetup] = useState<{ key: boolean; refs: number; ig: boolean }>({ key: true, refs: 5, ig: true });
  const [approving, setApproving] = useState(false);
  const toast = useToast();

  async function load() {
    setErr("");
    try {
      const [pg, ps, st, refs, ig] = await Promise.all([listPages(), listPosts(today()), getSettings(), listReferences(), listIgAccounts()]);
      setPages(pg); setPosts(ps); setSetup({ key: !!st?.gemini_key_hint, refs: refs.length, ig: ig.length > 0 });
      // Safety guard: alert on a sudden reach drop or a page Instagram signed out.
      pageHealth(pg).then((h) => setAlerts(pg.filter((p) => h[p.id]?.health === "bad").map((p) => `${p.name}: ${h[p.id].reasons[0]}`))).catch(() => null);
    }
    catch (e) { setErr((e as Error).message); setPages([]); }
  }

  async function makeAll() {
    setMaking(true);
    try {
      const r = await agent<{ made: number }>("make_today");
      await load();
      toast(r.made ? `${r.made} new ${r.made === 1 ? "post" : "posts"} ready` : "Today's posts are already made");
    } catch (e) { toast((e as Error).message); }
    finally { setMaking(false); }
  }

  async function approveIds(ids: string[], all = false) {
    setApproving(true);
    try {
      const res = await agent<{ id: string; status: Post["status"]; scheduled_at: string | null }[]>(all ? "approve_all" : "approve", all ? {} : { post_ids: ids });
      const by = new Map(res.map((r) => [r.id, r]));
      setPosts((l) => l.map((p) => (by.has(p.id) ? { ...p, ...by.get(p.id)! } : p)));
      const sched = res.filter((r) => r.status === "scheduled").length, hand = res.length - sched;
      toast(sched && hand ? `${sched} scheduled · ${hand} to post by hand` : sched ? `${sched} scheduled` : `${hand} to post by hand`);
    } catch (e) { toast((e as Error).message); }
    finally { setApproving(false); }
  }

  function patchPost(id: string, patch: Partial<Post>) {
    setPosts((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  async function replace(post: Post) {
    setRendering((r) => ({ ...r, [post.id]: true }));
    try {
      const r = await agent<{ post: Post }>("new_one", { post_id: post.id });
      setPosts((l) => l.map((p) => (p.id === post.id ? r.post : p)));
    } catch (e) { toast((e as Error).message); }
    finally { setRendering((r) => ({ ...r, [post.id]: false })); }
  }
  useEffect(() => { load(); }, []);

  async function draw(post: Post) {
    setRendering((r) => ({ ...r, [post.id]: true }));
    try {
      const image_url = await renderPost(post.id);
      setPosts((l) => l.map((p) => (p.id === post.id ? { ...p, image_url } : p)));
    } catch (e) { toast((e as Error).message); }
    finally { setRendering((r) => ({ ...r, [post.id]: false })); }
  }

  async function make(page: Page, quote: string, author: string | null) {
    const post = await createPost(page.id, quote, author);
    setPosts((l) => [...l, post]);
    setComposeFor(null);
    draw(post);
  }

  async function saveEdit(post: Post, patch: Pick<Post, "quote" | "author" | "caption">) {
    const next = await updatePost(post.id, patch);
    setPosts((l) => l.map((p) => (p.id === post.id ? { ...next, image_url: p.image_url } : p)));
    setEditing(null);
    if (post.kind === "card" && (patch.quote !== post.quote || patch.author !== post.author)) draw(next);
    else toast("Saved");
  }

  async function remove(post: Post) {
    if (!confirm("Delete this post?")) return;
    await deletePost(post.id);
    setPosts((l) => l.filter((p) => p.id !== post.id));
    setEditing(null);
  }

  const ready = posts.filter((p) => p.image_url).length;
  const needYou = posts.filter((p) => p.image_url && p.status === "ready");

  if (!pages) {
    return (
      <div className="screen">
        <h1 className="h1">Today</h1>
        <div className="card" style={{ marginTop: 20 }}><div className="shot"><div className="shimmer" /></div></div>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="spread">
        <h1 className="h1">Today</h1>
        {pages.length > 0 && (
          <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={makeAll} disabled={making}>
            {making ? <span className="spinner" /> : <Icon name="sparkle" />}{making ? "Writing…" : "Make my posts"}
          </button>
        )}
      </div>
      <p className="sub"><span className="mono">{ready}</span> {ready === 1 ? "post" : "posts"} ready · <span className="mono">{needYou.length}</span> need you</p>
      {pages.length > 0 && (
        <div className="seg" style={{ marginTop: 14 }} role="tablist">
          <button role="tab" aria-selected={view === "today"} className={view === "today" ? "on" : ""} onClick={() => setView("today")}>Today</button>
          <button role="tab" aria-selected={view === "week"} className={view === "week" ? "on" : ""} onClick={() => setView("week")}>Next week</button>
        </div>
      )}
      {alerts.map((a) => (
        <div className="banner" key={a}><span className="mark bad" /><span style={{ flex: 1, fontSize: 14 }}>{a}</span>{goInsights && <button className="btn btn-ghost btn-sm" onClick={goInsights}>See why</button>}</div>
      ))}
      {view === "week" && <Week pages={pages} />}
      {view === "today" && <>
      {needYou.length > 1 && (
        <button className="btn btn-primary btn-block" style={{ marginTop: 14, animation: "pop .35s var(--spring) both" }} disabled={approving} onClick={() => approveIds([], true)}>
          {approving ? <span className="spinner" /> : <Icon name="check" />}Approve all {needYou.length}
        </button>
      )}
      {making && <p className="hint" style={{ marginTop: 6 }}>The agent is writing and drawing your posts. This takes about a minute.</p>}
      {pages.length > 0 && <SetupSteps hasKey={setup.key} refs={setup.refs} posts={posts.length} openSettings={openSettings} goPages={goPages} makeAll={makeAll}
        extra={[{ done: setup.ig, label: "Connect Instagram", action: "Connect", onClick: () => startConnect(null).catch((e) => toast(e.message)) }]} />}
      {err && <p className="sub" style={{ marginTop: 12 }}>{err} <button className="btn btn-ghost btn-sm" onClick={load}>Try again</button></p>}

      {pages.length === 0 && !err && (
        <div className="empty rise">
          <div className="empty-icon"><Icon name="pages" /></div>
          <div className="h2">Add your first page</div>
          <p className="sub" style={{ maxWidth: 320 }}>Set up a page once: its name, handle and picture. Then type a quote here and get the card and the reel.</p>
          <button className="btn btn-primary" onClick={goPages}><Icon name="plus" />Add a page</button>
        </div>
      )}

      {pages.map((page) => {
        const mine = posts.filter((p) => p.page_id === page.id);
        return (
          <section className="section" key={page.id}>
            <div className="section-head">
              <Avatar src={avatarUrl(page.avatar_path)} name={page.name} size={32} />
              <div style={{ minWidth: 0 }}>
                <div className="h2" style={{ fontSize: 15.5 }}>{page.name}</div>
                <div className="muted" style={{ fontSize: 13 }}>{page.handle}</div>
              </div>
              <button className="btn btn-secondary btn-sm" style={{ marginLeft: "auto" }} onClick={() => setComposeFor(page)}><Icon name="plus" />New card</button>
            </div>
            <div className="stack rise">
              {mine.map((post) => (
                <PostCard key={post.id} page={page} post={post} busy={!!rendering[post.id]} onEdit={() => setEditing(post)} onRetry={() => draw(post)} onNew={() => replace(post)}
                  onApprove={() => approveIds([post.id])} onPatch={(patch) => patchPost(post.id, patch)} approving={approving} />
              ))}
              {mine.length === 0 && (
                <button className="list list-item" onClick={() => setComposeFor(page)} style={{ color: "var(--ink-2)" }}>
                  <Icon name="type" size={20} />Type a quote to make today's card
                  <span className="chev"><Icon name="chev" size={18} /></span>
                </button>
              )}
            </div>
          </section>
        );
      })}

      </>}
      <Sheet open={!!composeFor} onClose={() => setComposeFor(null)} title={composeFor ? `New card · ${composeFor.name}` : ""}>
        {composeFor && <Compose onCard={(q, a) => make(composeFor, q, a)} onCarousel={async (topic) => {
          const r = await agent<{ post: Post }>("make_carousel", { page_id: composeFor.id, topic });
          setPosts((l) => [...l, r.post]); setComposeFor(null); toast("Carousel ready");
        }} />}
      </Sheet>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Edit text">
        {editing && (
          <PostForm
            initial={editing}
            withCaption
            captionOnly={editing.kind !== "card"}
            submitLabel="Save"
            onSubmit={(quote, author, caption) => saveEdit(editing, { quote, author, caption: caption ?? editing.caption })}
            onDelete={() => remove(editing)}
          />
        )}
      </Sheet>
    </div>
  );
}

const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const STATUS: Record<Post["status"], string> = { ready: "Ready", scheduled: "Scheduled", publishing: "Posting…", posted: "Posted", by_hand: "Post by hand", failed: "Didn't post" };

function PostCard({ page, post, busy, onEdit, onRetry, onNew, onApprove, onPatch, approving }: {
  page: Page; post: Post; busy: boolean; onEdit: () => void; onRetry: () => void; onNew: () => void;
  onApprove: () => void; onPatch: (p: Partial<Post>) => void; approving: boolean;
}) {
  const toast = useToast();
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reel, setReel] = useState<{ blob: Blob; ext: string } | null>(null);
  const [reelP, setReelP] = useState<number | null>(null);
  const name = `${slug(page.name)}-${post.for_date}`;
  useEffect(() => { setLoaded(false); setReel(null); }, [post.image_url]);

  async function download() {
    if (!post.image_url) return;
    setSaving(true);
    try {
      if (post.kind === "carousel" && post.slide_urls?.length) {
        const blobs = await Promise.all(post.slide_urls.map(fetchBlob));
        const files = blobs.map((b, i) => new File([b], `${name}-${i + 1}.png`, { type: b.type }));
        if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files })) await navigator.share({ files }).catch(() => null);
        else for (const f of files) await saveFile(f, f.name);
      } else await saveFile(await fetchBlob(post.image_url), `${name}.png`);
    }
    catch (e) { toast((e as Error).message); }
    finally { setSaving(false); }
  }
  async function buildReel() {
    if (!post.image_url) return;
    setReelP(0);
    try {
      const r = await makeReel(post.image_url, setReelP);
      setReel(r);
      // Auto-reels pages: an approved post's mp4 reel is uploaded and goes out 30 minutes after the image.
      if (page.reels_mode === "auto" && post.status === "scheduled" && r.ext === "mp4") {
        await uploadReel(post.id, r.blob);
        onPatch({ reel_status: "scheduled" });
        toast("Reel scheduled");
      } else toast("Reel ready");
    }
    catch (e) { toast((e as Error).message); }
    finally { setReelP(null); }
  }
  async function act(fn: () => Promise<void>, patch: Partial<Post>, done: string) {
    try { await fn(); onPatch(patch); toast(done); } catch (e) { toast((e as Error).message); }
  }

  return (
    <article className="card">
      {post.kind === "carousel" && post.slide_urls?.length ? (
        <div className="slides">{post.slide_urls.map((u, i) => <img key={u} src={u} alt={post.slides?.[i] || ""} loading={i ? "lazy" : "eager"} />)}</div>
      ) : <div className="shot">
        {post.image_url && <img src={post.image_url} alt={post.quote} className={loaded && !busy ? "loaded" : ""} onLoad={() => setLoaded(true)} />}
        {(busy || !post.image_url || !loaded) && (
          <div className="shimmer">
            {busy || post.image_url || post.kind === "gemini" ? "Drawing your card…" : <button className="btn btn-secondary btn-sm" onClick={onRetry}>Draw card</button>}
          </div>
        )}
      </div>}
      <div className="card-body stack">
        <div className="spread">
          <span className={`chip${post.status === "posted" ? " solid" : ""}`}><span className="dot" />{STATUS[post.status]}{post.status === "scheduled" ? ` · ${timeOf(post.scheduled_at)}` : ""}</span>
          <span className="muted" style={{ fontSize: 13 }}>{post.pin ? "Pin this post · " : ""}{post.kind === "gemini" ? "Gemini image" : post.kind === "carousel" ? `Carousel · ${post.slide_urls?.length || 0} slides` : post.author ? `Credited · ${post.author}` : "Original"}{post.made_by === "agent" ? " · by the agent" : ""}</span>
        </div>
        {post.caption && <p className="caption">{post.caption}</p>}
        {post.status === "failed" && post.post_error && <p className="hint" style={{ color: "var(--ink)" }}>{post.post_error}</p>}
        {post.status === "ready" && (
          <button className="btn btn-primary btn-block" disabled={!post.image_url || busy || approving} onClick={onApprove}><Icon name="check" />Approve</button>
        )}
        {(post.status === "by_hand" || post.status === "failed") && (
          <div className="row">
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => act(() => markPosted(post.id), { status: "posted" }, "Marked as posted")}><Icon name="check" />Mark as posted</button>
            <button className="btn btn-ghost btn-sm" onClick={() => act(() => unapprove(post.id), { status: "ready", scheduled_at: null }, "Back to ready")}>Undo</button>
          </div>
        )}
        {post.status === "scheduled" && (
          <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => act(() => unapprove(post.id), { status: "ready", scheduled_at: null }, "Approval taken back")}>Take approval back</button>
        )}
        {post.status === "posted" && post.permalink && <a className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} href={post.permalink} target="_blank" rel="noreferrer">View on Instagram<Icon name="chev" /></a>}
        <div className="acts">
          <button className="act" onClick={download} disabled={!post.image_url || busy || saving}>{saving ? <span className="spinner" /> : <Icon name="download" />}Download</button>
          <button className="act" onClick={async () => { await copyText(post.caption); toast("Caption copied"); }}><Icon name="copy" />Caption</button>
          <button className="act" onClick={onEdit} disabled={busy}><Icon name="edit" />Edit</button>
          <button className="act" onClick={onNew} disabled={busy || post.status !== "ready" || post.kind === "carousel"}><Icon name="sparkle" />New one</button>
        </div>
      </div>
      {canMakeReel() && (
        <div className="reel-row">
          <Icon name="film" size={22} />
          <div className="grow">
            <div style={{ fontWeight: 500, fontSize: 14 }}>
              {post.reel_status === "posted" ? "Reel · posted" : post.reel_status === "scheduled" || post.reel_status === "processing" ? "Reel · scheduled" : page.reels_mode === "auto" && post.status === "scheduled" ? "Reel · auto (silent)" : "Reel · post by hand"}
            </div>
            {reelP !== null
              ? <div className="progress"><i style={{ width: `${Math.round(reelP * 100)}%` }} /></div>
              : <div className="muted" style={{ fontSize: 12.5 }}>Add a sound in Instagram</div>}
          </div>
          {reel
            ? <button className="btn btn-primary btn-sm" onClick={() => saveFile(reel.blob, `${name}-reel.${reel.ext}`)}><Icon name="download" />Save</button>
            : <button className="btn btn-secondary btn-sm" disabled={!post.image_url || busy || reelP !== null} onClick={buildReel}>{reelP !== null ? <span className="spinner" /> : <Icon name="download" />}{reelP !== null ? "Making…" : "Download reel"}</button>}
        </div>
      )}
    </article>
  );
}

function PostForm({ initial, withCaption, captionOnly, submitLabel, onSubmit, onDelete }: {
  initial?: Post; withCaption?: boolean; captionOnly?: boolean; submitLabel: string;
  onSubmit: (quote: string, author: string | null, caption?: string) => Promise<void>; onDelete?: () => void;
}) {
  const [quote, setQuote] = useState(initial?.quote || "");
  const [copied, setCopied] = useState(!!initial?.author);
  const [author, setAuthor] = useState(initial?.author || "");
  const [caption, setCaption] = useState(initial?.caption || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ok = quote.trim().length > 0 && quote.length <= 600 && (!copied || author.trim().length > 0);

  async function submit() {
    setBusy(true); setErr("");
    try { await onSubmit(quote.trim(), copied ? author.trim() : null, withCaption ? caption : undefined); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {!captionOnly && <>
      <div className="field">
        <label className="label" htmlFor="q">Quote</label>
        <textarea id="q" className="textarea" placeholder="Type the line for the card…" value={quote} onChange={(e) => setQuote(e.target.value)} autoFocus={!initial} maxLength={600} />
      </div>
      <div className="seg" role="tablist">
        <button type="button" className={!copied ? "on" : ""} onClick={() => setCopied(false)}>My own line</button>
        <button type="button" className={copied ? "on" : ""} onClick={() => setCopied(true)}>Someone else's</button>
      </div>
      {copied && (
        <div className="field" style={{ animation: "rise .3s var(--ease) both" }}>
          <label className="label" htmlFor="a">Author</label>
          <input id="a" className="input" placeholder="Who said it" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={80} />
          <span className="hint">Shown as "— {author.trim() || "Author"}" in the bottom-right corner.</span>
        </div>
      )}
      </>}
      {withCaption && (
        <div className="field">
          <label className="label" htmlFor="c">Caption</label>
          <textarea id="c" className="textarea" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} />
        </div>
      )}
      {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
      <button className="btn btn-primary btn-block" disabled={!ok || busy} onClick={submit}>{busy && <span className="spinner" />}{submitLabel}</button>
      {onDelete && <button className="btn btn-danger btn-block" onClick={onDelete}><Icon name="trash" />Delete post</button>}
    </div>
  );
}

// New card: a typed quote, or a carousel ("5 lessons from …") the agent writes and draws.
function Compose({ onCard, onCarousel }: { onCard: (q: string, a: string | null) => Promise<void>; onCarousel: (topic: string) => Promise<void> }) {
  const [mode, setMode] = useState<"card" | "carousel">("card");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="seg">
        <button className={mode === "card" ? "on" : ""} onClick={() => setMode("card")}>Quote card</button>
        <button className={mode === "carousel" ? "on" : ""} onClick={() => setMode("carousel")}>Carousel</button>
      </div>
      {mode === "card" ? <PostForm submitLabel="Make card" onSubmit={onCard} /> : (
        <>
          <div className="field">
            <label className="label" htmlFor="ct">5 lessons from…</label>
            <input id="ct" className="input" placeholder="starting a business with no money" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} autoFocus />
            <span className="hint">A title slide and 5 lesson slides, in your card style.</span>
          </div>
          {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
          <button className="btn btn-primary btn-block" disabled={busy || !topic.trim()} onClick={async () => {
            setBusy(true); setErr("");
            try { await onCarousel(topic.trim()); } catch (e) { setErr((e as Error).message); setBusy(false); }
          }}>{busy && <span className="spinner" />}{busy ? "Writing and drawing…" : "Make carousel"}</button>
        </>
      )}
    </div>
  );
}
