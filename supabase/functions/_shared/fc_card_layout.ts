// The locked Forge Content quote card (templates/card.html) as a satori tree.
// Pure: no imports, so edge functions, scripts/card_test.ts and the app (initials) share it.
// Sizes and colours below are copied from templates/card.html; change them there first.

export type CardInput = {
  name: string;
  handle: string;
  quote: string;
  author?: string | null; // set only for copied quotes; null/empty = original line
  avatar?: string | null; // data: URI of the page picture; null = initials circle
  bg?: string; // card background, default #000000
  text?: string; // name + quote colour, default #ffffff
  quoteSize?: number; // default 52
  nameFont?: string; // satori font family for name + handle
  quoteFont?: string; // satori font family for quote + credit
};

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, children, ...extra },
});

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const pick = words.length > 2 ? [words[0], words[words.length - 1]] : words;
  return pick.map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
}

export function cardTree(c: CardInput): Node {
  const text = c.text || "#ffffff";
  const nameFont = c.nameFont || "Inter";
  const quoteFont = c.quoteFont || "Inter";

  const avatar = c.avatar
    ? el("img", { width: 118, height: 118, borderRadius: 59, objectFit: "cover" }, undefined, { src: c.avatar, width: 118, height: 118 })
    : el(
      "div",
      {
        width: 118, height: 118, borderRadius: 59, backgroundColor: "#7b5cf6", color: "#ffffff",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: nameFont, fontWeight: 700, fontSize: 44,
      },
      initials(c.name),
    );

  const top = el("div", { display: "flex", flexDirection: "row", alignItems: "center", gap: 30, marginBottom: 44 }, [
    avatar,
    el("div", { display: "flex", flexDirection: "column" }, [
      el("div", { color: text, fontFamily: nameFont, fontWeight: 700, fontSize: 44 }, c.name),
      el("div", { color: "#8b8b8b", fontFamily: nameFont, fontWeight: 400, fontSize: 36, marginTop: 4 }, c.handle),
    ]),
  ]);

  const quote = el("div", {
    color: text, fontFamily: quoteFont, fontWeight: 400, fontSize: c.quoteSize || 52, lineHeight: 1.36,
    whiteSpace: "pre-wrap",
  }, c.quote);

  const children: Node[] = [el("div", { display: "flex", flexDirection: "column", marginLeft: 110, width: 860 }, [top, quote])];
  const author = (c.author || "").trim();
  if (author) {
    children.push(el("div", {
      position: "absolute", right: 80, bottom: 70, color: "#6f6f6f", fontFamily: quoteFont, fontSize: 30,
    }, `— ${author}`));
  }

  return el("div", {
    width: 1080, height: 1350, backgroundColor: c.bg || "#000000", display: "flex", alignItems: "center",
    position: "relative", // template's "padding:0 110px" = the 110px margin + 860px column above
  }, children);
}
