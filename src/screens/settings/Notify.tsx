import { useEffect, useState } from "react";
import { useToast } from "../../components/Toast";
import { agent, getSettings } from "../../lib/data";
import { enablePush, setNotify } from "../../lib/insights";
import { sb } from "../../lib/supabase";

// One morning notification: "N posts ready — approve?". On iPhone it needs the app added to the Home Screen.
export function Notify() {
  const toast = useToast();
  const [userId, setUserId] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [hour, setHour] = useState(8);
  useEffect(() => {
    getSettings().then((s) => setUserId(s?.user_id || null));
    sb.from("fc_settings").select("notify_on,notify_hour").maybeSingle().then(({ data }) => { if (data) { setOn(data.notify_on); setHour(data.notify_hour); } });
  }, []);

  async function toggle() {
    if (!userId) return;
    if (!on && !(await enablePush().catch(() => false))) {
      toast(/iPhone|iPad/.test(navigator.userAgent) ? "Add Forge Content to your Home Screen first, then turn this on." : "Notifications are blocked or not set up.");
      return;
    }
    await setNotify(userId, !on, hour); setOn(!on); toast(!on ? "Morning notification on" : "Morning notification off");
  }

  return (
    <div className="form-group">
      <div className="spread">
        <div><div className="label" style={{ color: "var(--ink)" }}>Morning notification</div><div className="hint">“N posts ready — approve?”</div></div>
        <button role="switch" aria-checked={on} aria-label="Morning notification" className={`switch${on ? " on" : ""}`} onClick={toggle} />
      </div>
      {on && (
        <div className="spread" style={{ animation: "rise .3s var(--ease) both" }}>
          <span className="label">Time</span>
          <select className="select mono" style={{ width: 120 }} value={hour} onChange={async (e) => { const h = Number(e.target.value); setHour(h); if (userId) await setNotify(userId, on, h); }}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
          </select>
        </div>
      )}
      {on && <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => agent("test_notification").then((r) => toast((r as { sent?: number }).sent ? "Sent" : "Nothing ready to send right now")).catch((e) => toast(e.message))}>Send a test</button>}
    </div>
  );
}
