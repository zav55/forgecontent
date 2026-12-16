import { useState } from "react";
import { Icon } from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { agent, type Page } from "../../lib/data";
import { copyText } from "../../lib/share";

// New pages: a bio + 3 posts to pin, so the page looks real before its first DM.
export function StarterKit({ page }: { page: Page }) {
  const toast = useToast();
  const [bio, setBio] = useState(page.starter_bio || "");
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    try { const r = await agent<{ bio: string; posts: number }>("starter_kit", { page_id: page.id }); setBio(r.bio); toast(`Bio + ${r.posts} posts to pin are on Today`); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="form-group">
      <div className="h2" style={{ fontSize: 15 }}>Starter kit</div>
      <p className="hint">For a new page: a bio and 3 posts to pin, so it looks real before you send DMs.</p>
      {bio && (
        <div className="list"><div className="list-item" style={{ alignItems: "flex-start" }}>
          <span style={{ flex: 1 }}>{bio}</span>
          <button className="icon-btn" aria-label="Copy bio" onClick={async () => { await copyText(bio); toast("Bio copied"); }}><Icon name="copy" /></button>
        </div></div>
      )}
      <button className="btn btn-secondary" disabled={busy} onClick={make}>{busy ? <span className="spinner" /> : <Icon name="sparkle" />}{busy ? "Making…" : bio ? "Make a new kit" : "Make starter kit"}</button>
    </div>
  );
}
