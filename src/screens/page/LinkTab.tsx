import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { getLink, linkStats, saveLink, type LinkPage, type Page } from "../../lib/data";
import { copyText } from "../../lib/share";

const slugOf = (h: string) => h.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

// Link page for this Instagram page (put it in the bio). Counts visits and clicks per button.
export function LinkTab({ page }: { page: Page }) {
  const toast = useToast();
  const [link, setLink] = useState<LinkPage | null>(null);
  const [f, setF] = useState({ slug: slugOf(page.handle || page.name), title: page.name, bio: "", buttons: [{ label: "Join the Forge community", url: "https://whop.com/" }] });
  const [stats, setStats] = useState<{ visits: number; clicks: Record<number, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    getLink(page.id).then((l) => {
      if (!l) return;
      setLink(l); setF({ slug: l.slug, title: l.title, bio: l.bio, buttons: l.buttons.length ? l.buttons : f.buttons });
      linkStats(l.id).then(setStats);
    });
  }, [page.id]);

  const url = `${location.origin}/l/${f.slug}`;
  const setButton = (i: number, k: "label" | "url", v: string) => setF((s) => ({ ...s, buttons: s.buttons.map((b, j) => (j === i ? { ...b, [k]: v } : b)) }));

  async function save() {
    setBusy(true); setErr("");
    try {
      const buttons = f.buttons.map((b) => ({ label: b.label.trim(), url: b.url.trim() })).filter((b) => b.label && /^https:\/\//.test(b.url));
      const saved = await saveLink(page.id, { ...f, buttons }, link?.id);
      setLink(saved); toast("Link page saved");
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="stack rise" style={{ marginTop: 20, gap: 16 }}>
      {link && (
        <div className="list">
          <div className="list-item">
            <span className="mono" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13.5 }}>{url.replace(/^https?:\/\//, "")}</span>
            <button className="btn btn-secondary btn-sm" onClick={async () => { await copyText(url); toast("Link copied. Paste it in your bio"); }}><Icon name="copy" />Copy</button>
          </div>
          {stats && (
            <div className="list-item" style={{ flexWrap: "wrap", gap: 18 }}>
              <span><span className="mono">{stats.visits}</span> <span className="muted">visits</span></span>
              {f.buttons.map((b, i) => <span key={i}><span className="mono">{stats.clicks[i] || 0}</span> <span className="muted">{b.label || `Button ${i + 1}`}</span></span>)}
              <span className="hint" style={{ width: "100%" }}>Last 30 days</span>
            </div>
          )}
        </div>
      )}
      <div className="form-group">
        <div className="field"><label className="label" htmlFor="ls">Link name</label><input id="ls" className="input mono" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} maxLength={40} autoCapitalize="none" /></div>
        <div className="field"><label className="label" htmlFor="lt">Title</label><input id="lt" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={80} /></div>
        <div className="field"><label className="label" htmlFor="lb">Short bio</label><textarea id="lb" className="textarea" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} maxLength={300} style={{ minHeight: 70 }} /></div>
      </div>
      <div className="form-group">
        <div className="h2" style={{ fontSize: 15 }}>Buttons</div>
        {f.buttons.map((b, i) => (
          <div className="stack" key={i} style={{ gap: 8 }}>
            <div className="row"><input className="input" placeholder="Label" value={b.label} onChange={(e) => setButton(i, "label", e.target.value)} maxLength={60} />
              {f.buttons.length > 1 && <button className="icon-btn" aria-label="Remove button" onClick={() => setF({ ...f, buttons: f.buttons.filter((_, j) => j !== i) })}><Icon name="close" /></button>}</div>
            <input className="input mono" placeholder="https://" value={b.url} onChange={(e) => setButton(i, "url", e.target.value)} inputMode="url" autoCapitalize="none" />
          </div>
        ))}
        {f.buttons.length < 6 && <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setF({ ...f, buttons: [...f.buttons, { label: "", url: "https://" }] })}><Icon name="plus" />Add a button</button>}
        <p className="hint">Tip: use your Whop affiliate link for this page so Whop counts its sign-ups.</p>
      </div>
      {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || f.slug.length < 3} onClick={save}>{busy && <span className="spinner" />}{link ? "Save link page" : "Create link page"}</button>
    </div>
  );
}
