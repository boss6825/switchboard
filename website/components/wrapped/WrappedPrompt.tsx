import { CopyCommand } from "@/components/ui/CopyCommand";
import { wrapped } from "@/content/site";

export function WrappedPrompt({ align = "center" }: { align?: "center" | "start" | "stretch" }) {
  return (
    <CopyCommand
      align={align}
      command={wrapped.prompt}
      label={wrapped.sayPhrase}
      phoneMessage={wrapped.preview.copied}
    />
  );
}
