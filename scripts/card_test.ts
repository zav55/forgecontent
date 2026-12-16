// Renders sample cards with the same layout + libraries the fc_render edge function uses.
// Run: npm run card:test   → writes out/card-*.png next to the locked samples in design/.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { cardTree } from "../supabase/functions/_shared/fc_card_layout.ts";

const dir = new URL("../supabase/functions/_shared/fc_assets/", import.meta.url);
await initWasm(await readFile(new URL("resvg.wasm", dir)));
const fonts = [
  { name: "Inter", data: await readFile(new URL("Inter-Regular.ttf", dir)), weight: 400 as const, style: "normal" as const },
  { name: "Inter", data: await readFile(new URL("Inter-Bold.ttf", dir)), weight: 700 as const, style: "normal" as const },
];
await mkdir("out", { recursive: true });
const samples = [
  { file: "card-original", name: "Built From Zero", handle: "@builtfromzero", quote: "Starting from zero isn't a disadvantage. It means everything you build from here is proof." },
  { file: "card-credited", name: "Built From Zero", handle: "@builtfromzero", quote: "Being realistic is dangerous when your definition of realistic came from watching average lives.", author: "Raj Shamani" },
];
for (const s of samples) {
  const svg = await satori(cardTree(s) as never, { width: 1080, height: 1350, fonts });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1080 } }).render().asPng();
  await writeFile(`out/${s.file}.png`, png);
  console.log(`out/${s.file}.png`, png.length, "bytes");
}
