import { Skeleton } from "@/components/dashboard/Panel";
import styles from "@/components/dashboard/Dashboard.module.css";

export default function Loading() {
  return (
    <div className={styles.page}>
      <Skeleton rows={2} label="Loading your dashboard" />
    </div>
  );
}
