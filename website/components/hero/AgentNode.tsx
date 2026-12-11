import Image from "next/image";
import type { CSSProperties, Ref } from "react";
import type { Agent } from "@/lib/hero/data";
import styles from "./AgentNode.module.css";

export const agentClasses = {
  working: styles.working!,
  limited: styles.limited!,
  held: styles.held!,
  placed: styles.placed!,
};

type Props = {
  agent: Agent;
  /** px from the hero centre at reference size, for each orbit layout: [desktop, tablet] */
  orbits: readonly (readonly [number, number])[];
  ref?: Ref<HTMLDivElement>;
};

/** One agent's jack: a ring the cord plugs into, the agent's logo and a "limit" tag. Decorative. */
export function AgentNode({ agent, orbits, ref }: Props) {
  const [desktop, tablet] = orbits;
  const style = {
    "--desktop-x": desktop?.[0],
    "--desktop-y": desktop?.[1],
    "--tablet-x": tablet?.[0],
    "--tablet-y": tablet?.[1],
  } as CSSProperties;
  const className = [styles.agent, agent.mono && styles.mono].filter(Boolean).join(" ");
  return (
    <div ref={ref} className={className} style={style} title={agent.name} data-agent={agent.id}>
      <Image
        className={styles.icon}
        src={agent.icon}
        alt=""
        width={34}
        height={34}
        draggable={false}
        unoptimized
      />
      <span className={styles.tag}>limit</span>
    </div>
  );
}
