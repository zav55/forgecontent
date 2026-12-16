import { useEffect, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { getSettings, listQueue, queueCounts, saveRules, setQueue, type QueueItem, type Rules, type Settings } from "../lib/data";
import { copyText } from "../lib/share";

const FORGEOS_URL = "https://getforgeos.online";
const TABS: { key: QueueItem["status"]; label: string }[] = [
  { key: "new", label: "To message" }, { key: "sent", label: "Sent" }, { key: "saved", label: "Saved" }, { key: "skipped", label: "Skipped" },
];
const compact = (n: number | null) => (n == null ? "–" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
const ago = (iso: string | null) => {
  if (!iso) return "–";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

// Creators who commented and passed your rules, each with a ready DM. Sending is always by hand: there is no send button.
export function Queue() {
  const toast = useToast();
  const [tab, setTab] = useState<QueueItem["status"]>("new");
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [counts, setCounts] = useState({ found: 0, sent: 0 });
  const [rulesOpen, setRulesOpen] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);

  async function load() {
    setItems(null);
    const [l, c] = await Promise.all([listQueue(tab).catch(() => []), queueCounts().catch(() => ({ found: 0, sent: 0 }))]);
    setItems(l); setCounts(c);
  }
  useEffect(() => { load(); }, [tab]);

  async function move(item: QueueItem, status: QueueItem["status"], done: string) {
    setLeaving(item.id);
    try {
      await setQueue(item.id, { status });
      setTimeout(() => { setItems((l) => l?.filter((x) => x.id !== item.id) || l); setLeaving(null); }, 220);
      if (status === "sent") setCounts((c) => ({ ...c, sent: c.sent + 1 }));
      toast(done);
    } catch (e) { setLeaving(null); toast((e as Error).message); }
  }

  async function copyAndOpen(item: QueueItem) {
    await copyText(item.dm_text);
    toast("DM copied. Paste it in Instagram");
    window.open(`https://ig.me/m/${item.username}`, "_blank", "noopener");
  }

  return (
    <div className="screen">
      <div className="spread">
        <h1 className="h1">Queue</h1>
        <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={() => setRulesOpen(true)}><Icon name="edit" />Rules</button>
      </div>
      <p className="sub"><span className="mono">{counts.found}</span> found · <span className="mono">{counts.sent}</span> sent today</p>
      <div className="chips" style={{ marginTop: 14 }}>
        {TABS.map((t) => <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>

      {!items ? (
        <div className="stack" style={{ marginTop: 16 }}>{[0, 1].map((i) => <div key={i} className="card" style={{ height: 180 }}><div className="shimmer" /></div>)}</div>
      ) : items.length === 0 ? (
        <div className="empty rise">
          <div className="empty-icon"><Icon name="queue" /></div>
          <p className="sub" style={{ maxWidth: 320 }}>{tab === "new" ? "Creators who comment on your posts and pass your rules show up here every hour, with a DM ready to send." : "Nothing here yet."}</p>
        </div>
      ) : (
        <div className="stack rise" style={{ marginTop: 16 }}>
          {items.map((it) => (
            <article key={it.id} className="card" style={{ transition: "opacity .22s, transform .22s var(--ease)", opacity: leaving === it.id ? 0 : 1, transform: leaving === it.id ? "translateX(24px)" : "none" }}>
              <div className="card-body stack" style={{ gap: 14 }}>
                <div className="row" style={{ gap: 12 }}>
                  <Avatar src={it.picture_url} name={it.name || it.username} size={48} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <a href={`https://instagram.com/${it.username}`} target="_blank" rel="noreferrer" style={{ fontWeight: 600, color: "var(--ink)", textDecoration: "none" }}>@{it.username}</a>
                    <div className="muted" style={{ fontSize: 13 }}>{it.name}</div>
                  </div>
                  {it.score != null && it.score >= 0.7 && tab === "new" && <span className="chip">Your type</span>}
                </div>
                <div className="grid3">
                  <div><div className="mono">{compact(it.followers)}</div><div className="hint">followers</div></div>
                  <div><div className="mono">{it.engagement == null ? "–" : `${(it.engagement * 100).toFixed(1)}%`}</div><div className="hint">engagement</div></div>
                  <div><div className="mono" style={{ fontSize: 14 }}>{ago(it.last_post_at)}</div><div className="hint">last post</div></div>
                </div>
                {it.comment_text && (
                  <div className="hint" style={{ color: "var(--ink-2)" }}>
                    Commented “{it.comment_text}”{it.post_permalink && <> on <a href={it.post_permalink} target="_blank" rel="noreferrer" style={{ color: "var(--ink)" }}>your post</a></>}
                  </div>
                )}
                <textarea className="textarea" value={it.dm_text} style={{ minHeight: 96 }} aria-label="DM"
                  onChange={(e) => setItems((l) => l?.map((x) => (x.id === it.id ? { ...x, dm_text: e.target.value } : x)) || l)}
                  onBlur={(e) => setQueue(it.id, { dm_text: e.target.value }).catch(() => null)} maxLength={1000} />
                <button className="btn btn-primary btn-block" onClick={() => copyAndOpen(it)}><Icon name="copy" />Copy DM & open Instagram</button>
                {tab === "new" ? (
                  <div className="acts" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                    <button className="act" onClick={() => move(it, "sent", "Marked as sent")}><Icon name="check" />Mark sent</button>
                    <button className="act" onClick={() => move(it, "skipped", "Skipped")}><Icon name="close" />Skip</button>
                    <button className="act" onClick={async () => {
                      await copyText(`@${it.username} · ${it.name || ""} · ${compact(it.followers)} followers · https://instagram.com/${it.username}`);
                      await move(it, "saved", "Saved. Details copied for ForgeOS");
                      window.open(FORGEOS_URL, "_blank", "noopener");
                    }}><Icon name="plus" />Save to ForgeOS</button>
                  </div>
                ) : (
                  <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => move(it, "new", "Back in the queue")}>Move back to queue</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Sheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="Who goes in the Queue">
        {rulesOpen && <RulesForm onSaved={() => { setRulesOpen(false); toast("Rules saved"); }} />}
      </Sheet>
    </div>
  );
}

function RulesForm({ onSaved }: { onSaved: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [r, setR] = useState<Rules>({ min_followers: 1000, max_followers: 500000, active_days: 14, bio_include: "", bio_skip: "" });
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { getSettings().then((x) => { setS(x); if (x?.queue_rules) setR(x.queue_rules); setNotes(x?.dm_notes || ""); }); }, []);
  const num = (k: keyof Rules) => (e: React.ChangeEvent<HTMLInputElement>) => setR({ ...r, [k]: Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0) });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid2">
        <div className="field"><label className="label">Min followers</label><input className="input mono" inputMode="numeric" value={r.min_followers} onChange={num("min_followers")} /></div>
        <div className="field"><label className="label">Max followers</label><input className="input mono" inputMode="numeric" value={r.max_followers} onChange={num("max_followers")} /></div>
      </div>
      <div className="field"><label className="label">Posted within (days)</label><input className="input mono" inputMode="numeric" value={r.active_days} onChange={num("active_days")} /></div>
      <div className="field"><label className="label">Bio must mention one of</label><input className="input" placeholder="coach, creator, founder" value={r.bio_include} onChange={(e) => setR({ ...r, bio_include: e.target.value })} /></div>
      <div className="field"><label className="label">Skip if bio mentions</label><input className="input" placeholder="giveaway, promo" value={r.bio_skip} onChange={(e) => setR({ ...r, bio_skip: e.target.value })} /></div>
      <div className="field"><label className="label">How you write DMs</label><textarea className="textarea" placeholder="Friendly, short, first name, no pitch in the first message." value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} style={{ minHeight: 80 }} /></div>
      <p className="hint">Only business and creator accounts can be checked. Personal accounts are skipped.</p>
      {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !s} onClick={async () => {
        setBusy(true); setErr("");
        try { await saveRules(s!.user_id, r, notes); onSaved(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy && <span className="spinner" />}Save rules</button>
    </div>
  );
}
