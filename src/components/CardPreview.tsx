import { useEffect, useRef, useState } from "react";
import { initials } from "../../supabase/functions/_shared/fc_card_layout";
import type { FontSetting } from "../lib/data";
import { fontUrl } from "../lib/data";

// A live CSS copy of templates/card.html for the Setup screen. The real PNG comes from fc_render.
type Props = {
  name: string; handle: string; avatar: string | null; quote: string; author?: string;
  bg: string; text: string; quoteSize: number; nameFont: FontSetting; quoteFont: FontSetting;
  localFonts?: { name?: File | null; quote?: File | null };
};

function useFontFamily(setting: FontSetting, local: File | null | undefined, alias: string): string {
  const [family, setFamily] = useState("Inter");
  useEffect(() => {
    let off = false;
    const fallback = () => !off && setFamily("Inter");
    (async () => {
      try {
        let src: string | null = null;
        if (local) src = URL.createObjectURL(local);
        else if (setting?.kind === "upload") src = await fontUrl(setting.path);
        if (src) {
          const face = new FontFace(alias + Date.now(), `url(${src})`);
          await face.load();
          document.fonts.add(face);
          if (!off) setFamily(face.family);
          return;
        }
        if (setting?.kind === "google" && /^[A-Za-z0-9 ]{1,60}$/.test(setting.family)) {
          const id = "gf-" + setting.family.replace(/\s+/g, "-");
          if (!document.getElementById(id)) {
            const link = Object.assign(document.createElement("link"), { id, rel: "stylesheet", href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(setting.family).replace(/%20/g, "+")}:wght@400;700&display=swap` });
            document.head.appendChild(link);
          }
          await document.fonts.load(`400 20px "${setting.family}"`);
          if (!off) setFamily(setting.family);
          return;
        }
        fallback();
      } catch { fallback(); }
    })();
    return () => { off = true; };
  }, [setting && JSON.stringify(setting), local, alias]);
  return family;
}

export function CardPreview(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1080));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const nameFam = useFontFamily(p.nameFont, p.localFonts?.name, "fcName");
  const quoteFam = useFontFamily(p.quoteFont, p.localFonts?.quote, "fcQuote");
  const nf = `"${nameFam}", Inter, sans-serif`, qf = `"${quoteFam}", Inter, sans-serif`;
  return (
    <div className="preview" ref={box} style={{ background: p.bg }}>
      <div className="preview-inner" style={{ transform: `scale(${scale})`, color: p.text }}>
        <div>
          <div className="pv-top">
            {p.avatar ? <img className="pv-av" src={p.avatar} alt="" /> : <div className="pv-av" style={{ fontFamily: nf }}>{initials(p.name || "?")}</div>}
            <div style={{ fontFamily: nf }}>
              <div className="pv-n">{p.name || "Page name"}</div>
              <div className="pv-h">{p.handle || "@handle"}</div>
            </div>
          </div>
          <div className="pv-q" style={{ fontFamily: qf, fontSize: p.quoteSize }}>{p.quote}</div>
        </div>
        {p.author ? <div className="pv-cr" style={{ fontFamily: qf }}>— {p.author}</div> : null}
      </div>
    </div>
  );
}
