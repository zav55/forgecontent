import { useEffect, useState } from "react";
import { checkMembership, reasonText, signInWithWhop, signOut, whopToken } from "./lib/auth";
import { sb } from "./lib/supabase";
import { BrandMark, Icon, type IconName } from "./components/Icon";
import { Sheet } from "./components/Sheet";
import { SignIn } from "./screens/SignIn";
import { Today } from "./screens/Today";
import { Pages } from "./screens/Pages";
import { Research } from "./screens/Research";
import { Queue } from "./screens/Queue";
import { Insights } from "./screens/Insights";
import { LinkPublic } from "./screens/LinkPublic";
import { useToast } from "./components/Toast";
import { Settings } from "./screens/Settings";
import { syncTimezone } from "./lib/data";

type Gate = { state: "loading" } | { state: "signed_out" } | { state: "no_access"; reason?: string } | { state: "ready"; email: string };
export type Tab = "today" | "queue" | "research" | "insights" | "pages";
const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: "today", label: "Today", icon: "today" },
  { key: "queue", label: "Queue", icon: "queue" },
  { key: "research", label: "Research", icon: "research" },
  { key: "insights", label: "Insights", icon: "insights" },
  { key: "pages", label: "Pages", icon: "pages" },
];

export function App() {
  // Public bio-link pages (/l/<slug>) need no sign-in.
  const linkSlug = /^\/l\/([a-z0-9-]{3,40})\/?$/.exec(location.pathname)?.[1];
  if (linkSlug) return <LinkPublic slug={linkSlug} />;
  return <SignedInApp />;
}

function SignedInApp() {
  const [gate, setGate] = useState<Gate>({ state: "loading" });

  async function boot() {
    setGate({ state: "loading" });
    const whop = await whopToken();
    const ent = whop ? await signInWithWhop(whop) : (await sb.auth.getSession()).data.session ? await checkMembership() : null;
    if (!ent) return setGate({ state: "signed_out" });
    if (!ent.valid) return setGate({ state: "no_access", reason: ent.reason });
    setGate({ state: "ready", email: ent.email || "" });
  }
  useEffect(() => { boot(); }, []);

  if (gate.state === "loading") return <div className="boot"><BrandMark /></div>;
  if (gate.state === "signed_out") return <SignIn onDone={boot} />;
  if (gate.state === "no_access") {
    return (
      <div className="auth screen">
        <BrandMark />
        <h1 className="h1" style={{ marginTop: 24 }}>Members only</h1>
        <p className="sub" style={{ marginBottom: 24 }}>{reasonText(gate.reason)}</p>
        <div className="stack">
          <button className="btn btn-primary btn-block" onClick={boot}>Try again</button>
          <button className="btn btn-secondary btn-block" onClick={async () => { await signOut(); boot(); }}>Use another email</button>
        </div>
      </div>
    );
  }
  return <Shell email={gate.email} onSignOut={async () => { await signOut(); boot(); }} />;
}

function Shell({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>("today");
  const [scrolled, setScrolled] = useState(false);
  const [settings, setSettings] = useState(false);
  const toast = useToast();
  useEffect(() => { syncTimezone().catch(() => null); }, []);
  // Back from Facebook Login (fc_ig_callback adds #ig=...).
  useEffect(() => {
    const m = /ig=([a-z]+)(?:&n=(\d+))?/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, "", location.pathname);
    const msg: Record<string, string> = {
      connected: `Instagram connected${m[2] && m[2] !== "1" ? ` (${m[2]} accounts)` : ""}`,
      none: "No Instagram business account was found on those Facebook Pages.",
      cancelled: "Connecting was cancelled.", expired: "That took too long. Try connecting again.", error: "Instagram didn't connect. Try again.",
    };
    toast(msg[m[1]] || msg.error);
    setTab("pages");
  }, [toast]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const go = (t: Tab) => { setTab(t); window.scrollTo({ top: 0 }); };
  const idx = TABS.findIndex((t) => t.key === tab);

  return (
    <div className="app">
      <header className={`topbar${scrolled ? " scrolled" : ""}`}>
        <div className="brand"><BrandMark />Forge Content</div>
        <button className="avatar" style={{ width: 34, height: 34, fontSize: 13 }} aria-label="Settings" onClick={() => setSettings(true)}>
          {(email[0] || "?").toUpperCase()}
        </button>
      </header>

      <main className="main">
        {tab === "today" && <Today key="today" goPages={() => go("pages")} openSettings={() => setSettings(true)} goInsights={() => go("insights")} />}
        {tab === "pages" && <Pages key="pages" />}
        {tab === "queue" && <Queue key="queue" />}
        {tab === "research" && <Research key="research" goPages={() => go("pages")} goToday={() => go("today")} />}
        {tab === "insights" && <Insights key="insights" goPages={() => go("pages")} />}
      </main>

      <nav className="nav" aria-label="Main">
        <div className="nav-inner">
          <span className="nav-pill" style={{ transform: `translateX(calc(${idx * 100}% + ${idx * 12}px))` }} />
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "on" : ""} onClick={() => go(t.key)} aria-current={tab === t.key ? "page" : undefined}>
              <Icon name={t.icon} />{t.label}
            </button>
          ))}
        </div>
      </nav>

      <Sheet open={settings} onClose={() => setSettings(false)} title="Settings">
        <Settings email={email} onSignOut={onSignOut} />
      </Sheet>
    </div>
  );
}
