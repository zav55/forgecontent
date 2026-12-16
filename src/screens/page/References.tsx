import { useEffect, useState, type FormEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { addReference, listReferences, refAccounts, removeReference, type Page, type RefAccount, type Reference } from "../../lib/data";

const FLAG: Record<string, string> = {
  quiet: "No posts for 2+ weeks. Swap it?",
  dropping: "Engagement dropped hard. Swap it?",
  not_found: "Can't be read: not found, or not a business/creator account.",
  personal: "Personal account: Instagram can't share its posts.",
};

const compact = (n: number | null) => (n == null ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

// The agent studies only these accounts. It flags quiet ones; swapping is your call.
export function References({ page }: { page: Page }) {
  const toast = useToast();
  const [refs, setRefs] = useState<Reference[] | null>(null);
  const [info, setInfo] = useState<Record<string, RefAccount>>({});
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function load() {
    const r = await listReferences(page.id).catch(() => [] as Reference[]);
    setRefs(r);
    const a = await refAccounts(r.map((x) => x.username));
    setInfo(Object.fromEntries(a.map((x) => [x.username, x])));
  }
  useEffect(() => { load(); }, [page.id]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { const r = await addReference(page.id, name); setRefs((l) => [...(l || []), r]); setName(""); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  }

  async function remove(r: Reference) {
    await removeReference(r.id).then(() => { setRefs((l) => l?.filter((x) => x.id !== r.id) || l); toast("Reference removed"); }).catch((x) => toast(x.message));
  }

  return (
    <div className="stack rise" style={{ marginTop: 20, gap: 16 }}>
      <p className="sub">Pick 5 to 10 active accounts that post the same kind of content and do well. The agent studies only these.</p>
      <form className="row" onSubmit={add}>
        <input className="input" placeholder="@username or profile link" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" />
        <button className="btn btn-primary" disabled={busy || !name.trim()} aria-label="Add reference">{busy ? <span className="spinner" /> : <Icon name="plus" />}Add</button>
      </form>
      {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}

      {refs && refs.length > 0 && (
        <div className="list">
          {refs.map((r) => {
            const a = info[r.username];
            return (
              <div className="list-item" key={r.id} style={{ alignItems: "flex-start" }}>
                <Avatar src={a?.picture_url || null} name={a?.name || r.username} size={40} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>@{r.username}</div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {a?.followers != null ? <><span className="mono">{compact(a.followers)}</span> followers</> : "Not studied yet"}
                  </div>
                  {r.flag && <div className="row" style={{ gap: 6, marginTop: 6, fontSize: 13, color: "var(--ink-2)" }}><span className="mark bad" />{FLAG[r.flag]}</div>}
                </div>
                <button className="icon-btn" aria-label={`Remove @${r.username}`} onClick={() => remove(r)}><Icon name="close" /></button>
              </div>
            );
          })}
        </div>
      )}
      {refs && refs.length === 0 && <div className="empty"><div className="empty-icon"><Icon name="research" /></div><p className="sub">No references yet.</p></div>}
      {refs && <p className="hint">{refs.length} of 10</p>}
    </div>
  );
}
