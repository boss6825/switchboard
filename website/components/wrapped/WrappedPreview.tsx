"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { AccountGate } from "@/components/dashboard/AccountGate";
import { CopyCommand } from "@/components/ui/CopyCommand";
import { INSTALL_COMMAND, WRAPPED_PATH, wrapped } from "@/content/site";
import styles from "./WrappedPreview.module.css";

const { preview } = wrapped;

// These four static examples use invented data. Opening the preview never starts a scan.
function SampleDeck() {
  const [index, setIndex] = useState(0);
  const start = useRef<number | null>(null);
  const count = preview.samples.length;
  const move = (offset: number) => setIndex((current) => (current + offset + count) % count);

  return (
    <section
      className={styles.deck}
      aria-label="Sample Wrapped cards"
      aria-roledescription="carousel"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") move(-1);
        if (event.key === "ArrowRight") move(1);
      }}
    >
      <div
        className={styles.stack}
        onPointerDown={(event) => {
          start.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          start.current = null;
        }}
        onPointerUp={(event) => {
          if (start.current === null) return;
          const delta = event.clientX - start.current;
          if (Math.abs(delta) > 45) move(delta < 0 ? 1 : -1);
          start.current = null;
        }}
      >
        {preview.samples.map((sample, i) => (
          <Image
            key={sample.file}
            className={styles.card}
            src={`/wrapped/${sample.file}.webp`}
            alt={sample.alt}
            width={864}
            height={1080}
            unoptimized
            draggable={false}
            aria-hidden={i !== index}
            data-depth={(i - index + count) % count}
          />
        ))}
      </div>
      <div className={styles.controls}>
        <button type="button" aria-label="Previous sample" onClick={() => move(-1)}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
        </button>
        <span aria-live="polite" aria-atomic="true">
          Sample {index + 1} of {count}
          <span className="visually-hidden">. {preview.samples[index]?.alt}</span>
        </span>
        <button type="button" aria-label="Next sample" onClick={() => move(1)}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 12h16m-7-7 7 7-7 7" />
          </svg>
        </button>
      </div>
    </section>
  );
}

export function WrappedPreview() {
  return (
    <div className={styles.frame}>
      <AccountGate next={WRAPPED_PATH}>
        {() => (
          <div className={styles.layout}>
            <div className={styles.intro}>
              <h1>
                {preview.title} <em>{preview.emphasis}</em>
              </h1>
              <p>{preview.intro}</p>
            </div>
            <SampleDeck />
            <div className={styles.setup}>
              <ol>
                <li>
                  <p>{preview.install}</p>
                  <CopyCommand align="stretch" command={INSTALL_COMMAND} />
                </li>
                <li>
                  <p>{preview.ask}</p>
                  <CopyCommand align="stretch" command={wrapped.sayPhrase} phoneMessage={preview.copied} />
                </li>
              </ol>
              <p>{preview.finish}</p>
            </div>
          </div>
        )}
      </AccountGate>
    </div>
  );
}
