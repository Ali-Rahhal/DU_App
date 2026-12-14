import { serve } from "@hono/node-server";
import { Hono } from "hono";
import tokenAuth from "./lib/tokenAuth";
import { cors } from "hono/cors";
import { getCookie } from "hono/cookie";
import { compress } from "hono/compress";

import authPrivateRoutes from "./routes/private/auth.routes";
import authPublicRoutes from "./routes/public/auth.routes";
import childAccountRoutes from "./routes/private/childAccount.routes";
import usersRoutes from "./routes/private/users.routes";
import surveyRoutes from "./routes/private/survey.routes";
import complaintRoutes from "./routes/private/complaint.routes";
import promotionRoutes from "./routes/private/promotion.routes";
import orderRoutes from "./routes/private/orders.routes";
import productRoutes from "./routes/private/products.routes";
import otherPrivateRoutes from "./routes/private/other.routes";
import otherPublicRoutes from "./routes/public/other.routes";
import cartAndFavRoutes from "./routes/private/cartAndFav.routes";
import restockAndAlternativesRoutes from "./routes/private/restockAndAlternatives.routes";
import expiryDealRoutes from "./routes/private/expiryDeal.routes";
import fidelityRoutes from "./routes/private/fidelity.routes";
import aiRoutes from "./routes/private/ai.routes";
import returnRoutes from "./routes/private/returns.routes";
import collectionRoutes from "./routes/private/collection.routes";
import licenseRoutes from "./routes/public/license.routes";
import whishPaymentRoutes from "./routes/public/whishPayment.routes";

import { licenseMiddleware } from "./middleware/licenseMiddleware";
import { startWhishPoller } from "./lib/whishPoller";

//@ts-ignore
BigInt.prototype.toJSON = function () {
  return this.toString();
};
const PUBLIC_API = "/api";
const PRIVATE_API = "/api/auth";
const app = new Hono();

// app.use(
//   "/api/*",
//   cors({
//     origin: (origin: string) => {
//       return origin;
//     },
//     maxAge: 600,
//     credentials: true,
//   }),
// );

app.use(
  "/api/*",
  cors({
    origin: [
      ////dev:
      "http://localhost:5006",
      ////quayo du server:
      // "https://testportal.quayomobility.com/",
      // "http://159.195.23.130:5006",
      // "http://localhost:5006",
      ////quayo vitalait server:
      // "http://159.195.23.130:5008",
      // "http://localhost:5008",
      ////quayo du server(simple version):
      // "https://portal.quayomobility.com/",
      // "http://159.195.23.130:5010",
      // "http://localhost:5010",
      ////du Server:
      // "https://duquayo-test.d-union.com",
      // "https://duquayo-test.d-union.com:5004",
      // "http://192.168.160.18:5005",
      // "http://localhost:5005",
    ],
    credentials: true,
    maxAge: 600,
  }),
);

app.route(`${PUBLIC_API}/license`, licenseRoutes);

app.use(`${PUBLIC_API}/*`, async (c, next) => {
  const companyId = getCookie(c, "companyIdCustomerPortalApp");

  if (!companyId) {
    c.set("companyId", process.env.DEFAULT_COMPANY);
  } else {
    c.set("companyId", companyId);
  }

  await next();
});

async function authMiddleware(c, next) {
  const companyId = String(
    c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
  );
  const token = getCookie(c, "authCustomerPortalApp");

  if (!token) return c.json({ message: "Not Authorized", result: null }, 401);
  const { userId, portalUserId } = await tokenAuth(token, companyId);
  if (!userId) return c.json({ message: "Invalid token", result: null }, 401);
  c.req.user_id = userId;
  c.req.portal_user_id = portalUserId;
  await next();
}

app.use("*", compress());
app.route(`${PUBLIC_API}`, whishPaymentRoutes);
app.use(`${PRIVATE_API}/*`, authMiddleware);

app.use("*", licenseMiddleware);

app.route(`${PUBLIC_API}`, authPublicRoutes);
app.route(`${PUBLIC_API}`, otherPublicRoutes);

app.route(`${PRIVATE_API}`, authPrivateRoutes);
app.route(`${PRIVATE_API}`, productRoutes);
app.route(`${PRIVATE_API}`, cartAndFavRoutes);
app.route(`${PRIVATE_API}`, otherPrivateRoutes);
app.route(`${PRIVATE_API}`, promotionRoutes);
app.route(`${PRIVATE_API}`, orderRoutes);
app.route(`${PRIVATE_API}/users`, usersRoutes);
//app.route(`${PRIVATE_API}/child`, childAccountRoutes);
app.route(`${PRIVATE_API}/survey`, surveyRoutes);
app.route(`${PRIVATE_API}/complaint`, complaintRoutes);
app.route(`${PRIVATE_API}/restockAndAlt`, restockAndAlternativesRoutes);
app.route(`${PRIVATE_API}/expiryDeal`, expiryDealRoutes);
app.route(`${PRIVATE_API}/fidelity`, fidelityRoutes);
app.route(`${PRIVATE_API}/ai`, aiRoutes);
app.route(`${PRIVATE_API}/returns`, returnRoutes);
app.route(`${PRIVATE_API}/collection`, collectionRoutes);

// server ./images folder
// app.use(
//   "/images/*",
//   serveStatic({
//     root: "../images",
//   })
// );

const port = Number(process.env.PORT) || 5003;

console.log(`Server is running on port ${port}`);

startWhishPoller();

serve({
  fetch: app.fetch,
  port,
});
