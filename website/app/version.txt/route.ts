// The commit this deployment was built from. The deploy workflow polls it to know when the new
// build is live (.github/workflows/website.yml).
export const dynamic = "force-static";

export function GET() {
  return new Response(process.env.VERCEL_GIT_COMMIT_SHA || "unknown", {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
