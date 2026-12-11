import Image from "next/image";
import Link from "next/link";
import mascot from "@/app/_assets/mascot.png";
import { site } from "@/content/site";

export function Brand({ className }: { className?: string }) {
  return (
    <Link className={className} href="/" aria-label={`${site.name} home`}>
      <Image src={mascot} alt="" width={26} height={27} sizes="26px" />
      {site.name}
    </Link>
  );
}
