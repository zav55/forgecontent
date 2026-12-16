import { useState, type FormEvent } from "react";
import { BrandMark } from "../components/Icon";
import { sendCode, verifyCode } from "../lib/auth";

// Same sign-in as ForgeOS in a browser tab: a 6-digit code by email.
export function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      if (step === "email") { await sendCode(email.trim().toLowerCase()); setStep("code"); }
      else { await verifyCode(email.trim().toLowerCase(), code.trim()); onDone(); }
    } catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="auth screen" onSubmit={submit}>
      <BrandMark />
      <h1 className="h1" style={{ marginTop: 24 }}>{step === "email" ? "Forge Content" : "Check your email"}</h1>
      <p className="sub" style={{ marginBottom: 28 }}>
        {step === "email" ? "Daily posts for every page you run. Sign in with the email you use for Forge." : `We sent a 6-digit code to ${email}.`}
      </p>
      <div className="stack" key={step} style={{ animation: "rise .4s var(--ease) both" }}>
        {step === "email" ? (
          <input className="input" type="email" inputMode="email" autoComplete="email" placeholder="you@email.com" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        ) : (
          <input className="input mono" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required pattern="[0-9]{6,8}" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus style={{ letterSpacing: "0.3em", fontSize: 20 }} />
        )}
        {err && <p className="hint" style={{ color: "var(--ink)" }}>{err}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy && <span className="spinner" />}{step === "email" ? "Send code" : "Sign in"}</button>
        {step === "code" && <button type="button" className="btn btn-ghost btn-block" onClick={() => { setStep("email"); setCode(""); setErr(""); }}>Use another email</button>}
      </div>
    </form>
  );
}
