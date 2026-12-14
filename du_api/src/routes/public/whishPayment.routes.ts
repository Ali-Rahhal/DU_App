import { Context, Hono } from "hono";
import { settleIntent } from "../../lib/whishPoller";
const router = new Hono();

router.get("/payment/whish/success/:companyId", (c) =>
  handleWhishCallback(c.req.param("companyId"), c.req.query("externalId")!, c),
);
router.get("/payment/whish/failure/:companyId", (c) =>
  handleWhishCallback(c.req.param("companyId"), c.req.query("externalId")!, c),
);

async function handleWhishCallback(
  companyId: string,
  externalId: string,
  c: Context,
) {
  if (externalId)
    await settleIntent(companyId, externalId).catch(console.error);
  return c.text("OK", 200); // always acknowledge; the poller covers failures
}

export default router;
