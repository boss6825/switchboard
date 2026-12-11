import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTypescript,
  {
    // tests render plain <img> doubles; the LCP rule is about shipped pages
    files: ["tests/**"],
    rules: { "@next/next/no-img-element": "off" },
  },
  {
    // the OG image is drawn by next/og, which takes a plain <img>; next/image doesn't apply there.
    // (The rule already skips this file on Linux but not on Windows, so an inline comment fails one or the other.)
    files: ["app/opengraph-image.tsx"],
    rules: { "@next/next/no-img-element": "off" },
  },
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "test-results/**",
      "playwright-report/**",
      "next-env.d.ts",
    ],
  },
];

export default config;
