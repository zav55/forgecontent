import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { useToast } from "../components/Toast";
import { agent, getSettings, type Settings as S } from "../lib/data";
import { Notify } from "./settings/Notify";

// Settings: Gemini key (saved encrypted on the server, never shown again), account, sign out.
export function Settings({ email, onSignOut, extra }: { email: string; onSignOut: () => void; extra?: React.ReactNode }) {
  const toast = useToast();
  const [s, setS] = useState<S | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { getSettings().then(setS); }, []);

  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await agent<{ hint: string }>("set_gemini_key", { key: key.trim() });
      setS((x) => (x ? { ...x, gemini_key_hint: r.hint } : x)); setKey(""); toast("Gemini key saved");
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }
  async function clear() {
    if (!confirm("Remove your Gemini key? Gemini image posts turn off.")) return;
    await agent("clear_gemini_key").catch(() => null);
    setS((x) => (x ? { ...x, gemini_key_hint: null } : x)); toast("Gemini key removed");
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="form-group">
        <div className="h2" style={{ fontSize: 15 }}>Gemini key</div>
        {s?.gemini_key_hint ? (
          <div className="spread">
            <span><span className="mono">•••• {s.gemini_key_hint}</span> <span className="muted">saved</span></span>
            <button className="btn btn-ghost btn-sm" onClick={clear}>Remove</button>
          </div>
        ) : (
          <>
            <p className="hint">Free at aistudio.google.com → Get API key. Writes your lines and captions. Stored encrypted; we never show it again.</p>
            <div className="row">
              <input className="input mono" placeholder="Paste your key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
              <button className="btn btn-primary" disabled={busy || key.trim().length < 20} onClick={save}>{busy && <span className="spinner" />}Save</button>
            </div>
            {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
          </>
        )}
      </div>
      <Notify />
      {extra}
      <div className="list">
        <div className="list-item"><span className="muted">Signed in as</span><span style={{ marginLeft: "auto" }}>{email}</span></div>
        {s && <div className="list-item"><span className="muted">Time zone</span><span style={{ marginLeft: "auto" }}>{s.timezone}</span></div>}
      </div>
      <button className="btn btn-secondary btn-block" onClick={onSignOut}><Icon name="logout" />Sign out</button>
    </div>
  );
}
