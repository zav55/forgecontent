import { initials } from "../../supabase/functions/_shared/fc_card_layout";

export function Avatar({ src, name, size = 40 }: { src: string | null; name: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}
