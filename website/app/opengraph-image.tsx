import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { hero, site } from "@/content/site";

export const alt = site.title;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Built once at build time: a static PNG, not a function run per request.
export default async function OpengraphImage() {
  const mascot = await readFile(join(process.cwd(), "app/_assets/mascot.png"));
  const src = `data:image/png;base64,${mascot.toString("base64")}`;
  const { before, middle, emphasis, after } = hero.headline;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "#000",
        color: "#fff",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} width={150} height={154} alt="" />
      <div
        style={{
          marginTop: 36,
          fontSize: 64,
          fontWeight: 600,
          letterSpacing: -2,
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <span>{before}</span>
        <span>
          {middle}&nbsp;<span style={{ color: "#1db954", fontStyle: "italic" }}>{emphasis}</span>&nbsp;{after}
        </span>
      </div>
      <div style={{ marginTop: 28, fontSize: 28, color: "#929292" }}>{site.name}</div>
    </div>,
    size,
  );
}
