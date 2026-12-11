import { hero } from "@/content/site";
import { HeroCta } from "./HeroCta";
import { HeroStage } from "./HeroStage";
import { Mascot } from "./Mascot";
import styles from "./HeroContent.module.css";

/** The landing hero. Text and mascot render on the server; HeroStage adds the moving parts. */
export function Hero() {
  const { before, middle, emphasis, after } = hero.headline;
  return (
    <HeroStage>
      <div className={styles.content}>
        <div className={styles.soon} data-hero-block>
          <button type="button" className={styles.soonPill} aria-describedby="hero-soon">
            <span className={styles.sparkle} aria-hidden="true">
              ✦
            </span>
            {hero.soon.label}
          </button>
          <div className={styles.soonCard} id="hero-soon" role="tooltip">
            <strong>{hero.soon.title}</strong>
            <span>{hero.soon.body}</span>
          </div>
        </div>
        <Mascot />
        <h1 className={styles.title} data-hero-block>
          {before} <br />
          {middle && `${middle} `}
          <em>{emphasis}</em> {after}
        </h1>
        <p className={styles.sub} data-hero-block>
          {hero.subtitle}
        </p>
        <HeroCta />
        <div className={styles.meta} data-hero-block data-hero-meta>
          <span>{hero.meta}</span>
        </div>
      </div>
    </HeroStage>
  );
}
