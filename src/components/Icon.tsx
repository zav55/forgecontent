// Small line icons (24px grid, 1.8 stroke). Black-and-white UI: icons inherit currentColor.
const P: Record<string, string> = {
  today: "M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  queue: "M4 13h4l1.5 3h5L16 13h4M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5z",
  research: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  insights: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  pages: "M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  copy: "M9 9h10v11H9zM5 15V4h10",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  plus: "M12 5v14M5 12h14",
  back: "M15 5l-7 7 7 7",
  chev: "M9 5l7 7-7 7",
  film: "M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  check: "M5 12.5l4.5 4.5L19 7",
  close: "M6 6l12 12M18 6 6 18",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9.5a1 1 0 1 0 0 .01",
  type: "M5 7V5h14v2M12 5v14M9 19h6",
  logout: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9",
  sparkle: "M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z",
};
export type IconName = keyof typeof P;
export function Icon({ name, size }: { name: IconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}
export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#fff" />
      <rect x="17" y="14" width="30" height="36" rx="5" fill="none" stroke="#000" strokeWidth="4" />
      <path d="M24 28h16M24 36h10" stroke="#000" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
