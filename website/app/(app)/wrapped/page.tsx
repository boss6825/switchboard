import type { Metadata } from "next";
import { WrappedPreview } from "@/components/wrapped/WrappedPreview";

export const metadata: Metadata = { title: "Code Wrapped", robots: { index: false } };

export default function WrappedPage() {
  return <WrappedPreview />;
}
