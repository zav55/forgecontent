import { Icon } from "../../components/Icon";

// First run (~5 min): Gemini key → (Instagram) → 5 references → first posts. Hides itself once done.
export function SetupSteps({ hasKey, refs, posts, openSettings, goPages, makeAll, extra = [] }: {
  hasKey: boolean; refs: number; posts: number; openSettings: () => void; goPages: () => void; makeAll: () => void;
  extra?: { done: boolean; label: string; action: string; onClick: () => void }[];
}) {
  const steps = [
    { done: hasKey, label: "Paste your Gemini key", action: "Settings", onClick: openSettings },
    ...extra,
    { done: refs >= 5, label: "Add 5 reference accounts", action: "Pages", onClick: goPages },
    { done: posts > 0, label: "Make your first posts", action: "Make", onClick: makeAll },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <div className="list rise" style={{ marginTop: 18 }}>
      {steps.map((s, i) => (
        <div className="list-item" key={i}>
          <span className={`mark ${s.done ? "good" : "bad"}`} />
          <span style={{ flex: 1, color: s.done ? "var(--ink-3)" : "var(--ink)", textDecoration: s.done ? "line-through" : "none" }}>{s.label}</span>
          {!s.done && <button className="btn btn-secondary btn-sm" onClick={s.onClick}>{s.action}<Icon name="chev" /></button>}
        </div>
      ))}
    </div>
  );
}
