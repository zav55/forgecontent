import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Bottom sheet on phones, centred dialog on wide screens. Animates in and out.
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (open) { setShown(true); setLeaving(false); }
    else if (shown) { setLeaving(true); const t = setTimeout(() => { setShown(false); setLeaving(false); }, 230); return () => clearTimeout(t); }
  }, [open, shown]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);
  if (!shown) return null;
  // Portal to <body> so the backdrop covers the header and nav (animated screens form their own stacking context).
  return createPortal(
    <>
      <div className={`backdrop${leaving ? " out" : ""}`} onClick={onClose} />
      <div className={`sheet${leaving ? " out" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="grabber" />
        {title && <div className="h2" style={{ marginBottom: 16 }}>{title}</div>}
        {children}
      </div>
    </>,
    document.body,
  );
}
