import { Icon, type IconName } from "../components/Icon";

export function Soon({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <div className="screen">
      <h1 className="h1">{title}</h1>
      <div className="empty rise">
        <div className="empty-icon"><Icon name={icon} /></div>
        <p className="sub" style={{ maxWidth: 340 }}>{text}</p>
      </div>
    </div>
  );
}
