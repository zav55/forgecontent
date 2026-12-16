import { useEffect, useMemo, useState } from "react";
import { Avatar } from "../components/Avatar";
import { CardPreview } from "../components/CardPreview";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { avatarUrl, createPage, deletePage, getSettings, listPages, normHandle, removeFile, updatePage, uploadFile, type FontSetting, type Page } from "../lib/data";
import { References } from "./page/References";
import { pageHealth, type Health } from "../lib/insights";
import { Connect } from "./page/Connect";
import { LinkTab } from "./page/LinkTab";
import { StarterKit } from "./page/StarterKit";

type PageTab = "setup" | "references" | "schedule" | "connect" | "link";
const PAGE_TABS: { key: PageTab; label: string }[] = [
  { key: "setup", label: "Setup" },
  { key: "references", label: "References" },
  { key: "schedule", label: "Schedule" },
  { key: "connect", label: "Connect" },
  { key: "link", label: "Link" },
];

export function Pages() {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Page | null>(null);
  const [adding, setAdding] = useState(false);

  const [health, setHealth] = useState<Record<string, { health: Health; reasons: string[] }>>({});
  async function load() {
    setErr("");
    try { const p = await listPages(); setPages(p); pageHealth(p).then(setHealth).catch(() => null); } catch (e) { setErr((e as Error).message); setPages([]); }
  }
  useEffect(() => { load(); }, []);

  if (open) {
    return (
      <PageSetup
        key={open.id}
        page={open}
        onBack={() => { setOpen(null); load(); }}
        onSaved={(p) => { setOpen(p); setPages((l) => l?.map((x) => (x.id === p.id ? p : x)) || l); }}
        onDeleted={() => { setOpen(null); load(); }}
      />
    );
  }

  return (
    <div className="screen">
      <div className="spread">
        <h1 className="h1">Pages</h1>
        <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }} onClick={() => setAdding(true)}><Icon name="plus" />Add page</button>
      </div>
      <p className="sub">Each Instagram page you run, set up once.</p>
      {err && <p className="sub" style={{ marginTop: 12 }}>{err} <button className="btn btn-ghost btn-sm" onClick={load}>Try again</button></p>}

      {!pages ? (
        <div className="list" style={{ marginTop: 20 }}>{[0, 1, 2].map((i) => <div key={i} className="list-item" style={{ height: 68 }}><div className="shimmer" style={{ position: "static", width: "100%", height: 36, borderRadius: 10 }} /></div>)}</div>
      ) : pages.length === 0 && !err ? (
        <div className="empty rise">
          <div className="empty-icon"><Icon name="pages" /></div>
          <div className="h2">No pages yet</div>
          <p className="sub" style={{ maxWidth: 300 }}>Add the first Instagram page you post for.</p>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" />Add page</button>
        </div>
      ) : (
        <div className="list rise" style={{ marginTop: 20 }}>
          {pages.map((p) => (
            <button className="list-item" key={p.id} onClick={() => setOpen(p)}>
              <Avatar src={avatarUrl(p.avatar_path)} name={p.name} size={44} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div className="muted" style={{ fontSize: 13.5 }}>{p.handle || "No handle yet"}</div>
              </div>
              {health[p.id] && <span className={`mark ${health[p.id].health}`} title={health[p.id].reasons.join(" · ")} style={{ marginLeft: "auto" }} />}
              <span className="chev" style={{ marginLeft: health[p.id] ? 8 : "auto" }}><Icon name="chev" size={18} /></span>
            </button>
          ))}
        </div>
      )}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a page">
        <AddPage onAdded={(p) => { setAdding(false); setPages((l) => [...(l || []), p]); setOpen(p); }} />
      </Sheet>
    </div>
  );
}

