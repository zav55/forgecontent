import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { agent, listIgAccounts, type IgAccount, type Page } from "../../lib/data";

export async function startConnect(pageId: string | null) {
  const { url } = await agent<{ url: string }>("connect_start", pageId ? { page_id: pageId } : {});
  window.location.href = url;
}

// Connect Instagram through Facebook Login (official API only). Needs a Business or Creator account linked to a Facebook Page.
export function Connect({ page, onChanged }: { page: Page; onChanged: () => void }) {
  const toast = useToast();
  const [accounts, setAccounts] = useState<IgAccount[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => listIgAccounts().then(setAccounts);
  useEffect(() => { load(); }, []);

  const mine = accounts?.find((a) => a.page_id === page.id);
  const free = (accounts || []).filter((a) => !a.page_id);

  async function act(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try { await fn(); if (done) toast(done); await load(); onChanged(); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(null); }
  }

  return (
    <div className="stack rise" style={{ marginTop: 20, gap: 16 }}>
      {mine ? (
        <div className="list">
          <div className="list-item">
            <Avatar src={mine.picture_url} name={mine.name} size={48} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>@{mine.username}</div>
              <div className="row muted" style={{ gap: 6, fontSize: 13 }}>
                <span className={`mark ${mine.status === "ok" ? "good" : "bad"}`} />
                {mine.status === "ok" ? "Connected · approved posts go out on their own" : "Signed out by Instagram. Reconnect."}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="empty" style={{ padding: "28px 12px" }}>
          <div className="empty-icon"><Icon name="image" /></div>
          <div className="h2">Connect Instagram</div>
          <p className="sub" style={{ maxWidth: 340 }}>Posts go out at your times after you approve them. Research and the Queue use your account too.</p>
        </div>
      )}

      <button className={`btn ${mine ? "btn-secondary" : "btn-primary"} btn-block`} disabled={busy === "connect"} onClick={() => act("connect", () => startConnect(page.id))}>
        {busy === "connect" && <span className="spinner" />}{mine ? (mine.status === "ok" ? "Connect again" : "Reconnect") : "Connect Instagram"}
      </button>

      {!mine && free.length > 0 && (
        <>
          <div className="label">Or use an account you already connected</div>
          <div className="list">
            {free.map((a) => (
              <div className="list-item" key={a.id}>
                <Avatar src={a.picture_url} name={a.name} size={36} />
                <span style={{ flex: 1 }}>@{a.username}</span>
                <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => act(a.id, () => agent("link_account", { account_id: a.id, page_id: page.id }), "Connected")}>Use for this page</button>
              </div>
            ))}
          </div>
        </>
      )}

      {mine && <button className="btn btn-danger btn-block" disabled={!!busy} onClick={() => act("unlink", () => agent("unlink_account", { page_id: page.id }), "Disconnected")}>Disconnect from this page</button>}

      <div className="form-group" style={{ gap: 8 }}>
        <div className="label" style={{ color: "var(--ink)" }}>Before you connect</div>
        <p className="hint">1. Switch the Instagram account to Business or Creator (Instagram → Settings → Account type).</p>
        <p className="hint">2. Link it to a Facebook Page (Instagram → Edit profile → Page).</p>
        <p className="hint">3. Tap Connect and pick that Page. We never see your password.</p>
      </div>
    </div>
  );
}
