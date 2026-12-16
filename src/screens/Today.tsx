import { useEffect, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { avatarUrl, createPost, deletePost, listPages, listPosts, renderPost, today, updatePost, type Page, type Post } from "../lib/data";
import { canMakeReel, makeReel } from "../lib/reel";
import { copyText, fetchBlob, saveFile, slug } from "../lib/share";

export function Today({ goPages }: { goPages: () => void }) {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [err, setErr] = useState("");
  const [composeFor, setComposeFor] = useState<Page | null>(null);
  const [editing, setEditing] = useState<Post | null>(null);
  const [rendering, setRendering] = useState<Record<string, boolean>>({});
  const toast = useToast();

  async function load() {
    setErr("");
    try { const [pg, ps] = await Promise.all([listPages(), listPosts(today())]); setPages(pg); setPosts(ps); }
    catch (e) { setErr((e as Error).message); setPages([]); }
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
    if (patch.quote !== post.quote || patch.author !== post.author) draw(next);
    else toast("Saved");
  }

  async function remove(post: Post) {
    if (!confirm("Delete this post?")) return;
    await deletePost(post.id);
    setPosts((l) => l.filter((p) => p.id !== post.id));
    setEditing(null);
  }

  const ready = posts.filter((p) => p.image_url).length;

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
      <h1 className="h1">Today</h1>
      <p className="sub"><span className="mono">{ready}</span> {ready === 1 ? "post" : "posts"} ready</p>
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
                <PostCard key={post.id} page={page} post={post} busy={!!rendering[post.id]} onEdit={() => setEditing(post)} onRetry={() => draw(post)} />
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

      <Sheet open={!!composeFor} onClose={() => setComposeFor(null)} title={composeFor ? `New card · ${composeFor.name}` : ""}>
        {composeFor && <PostForm submitLabel="Make card" onSubmit={(q, a) => make(composeFor, q, a)} />}
      </Sheet>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Edit text">
        {editing && (
          <PostForm
            initial={editing}
            withCaption
            submitLabel="Save"
            onSubmit={(quote, author, caption) => saveEdit(editing, { quote, author, caption: caption ?? editing.caption })}
            onDelete={() => remove(editing)}
          />
        )}
      </Sheet>
    </div>
  );
}

function PostCard({ page, post, busy, onEdit, onRetry }: { page: Page; post: Post; busy: boolean; onEdit: () => void; onRetry: () => void }) {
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
    try { await saveFile(await fetchBlob(post.image_url), `${name}.png`); }
    catch (e) { toast((e as Error).message); }
    finally { setSaving(false); }
  }
  async function buildReel() {
    if (!post.image_url) return;
    setReelP(0);
    try { setReel(await makeReel(post.image_url, setReelP)); toast("Reel ready"); }
    catch (e) { toast((e as Error).message); }
    finally { setReelP(null); }
  }

  return (
    <article className="card">
      <div className="shot">
        {post.image_url && <img src={post.image_url} alt={post.quote} className={loaded && !busy ? "loaded" : ""} onLoad={() => setLoaded(true)} />}
        {(busy || !post.image_url || !loaded) && (
          <div className="shimmer">
            {busy || post.image_url ? "Drawing your card…" : <button className="btn btn-secondary btn-sm" onClick={onRetry}>Draw card</button>}
          </div>
        )}
      </div>
      <div className="card-body stack">
        <div className="spread">
          <span className="chip"><span className="dot" />Ready</span>
          {post.author ? <span className="muted" style={{ fontSize: 13 }}>Credited · {post.author}</span> : <span className="muted" style={{ fontSize: 13 }}>Original</span>}
        </div>
        {post.caption && <p className="caption">{post.caption}</p>}
        <div className="actions">
          <button className="btn btn-primary" onClick={download} disabled={!post.image_url || busy || saving}>{saving ? <span className="spinner" /> : <Icon name="download" />}Download</button>
          <button className="btn btn-secondary" onClick={async () => { await copyText(post.caption); toast("Caption copied"); }}><Icon name="copy" />Caption</button>
          <button className="btn btn-secondary" onClick={onEdit}><Icon name="edit" />Edit</button>
        </div>
      </div>
      {canMakeReel() && (
        <div className="reel-row">
          <Icon name="film" size={22} />
          <div className="grow">
            <div style={{ fontWeight: 500, fontSize: 14 }}>Reel · post by hand</div>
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

function PostForm({ initial, withCaption, submitLabel, onSubmit, onDelete }: {
  initial?: Post; withCaption?: boolean; submitLabel: string;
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
