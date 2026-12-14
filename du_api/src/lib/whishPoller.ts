import { postCollection } from "../crud/collectionController";
import { getPrisma } from "./prisma";
import { getWhishStatus } from "./whish";

const COMPANIES = (process.env.COMPANY_IDS ?? "SADCO").split(",");
let running = false;

export function startWhishPoller() {
  setInterval(async () => {
    if (running) return; // skip if the last run is still going
    running = true;
    try {
      for (const companyId of COMPANIES) {
        const rows = await getPrisma(companyId).$queryRaw<{ id: string }[]>`
          SELECT id FROM dbo.payment_intent
          WHERE method = 'whish' AND status = 'pending'
            AND created_at < DATEADD(MINUTE, -1, GETDATE())
        `;
        for (const r of rows) {
          await settleIntent(companyId, r.id).catch(console.error);
        }
      }
    } finally {
      running = false;
    }
  }, 2 * 60_000);
}

export async function settleIntent(companyId: string, externalId: string) {
  const prisma = getPrisma(companyId);

  const [intent] = await prisma.$queryRaw<any[]>`
    SELECT id, currency, amount, status, created_at, allocation_json, client_code, web_account_id
    FROM dbo.payment_intent WHERE id = ${externalId}
  `;
  if (!intent || intent.status !== "pending") return; // already settled or claimed

  const check = await getWhishStatus(companyId, intent.currency, externalId);
  if (!check.ok) return; // unknown: leave pending

  const expired =
    Date.now() - new Date(intent.created_at).getTime() > 15 * 60_000;

  if (check.collectStatus === "success") {
    // Claim: only one worker can move pending → processing
    const claimed = await prisma.$executeRaw`
      UPDATE dbo.payment_intent SET status = 'processing', updated_at = GETDATE()
      WHERE id = ${externalId} AND status = 'pending'
    `;
    if (claimed !== 1) return;

    try {
      await postCollection(companyId, intent); // see step 7
      await prisma.$executeRaw`
        UPDATE dbo.payment_intent SET status = 'paid', paid_at = GETDATE(), updated_at = GETDATE()
        WHERE id = ${externalId}
      `;
    } catch (err) {
      // Money was received but posting failed: keep it visible and refund or retry
      await prisma.$executeRaw`
        UPDATE dbo.payment_intent SET status = 'paid_unposted',
          failure_reason = ${String(err).slice(0, 500)}, updated_at = GETDATE()
        WHERE id = ${externalId}
      `;
      console.error("Whish paid but posting failed", externalId, err);
    }
    return;
  }

  if (
    check.collectStatus === "failed" ||
    (check.collectStatus === "pending" && expired)
  ) {
    await prisma.$executeRaw`
      UPDATE dbo.payment_intent SET status = 'failed', updated_at = GETDATE()
      WHERE id = ${externalId} AND status = 'pending'
    `;
  }
}
