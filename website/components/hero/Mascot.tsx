import Image from "next/image";
import mascot from "@/app/_assets/mascot.png";
import { hero } from "@/content/site";
import styles from "./HeroContent.module.css";

/** The mascot. Its plug is where the patch cord starts (see PLUG in lib/hero/data.ts). */
export function Mascot() {
  return (
    <Image
      className={styles.mascot}
      src={mascot}
      alt={hero.mascotAlt}
      sizes="(max-width: 900px) 90px, 120px"
      preload
      data-hero-mascot
      data-hero-block
    />
  );
}
