import { Hono } from "hono";
import {
  getPendingOpenInvoices,
  getCreditNotes,
  fifoPreviewController,
  manualPreviewController,
  getCurrenciesController,
  HttpError,
  createBatch,
  listOpenBatches,
  loadBatch,
  payLeg,
  loadIntentView,
  discardBatch,
} from "../../crud/collectionController";
import { getUserId } from "../../lib/utils";
const router = new Hono();

router.get(`/get_pending_open_invoices`, async (c) => {
  try {
    const companyId = String(
      c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
    );

    const userId = await getUserId(c);

    const take = Number(c.req.query("take")) || undefined;
    const skip = Number(c.req.query("skip")) || undefined;

    const search = c.req.query("search") ?? "";

    const result = await getPendingOpenInvoices(
      userId,
      companyId,
      take,
      skip,
      search,
    );

    return c.json({
      message: "Fetched Pending Open Invoices",
      result,
    });
  } catch (e: any) {
    return c.json(
      {
        message: e.message,
        result: null,
      },
      400,
    );
  }
});

router.get(`/get_credit_notes`, async (c) => {
  try {
    const companyId = String(
      c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
    );

    const userId = await getUserId(c);

    const result = await getCreditNotes(userId, companyId);

    return c.json({
      message: "Fetched Credit Notes",
      result,
    });
  } catch (e: any) {
    return c.json(
      {
        message: e.message,
        result: null,
      },
      400,
    );
  }
});

router.post("/fifo_preview", async (c) => {
  try {
    const companyId = String(
      c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
    );

    const userId = await getUserId(c);

    const body = await c.req.json();

    const result = await fifoPreviewController(
      userId,
      companyId,
      body.payments ?? [],
      body.creditNotes ?? [],
    );

    return c.json({
      message: "FIFO preview generated",
      result,
    });
  } catch (e: any) {
    return c.json(
      {
        message: e.message,
        result: null,
      },
      400,
    );
  }
});

router.post("/manual_preview", async (c) => {
  try {
    const companyId = String(
      c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
    );

    const userId = await getUserId(c);

    const body = await c.req.json();

    const result = await manualPreviewController(
      userId,
      companyId,
      body.invoices,
      body.creditNotes ?? [],
    );

    return c.json({
      message: "Manual preview generated.",
      result,
    });
  } catch (e: any) {
    return c.json(
      {
        message: e.message,
        result: null,
      },
      400,
    );
  }
});

router.get("/currencies", async (c) => {
  try {
    const companyId = String(
      c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "",
    );

    const result = await getCurrenciesController(companyId);

    return c.json({
      message: "Currencies fetched successfully.",
      result,
    });
  } catch (e: any) {
    return c.json(
      {
        message: e.message,
        result: null,
      },
      400,
    );
  }
});

const companyOf = (c: any) =>
  String(c.get("companyId") ?? process.env.DEFAULT_COMPANY ?? "");

const handle =
  (fn: (c: any, userId: number, companyId: string) => Promise<any>) =>
  async (c: any) => {
    try {
      const userId = await getUserId(c);
      const data = await fn(c, userId, companyOf(c));
      return c.json({ message: "ok", result: data }, 200);
    } catch (e: any) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      return c.json(
        {
          message: e?.message ?? "Something went wrong",
          result: e?.data ?? null,
        },
        status,
      );
    }
  };

// Create the plan from the reviewed preview request
router.post(
  "/batch",
  handle(async (c, u, co) => createBatch(co, u, await c.req.json())),
);

// Banner on the collection page
router.get(
  "/batch/open",
  handle(async (_c, u, co) => listOpenBatches(co, u)),
);

router.get(
  "/batch/:id",
  handle(async (c, u, co) => {
    const batch = await loadBatch(co, u, c.req.param("id"));
    if (!batch) throw new HttpError(404, "Payment not found");
    return batch;
  }),
);

// Start one currency leg and get the Whish link
router.post(
  "/batch/:id/pay",
  handle(async (c, u, co) => {
    const { code } = await c.req.json();
    return payLeg(co, u, c.req.param("id"), code);
  }),
);

router.post(
  "/batch/:id/discard",
  handle((c, u, co) => discardBatch(co, u, c.req.param("id"))),
);

// Result page polls this
router.get(
  "/intent/:id",
  handle(async (c, u, co) => loadIntentView(co, u, c.req.param("id"))),
);

export default router;