function AddPage({ onAdded }: { onAdded: (p: Page) => void }) {
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form className="stack" style={{ gap: 16 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { onAdded(await createPage(name.trim(), handle)); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="field"><label className="label" htmlFor="pn">Name on the card</label><input id="pn" className="input" placeholder="Built From Zero" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus /></div>
      <div className="field"><label className="label" htmlFor="ph">Instagram handle</label><input id="ph" className="input" placeholder="@builtfromzero" value={handle} onChange={(e) => setHandle(e.target.value)} onBlur={() => setHandle(normHandle(handle))} maxLength={40} autoCapitalize="none" autoCorrect="off" /></div>
      {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !name.trim()}>{busy && <span className="spinner" />}Add page</button>
    </form>
  );
}

type FontMode = "inter" | "google" | "upload";
const modeOf = (f: FontSetting): FontMode => (f?.kind === "google" ? "google" : f?.kind === "upload" ? "upload" : "inter");

function PageSetup({ page, onBack, onSaved, onDeleted }: { page: Page; onBack: () => void; onSaved: (p: Page) => void; onDeleted: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(page);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [fontFiles, setFontFiles] = useState<{ name: File | null; quote: File | null }>({ name: null, quote: null });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<PageTab>("setup");
  const [hasKey, setHasKey] = useState(false);
  useEffect(() => { getSettings().then((s) => setHasKey(!!s?.gemini_key_hint)); }, []);
  const set = <K extends keyof Page>(k: K, v: Page[K]) => setF((s) => ({ ...s, [k]: v }));

  const avatarPreview = useMemo(() => (avatarFile ? URL.createObjectURL(avatarFile) : avatarUrl(f.avatar_path)), [avatarFile, f.avatar_path]);
  useEffect(() => () => { if (avatarFile && avatarPreview) URL.revokeObjectURL(avatarPreview); }, [avatarFile, avatarPreview]);

  const dirty = avatarFile || fontFiles.name || fontFiles.quote ||
    (["name", "handle", "theme", "agent_notes", "card_bg", "card_text", "quote_size", "caption_style", "hashtags", "gemini_images", "gemini_per_week", "posts_per_day", "copy_ratio", "auto_post", "reels_mode", "dm_cap", "use_best_time"] as const).some((k) => f[k] !== page[k]) ||
    f.post_times.join() !== page.post_times.join() ||
    JSON.stringify(f.name_font) !== JSON.stringify(page.name_font) || JSON.stringify(f.quote_font) !== JSON.stringify(page.quote_font);

  async function save() {
    setBusy(true); setErr("");
    try {
      const patch: Partial<Page> = {
        name: f.name.trim(), handle: normHandle(f.handle), theme: f.theme, agent_notes: f.agent_notes,
        card_bg: f.card_bg, card_text: f.card_text, quote_size: f.quote_size, name_font: f.name_font, quote_font: f.quote_font,
        caption_style: f.caption_style, hashtags: f.hashtags, gemini_images: f.gemini_images && hasKey, gemini_per_week: f.gemini_per_week,
        posts_per_day: f.posts_per_day, copy_ratio: Math.min(0.5, Number(f.copy_ratio)),
        auto_post: f.auto_post, reels_mode: f.reels_mode, dm_cap: f.dm_cap, use_best_time: f.use_best_time, post_times: [...new Set(f.post_times)].sort(),
      };
      if (avatarFile) patch.avatar_path = await uploadFile("fc_avatars", page.id, "avatar", avatarFile);
      for (const which of ["name", "quote"] as const) {
        const file = fontFiles[which];
        if (file) patch[`${which}_font`] = { kind: "upload", path: await uploadFile("fc_fonts", page.id, `${which}-font`, file), file: file.name };
        if (patch[`${which}_font`]?.kind === "google" && !(patch[`${which}_font`] as { family: string }).family.trim()) patch[`${which}_font`] = null;
      }
      const saved = await updatePage(page.id, patch);
      // Clean up files the page no longer uses.
      if (avatarFile) await removeFile("fc_avatars", page.avatar_path);
      for (const which of ["name_font", "quote_font"] as const) {
        const old = page[which];
        if (old?.kind === "upload" && (saved[which]?.kind !== "upload" || (saved[which] as { path: string }).path !== old.path)) await removeFile("fc_fonts", old.path);
      }
      setAvatarFile(null); setFontFiles({ name: null, quote: null }); setF(saved);
      onSaved(saved);
      toast("Page saved");
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!confirm(`Delete ${page.name} and all its posts?`)) return;
    try {
      await deletePage(page.id);
      await removeFile("fc_avatars", page.avatar_path);
      toast("Page deleted");
      onDeleted();
    } catch (e) { setErr((e as Error).message); }
  }

  const fontControl = (which: "name" | "quote", label: string) => {
    const key = `${which}_font` as const;
    const setting = f[key];
    const mode = fontFiles[which] ? "upload" : modeOf(setting);
    return (
      <div className="field">
        <span className="label">{label}</span>
        <div className="seg">
          <button type="button" className={mode === "inter" ? "on" : ""} onClick={() => { set(key, null); setFontFiles((s) => ({ ...s, [which]: null })); }}>Inter</button>
          <button type="button" className={mode === "google" ? "on" : ""} onClick={() => { set(key, { kind: "google", family: setting?.kind === "google" ? setting.family : "" }); setFontFiles((s) => ({ ...s, [which]: null })); }}>Google Font</button>
          <label className="btn" style={{ minHeight: 38, borderRadius: 9, fontWeight: 500, fontSize: 13.5, background: mode === "upload" ? "var(--ink)" : "transparent", color: mode === "upload" ? "#000" : "var(--ink-2)" }}>
            Upload
            <input type="file" accept=".ttf,.otf,font/ttf,font/otf" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) setFontFiles((s) => ({ ...s, [which]: file })); e.target.value = ""; }} />
          </label>
        </div>
        {mode === "google" && setting?.kind === "google" && (
          <input className="input" placeholder="Font name, e.g. Poppins" value={setting.family} onChange={(e) => set(key, { kind: "google", family: e.target.value.replace(/[^A-Za-z0-9 ]/g, "") })} maxLength={60} style={{ animation: "rise .3s var(--ease) both" }} />
        )}
        {mode === "upload" && <span className="hint">{fontFiles[which]?.name || (setting?.kind === "upload" ? setting.file || "Uploaded font" : "")}</span>}
      </div>
    );
  };

  return (
    <div className="screen">
      <button className="btn btn-ghost btn-sm" style={{ marginLeft: -10, marginTop: 6 }} onClick={onBack}><Icon name="back" />Pages</button>
      <h1 className="h1" style={{ marginTop: 6 }}>{f.name || "Page"}</h1>
      <div className="chips" style={{ marginTop: 12 }} role="tablist">
        {PAGE_TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>

      {tab === "references" && <References page={page} />}
      {tab === "connect" && <Connect page={page} onChanged={() => null} />}
      {tab === "link" && <LinkTab page={page} />}
      {tab === "schedule" && (
        <div className="stack rise" style={{ marginTop: 20, gap: 20 }}>
          <div className="form-group">
            <div className="field">
              <span className="label">Posts per day</span>
              <div className="seg">{[1, 2, 3].map((n) => <button key={n} className={f.posts_per_day === n ? "on" : ""} onClick={() => set("posts_per_day", n)}>{n}</button>)}</div>
              <span className="hint">Strong weeks move to 2 a day on their own; new pages start at 1.</span>
            </div>
            <div className="field">
              <div className="spread"><span className="label">Copied quotes</span><span className="mono muted">{Math.round(Number(f.copy_ratio) * 100)}%</span></div>
              <input type="range" className="range" min={0} max={50} step={5} value={Math.round(Number(f.copy_ratio) * 100)} onChange={(e) => set("copy_ratio", Number(e.target.value) / 100)} />
              <span className="hint">The rest are original lines. Never above half: Instagram hides pages that mostly repost.</span>
            </div>
          </div>
          <div className="form-group">
            <div className="field">
              <span className="label">Posting times</span>
              {f.post_times.map((t, i) => (
                <div className="row" key={i}>
                  <input type="time" className="input mono" value={t} onChange={(e) => set("post_times", f.post_times.map((x, j) => (j === i ? e.target.value : x)))} />
                  {f.post_times.length > 1 && <button className="icon-btn" aria-label="Remove time" onClick={() => set("post_times", f.post_times.filter((_, j) => j !== i))}><Icon name="close" /></button>}
                </div>
              ))}
              {f.post_times.length < 3 && <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => set("post_times", [...f.post_times, "18:00"])}><Icon name="plus" />Add a time</button>}
            </div>
            <div className="spread">
              <div>
                <div className="label" style={{ color: "var(--ink)" }}>Use my best time</div>
                <div className="hint">{f.best_time ? <>From your results: <span className="mono">{f.best_time}</span> gets the most reach.</> : "Needs a few weeks of posts to learn."}</div>
              </div>
              <button role="switch" aria-checked={f.use_best_time} aria-label="Use my best time" className={`switch${f.use_best_time ? " on" : ""}`} disabled={!f.best_time} onClick={() => set("use_best_time", !f.use_best_time)} />
            </div>
            <div className="spread">
              <div><div className="label" style={{ color: "var(--ink)" }}>Auto-post approved images</div><div className="hint">Off: approved posts wait for you to post by hand.</div></div>
              <button role="switch" aria-checked={f.auto_post} aria-label="Auto-post" className={`switch${f.auto_post ? " on" : ""}`} onClick={() => set("auto_post", !f.auto_post)} />
            </div>
            <div className="field">
              <span className="label">Reels</span>
              <div className="seg">
                <button className={f.reels_mode === "by_hand" ? "on" : ""} onClick={() => set("reels_mode", "by_hand")}>By hand + sound</button>
                <button className={f.reels_mode === "auto" ? "on" : ""} onClick={() => set("reels_mode", "auto")}>Auto (silent)</button>
              </div>
              <span className="hint">By hand you can add a trending sound in Instagram, which gets more reach. Auto needs the app open when you approve.</span>
            </div>
          </div>
          <div className="form-group">
            <div className="field">
              <div className="spread"><span className="label">Queue: creators per day</span><span className="mono muted">{f.dm_cap}</span></div>
              <input type="range" className="range" min={0} max={100} step={5} value={f.dm_cap} onChange={(e) => set("dm_cap", Number(e.target.value))} />
              <span className="hint">The most commenters a day this page adds to your Queue.</span>
            </div>
          </div>
        </div>
      )}

      {tab === "setup" && <div className="stack rise" style={{ marginTop: 20, gap: 20 }}>
        <CardPreview
          name={f.name} handle={normHandle(f.handle)} avatar={avatarPreview}
          quote="Starting from zero isn't a disadvantage. It means everything you build from here is proof."
          bg={f.card_bg} text={f.card_text} quoteSize={f.quote_size} nameFont={f.name_font} quoteFont={f.quote_font} localFonts={fontFiles}
        />

        <div className="form-group">
          <div className="row" style={{ gap: 14 }}>
            <Avatar src={avatarPreview} name={f.name} size={64} />
            <label className="btn btn-secondary btn-sm">
              <Icon name="image" />{avatarPreview ? "Change picture" : "Add picture"}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) setAvatarFile(file); e.target.value = ""; }} />
            </label>
          </div>
          <div className="field"><label className="label" htmlFor="sn">Name</label><input id="sn" className="input" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={60} /></div>
          <div className="field"><label className="label" htmlFor="sh">Handle</label><input id="sh" className="input" value={f.handle} onChange={(e) => set("handle", e.target.value)} onBlur={() => set("handle", normHandle(f.handle))} maxLength={40} autoCapitalize="none" autoCorrect="off" /></div>
        </div>

        <div className="form-group">
          <div className="field">
            <label className="label" htmlFor="st">Theme</label>
            <textarea id="st" className="textarea" placeholder="What this page posts about, in plain words" value={f.theme} onChange={(e) => set("theme", e.target.value)} maxLength={1000} style={{ minHeight: 84 }} />
          </div>
          <div className="field">
            <label className="label" htmlFor="sa">Notes for the agent</label>
            <textarea id="sa" className="textarea" placeholder="Tone, topics to avoid, words to use, example lines" value={f.agent_notes} onChange={(e) => set("agent_notes", e.target.value)} maxLength={4000} />
          </div>
        </div>

        <div className="form-group">
          <div className="h2" style={{ fontSize: 15 }}>Caption</div>
          <div className="field">
            <label className="label" htmlFor="cs">Caption style</label>
            <textarea id="cs" className="textarea" placeholder="e.g. One short line, then a question. No emojis." value={f.caption_style} onChange={(e) => set("caption_style", e.target.value)} maxLength={500} style={{ minHeight: 70 }} />
          </div>
          <div className="field">
            <label className="label" htmlFor="ht">Hashtags</label>
            <textarea id="ht" className="textarea" placeholder="#mindset #discipline (leave empty and the agent picks them)" value={f.hashtags} onChange={(e) => set("hashtags", e.target.value)} maxLength={600} style={{ minHeight: 70 }} />
          </div>
          <div className="spread">
            <div>
              <div className="label" style={{ color: "var(--ink)" }}>Gemini image posts</div>
              <div className="hint">{hasKey ? "Illustrated posts made with your Gemini key (paid per image)." : "Add your Gemini key in Settings to turn these on."}</div>
            </div>
            <button role="switch" aria-checked={f.gemini_images} className={`switch${f.gemini_images ? " on" : ""}`} disabled={!hasKey} onClick={() => set("gemini_images", !f.gemini_images)} aria-label="Gemini image posts" />
          </div>
          {f.gemini_images && (
            <div className="field" style={{ animation: "rise .3s var(--ease) both" }}>
              <div className="spread"><span className="label">Per week</span><span className="mono muted">{f.gemini_per_week}</span></div>
              <input type="range" className="range" min={1} max={7} value={f.gemini_per_week} onChange={(e) => set("gemini_per_week", Number(e.target.value))} />
            </div>
          )}
        </div>

        <div className="form-group">
          <div className="h2" style={{ fontSize: 15 }}>Card look</div>
          <div className="spread">
            <span className="label">Background</span>
            <input type="color" className="color" value={f.card_bg} onChange={(e) => set("card_bg", e.target.value)} aria-label="Background colour" />
          </div>
          <div className="spread">
            <span className="label">Text</span>
            <input type="color" className="color" value={f.card_text} onChange={(e) => set("card_text", e.target.value)} aria-label="Text colour" />
          </div>
          <div className="field">
            <div className="spread"><span className="label">Quote size</span><span className="mono muted">{f.quote_size}</span></div>
            <input type="range" className="range" min={36} max={68} value={f.quote_size} onChange={(e) => set("quote_size", Number(e.target.value))} />
          </div>
          {(f.card_bg !== "#000000" || f.card_text !== "#ffffff" || f.quote_size !== 52) && (
            <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setF((s) => ({ ...s, card_bg: "#000000", card_text: "#ffffff", quote_size: 52 }))}>Back to the default look</button>
          )}
        </div>

        <div className="form-group">
          <div className="h2" style={{ fontSize: 15 }}>Fonts</div>
          {fontControl("name", "Name and handle")}
          {fontControl("quote", "Quote")}
        </div>

        <StarterKit page={page} />

        <button className="btn btn-danger btn-block" onClick={remove}><Icon name="trash" />Delete page</button>
      </div>}

      {err && <p className="hint" style={{ color: "var(--ink)", marginTop: 12 }}>{err}</p>}
      {dirty && (
        <div className="sticky-save">
          <button className="btn btn-primary btn-block" disabled={busy || !f.name.trim()} onClick={save} style={{ boxShadow: "0 16px 40px -12px rgb(0 0 0 / .9)" }}>{busy && <span className="spinner" />}Save changes</button>
        </div>
      )}
    </div>
  );
}
