import { execFileSync } from "node:child_process";

const action = process.argv[2];
if (!["on", "off", "status"].includes(action)) {
  console.error("Usage: node scripts/trial-toggle.mjs on|off|status");
  process.exit(1);
}

let token = process.env.TRIAL_ADMIN_TOKEN?.trim();
if (!token) {
  try {
    token = execFileSync("security", ["find-generic-password", "-s", "translate-trial-admin", "-w"], {
      encoding: "utf8",
    }).trim();
  } catch {
    console.error("找不到试用管理令牌。");
    process.exit(1);
  }
}

if (action === "status") {
  const response = await fetch("https://translate-trial.zhyyyy.workers.dev/v1/status?installationId=status-check-000000");
  console.log(JSON.stringify(await response.json(), null, 2));
  process.exit(response.ok ? 0 : 1);
}

const response = await fetch("https://translate-trial.zhyyyy.workers.dev/admin/status", {
  method: "POST",
  headers: { "authorization": `Bearer ${token}`, "content-type": "application/json" },
  body: JSON.stringify({ enabled: action === "on" }),
});
console.log(JSON.stringify(await response.json()));
process.exit(response.ok ? 0 : 1);
