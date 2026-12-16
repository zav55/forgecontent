// Forge Content — fc_ig_callback: where Facebook Login sends the browser back after "Connect Instagram".
// GET ?code&state → saves the connected Instagram accounts → redirects to the app (FC_APP_URL).
import { finishConnect, readState } from "../_shared/fc_connect.ts";

const APP = (Deno.env.get("FC_APP_URL") || "").replace(/\/+$/, "");
const back = (hash: string) => new Response(null, { status: 302, headers: { location: `${APP}/#${hash}` } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const state = await readState(url.searchParams.get("state") || "").catch(() => null);
  if (!state) return back("ig=expired");
  if (url.searchParams.get("error")) return back("ig=cancelled");
  const code = url.searchParams.get("code");
  if (!code) return back("ig=error");
  try {
    const r = await finishConnect(state.u, state.p, code);
    return back(r.accounts ? `ig=connected&n=${r.accounts}` : "ig=none");
  } catch (e) {
    console.error("connect failed", e);
    return back("ig=error");
  }
});
