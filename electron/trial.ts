import { createHash } from "node:crypto";
import os from "node:os";

export const TRIAL_SERVER_URL = process.env.TRIAL_SERVER_URL?.trim() ||
  "https://translate-trial.zhyyyy.workers.dev";

export function trialInstallationId() {
  return createHash("sha256")
    .update(`${os.hostname()}:${os.userInfo().username}:translate-trial-v1`)
    .digest("hex")
    .slice(0, 32);
}

function installationId() {
  return trialInstallationId();
}

export type TrialLease = {
  key: string;
  leaseId: string;
  maxSessionSeconds: number;
  remainingSeconds: number;
};

export async function requestTrialLease(): Promise<TrialLease> {
  const response = await fetch(`${TRIAL_SERVER_URL}/v1/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ installationId: installationId() }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json() as Partial<TrialLease> & { error?: string };
  if (!response.ok || !data.key || !data.leaseId)
    throw new Error(data.error || "免费试用服务暂时不可用，请稍后重试。");
  return data as TrialLease;
}

export async function endTrialLease(lease: TrialLease, elapsedSeconds: number) {
  try {
    await fetch(`${TRIAL_SERVER_URL}/v1/end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        installationId: installationId(),
        leaseId: lease.leaseId,
        elapsedSeconds: Math.max(0, Math.ceil(elapsedSeconds)),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    /* A later trial request settles an unfinished lease server-side. */
  }
}
