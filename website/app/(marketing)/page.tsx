import { About } from "@/components/about/About";
import { Hero } from "@/components/hero/Hero";

export const dynamic = "error"; // the landing page must stay fully static

export default function LandingPage() {
  return (
    <>
      <Hero />
      <About />
    </>
  );
}
