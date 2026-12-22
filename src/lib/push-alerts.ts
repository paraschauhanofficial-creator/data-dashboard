import { deliveryRisks } from "@/lib/pipeline";
import { pendingRequests } from "@/lib/access-requests";
import { pushAlerts } from "@/lib/push";

// Pushes overdue / at-risk deliveries and access requests that are new since
// the last check. Called from SyncHub's check-in (at most every 10 minutes)
// and right away when someone asks for access. Never throws.
export async function checkPushAlerts(force = false) {
  try {
    await pushAlerts(
      async () => {
        const [risky, asking] = await Promise.all([deliveryRisks().catch(() => []), pendingRequests().catch(() => [])]);
        const label = (x: (typeof risky)[number]) => `${x.no} ${x.name}`;
        return {
          overdue: risky.filter((x) => x.risk?.level === "overdue").map(label),
          risk: risky.filter((x) => x.risk?.level === "risk").map(label),
          requests: asking.map((x) => x.email),
        };
      },
      { force }
    );
  } catch {
    // Pushes are best effort.
  }
}
