import { About } from "@/components/about/About";
import { SignInReturn } from "@/components/auth/SignInReturn";
import { Hero } from "@/components/hero/Hero";
import { Wrapped } from "@/components/wrapped/Wrapped";

export const dynamic = "error"; // the landing page must stay fully static

export default function LandingPage() {
  return (
    <>
      <SignInReturn />
      <Hero />
      <About />
      <Wrapped />
    </>
  );
}
