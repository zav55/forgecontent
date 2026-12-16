import { useEffect, useState } from "react";
import { SUPABASE_URL } from "../lib/supabase";
import { initials } from "../../supabase/functions/_shared/fc_card_layout";

type Data = { title: string; bio: string; name: string; handle: string; avatar: string | null; buttons: { label: string }[] };

// Public bio-link page for one Instagram page: /l/<slug>. No sign-in. Visits and clicks are counted by fc_link.
export function LinkPublic({ slug }: { slug: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const fn = `${SUPABASE_URL}/functions/v1/fc_link?slug=${encodeURIComponent(slug)}`;
  useEffect(() => {
    fetch(fn).then((r) => (r.ok ? r.json() : Promise.reject())).then((x) => { setD(x); document.title = x.title || x.name; }).catch(() => setMissing(true));
  }, [fn]);

  if (missing) return <div className="auth screen"><h1 className="h1">Page not found</h1><p className="sub">This link isn't set up.</p></div>;
  if (!d) return <div className="boot"><span className="spinner" style={{ width: 24, height: 24 }} /></div>;
  return (
    <main className="auth screen" style={{ textAlign: "center", alignItems: "center" }}>
      <span className="avatar" style={{ width: 96, height: 96, fontSize: 32 }}>{d.avatar ? <img src={d.avatar} alt="" /> : initials(d.name)}</span>
      <h1 className="h1" style={{ fontSize: 28, marginTop: 18 }}>{d.title || d.name}</h1>
      <p className="muted">{d.handle}</p>
      {d.bio && <p className="sub" style={{ marginTop: 12, maxWidth: 360, whiteSpace: "pre-wrap" }}>{d.bio}</p>}
      <div className="stack rise" style={{ width: "100%", marginTop: 28 }}>
        {d.buttons.map((b, i) => (
          <a key={i} className={`btn ${i === 0 ? "btn-primary" : "btn-secondary"} btn-block`} style={{ minHeight: 54, fontSize: 16 }} href={`${fn}&go=${i}`} rel="noopener">{b.label}</a>
        ))}
      </div>
    </main>
  );
}
