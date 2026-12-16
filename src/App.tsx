import { useEffect, useState } from "react";
import { checkMembership, reasonText, signInWithWhop, signOut, whopToken } from "./lib/auth";
import { sb } from "./lib/supabase";
import { BrandMark, Icon, type IconName } from "./components/Icon";
import { Sheet } from "./components/Sheet";
import { SignIn } from "./screens/SignIn";
import { Today } from "./screens/Today";
import { Pages } from "./screens/Pages";
import { Soon } from "./screens/Soon";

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
        {tab === "today" && <Today key="today" goPages={() => go("pages")} />}
        {tab === "pages" && <Pages key="pages" />}
        {tab === "queue" && <Soon key="queue" icon="queue" title="Queue" text="Creators who comment on your posts will show up here with a ready message to send by hand. Arrives in phase 3." />}
        {tab === "research" && <Soon key="research" icon="research" title="Research" text="Top posts from your reference accounts, what's working and your quote bank. Arrives in phase 2." />}
        {tab === "insights" && <Soon key="insights" icon="insights" title="Insights" text="Reach per page, best and worst post, and your weekly report. Arrives in phase 4." />}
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
        <div className="stack">
          <div className="list"><div className="list-item"><span className="muted">Signed in as</span><span style={{ marginLeft: "auto" }}>{email}</span></div></div>
          <button className="btn btn-secondary btn-block" onClick={onSignOut}><Icon name="logout" />Sign out</button>
        </div>
      </Sheet>
    </div>
  );
}
