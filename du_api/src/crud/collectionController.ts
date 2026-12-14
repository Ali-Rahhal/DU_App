import { randomUUID } from "crypto";
import { getPrisma } from "../lib/prisma";
import { settleIntent } from "../lib/whishPoller";
import { createWhishPayment } from "../lib/whish";

const payableInvoiceWhere = (
  clientCode: string,
  companyId: string,
  search = "",
) => ({
  client_code: clientCode,
  is_active: true,

  ...(companyId === "SADCO"
    ? { invoice_type_id: { in: [1] } }
    : { invoice_type_id: { notIn: [30] } }),

  // base or VAT still due
  OR: [{ remaining_amount: { gt: 0 } }, { vat_remaining_amount: { gt: 0 } }],

  ...(search && {
    transaction_header_code: { contains: search },
  }),
});

// USD value of a positive amount, 0 otherwise
const usdDue = (amount: number, ratio: number) =>
  amount > 0 ? amount / ratio : 0;

// Treat tiny leftovers as fully paid
const dropDust = (amount: number, dead: number) =>
  amount <= dead ? 0 : amount;

// invoice/credit id -> open plan holding it
const reservedMap = async (companyId: string, userId: number) => {
  const prisma = getPrisma(companyId);
  const rows = await activeBatchRows(companyId, userId, prisma);
  const map: Record<string, { batchId: string; code: string }> = {};

  for (const r of rows) {
    const view = await loadBatchView(companyId, r);
    if (view.complete) continue;

    const ids = [
      ...JSON.parse(r.invoice_ids_json),
      ...JSON.parse(r.credit_ids_json),
    ];
    for (const id of ids) {
      map[String(id)] = { batchId: r.id, code: r.id.slice(0, 8).toUpperCase() };
    }
  }
  return map;
};

const getPendingOpenInvoices = async (
  userId: number,
  companyId: string,
  take = 20,
  skip = 0,
  search = "",
) => {
  const prisma = getPrisma(companyId);

  const user = await prisma.web_accounts.findUnique({
    where: {
      id: userId,
    },
    select: {
      code: true,
    },
  });

  if (!user) {
    throw new Error("User not found.");
  }

  const currencies = await prisma.currency.findMany({
    select: {
      currency_code: true,
      symbol: true,
    },
  });
  const currencySymbolMap = Object.fromEntries(
    currencies.map((x) => [x.currency_code, x.symbol]),
  );

  const whereCondition = payableInvoiceWhere(user.code, companyId, search);

  const [total, invoices, reserved] = await Promise.all([
    prisma.open_invoice.count({ where: whereCondition }),
    prisma.open_invoice.findMany({
      where: whereCondition,
      select: {
        open_invoice_id: true,
        transaction_header_code: true,
        invoice_type_id: true,
        invoice_date: true,
        due_date: true,
        invoice_amount: true,
        remaining_amount: true,
        currency_code: true,
        vat_invoice_amount: true,
        vat_remaining_amount: true,
        vat_currency_code: true,
      },
      orderBy: { invoice_date: "asc" },
      skip,
      take,
    }),
    reservedMap(companyId, userId),
  ]);

  const formattedInvoices = invoices.map((invoice) => ({
    ...invoice,
    currency_symbol:
      currencySymbolMap[invoice.currency_code] || invoice.currency_code,
    vat_currency_symbol:
      currencySymbolMap[invoice.vat_currency_code] || invoice.vat_currency_code,
  }));

  return {
    data: formattedInvoices,
    total,
    reserved,
  };
};
const getCreditNotes = async (userId: number, companyId: string) => {
  const prisma = getPrisma(companyId);

  const user = await prisma.web_accounts.findUnique({
    where: {
      id: userId,
    },
    select: {
      code: true,
    },
  });

  if (!user) {
    throw new Error("User not found.");
  }

  const currencies = await prisma.currency.findMany({
    select: {
      currency_code: true,
      symbol: true,
      ratio: true,
    },
  });

  const currencyMap = Object.fromEntries(
    currencies.map((x) => [
      x.currency_code,
      {
        symbol: x.symbol,
        ratio: Number(x.ratio),
      },
    ]),
  );

  const creditNotes = await prisma.open_invoice.findMany({
    where: {
      client_code: user.code,

      is_active: true,

      ...(companyId !== "SADCO" && {
        invoice_type_id: {
          in: [30],
        },
      }),

      ...(companyId === "SADCO" && {
        invoice_type_id: {
          in: [1, 2],
        },
      }),

      remaining_amount: {
        lt: 0,
      },
    },

    orderBy: {
      invoice_date: "asc",
    },

    select: {
      open_invoice_id: true,

      transaction_header_code: true,

      invoice_date: true,

      due_date: true,

      invoice_amount: true,

      remaining_amount: true,

      currency_code: true,

      equivalent_amount_usd: true,
    },
  });

  const data = creditNotes.map((note) => {
    const ratio = currencyMap[note.currency_code]?.ratio ?? 1;
    const symbol =
      currencyMap[note.currency_code]?.symbol ?? note.currency_code;

    const remainingOriginal = Math.abs(Number(note.remaining_amount));

    const remainingUSD =
      note.equivalent_amount_usd != null
        ? Math.abs(Number(note.equivalent_amount_usd))
        : Number((remainingOriginal / ratio).toFixed(2));

    const invoiceOriginal = Math.abs(Number(note.invoice_amount));

    const invoiceUSD =
      note.equivalent_amount_usd != null
        ? Math.abs(Number(note.equivalent_amount_usd))
        : Number((invoiceOriginal / ratio).toFixed(2));

    return {
      open_invoice_id: Number(note.open_invoice_id),

      transaction_header_code: note.transaction_header_code,

      invoice_date: note.invoice_date,

      due_date: note.due_date,

      currency: note.currency_code,

      currency_symbol: symbol,

      invoice_amount: invoiceOriginal,

      invoice_amount_usd: Number(invoiceUSD.toFixed(2)),

      remaining_amount: remainingOriginal,

      remaining_amount_usd: Number(remainingUSD.toFixed(2)),
    };
  });

  return {
    total: data.length,

    total_credit_usd: Number(
      data.reduce((sum, x) => sum + x.remaining_amount_usd, 0).toFixed(2),
    ),

    data,
  };
};

const fifoPreviewController = async (
  userId: number,
  companyId: string,
  payments: {
    amount: number;
    currency: string;
  }[],
  creditNotes: {
    open_invoice_id: number;
    amount?: number;
  }[],
) => {
  const prisma = getPrisma(companyId);

  /*
  =====================================================
  USER
  =====================================================
  */

  const user = await prisma.web_accounts.findUnique({
    where: {
      id: userId,
    },
    select: {
      code: true,
    },
  });

  if (!user) {
    throw new Error("User not found");
  }

  /*
  =====================================================
  LOAD CURRENCIES
  =====================================================
  */

  const currencies = await prisma.currency.findMany({
    select: {
      currency_code: true,
      ratio: true,
      symbol: true,
      dead_amount: true,
    },
  });

  const currencyRatioMap: Record<string, number> = {};
  const currencySymbolMap: Record<string, string> = {};
  const currencyDeadMap: Record<string, number> = {};

  for (const currency of currencies) {
    const ratio = Number(currency.ratio);

    if (!ratio || ratio <= 0) {
      throw new Error(
        `Invalid currency ratio ${currencySymbolMap[currency.currency_code]}`,
      );
    }

    currencyRatioMap[currency.currency_code] = ratio;
    currencySymbolMap[currency.currency_code] = currency.symbol;
    currencyDeadMap[currency.currency_code] = Number(currency.dead_amount);
  }

  /*
  =====================================================
  VALIDATE PAYMENTS
  =====================================================
  */

  for (const payment of payments) {
    if (payment.amount <= 0) {
      throw new Error("Payment amount must be positive.");
    }

    if (!currencyRatioMap[payment.currency]) {
      throw new Error(`Currency ${payment.currency} does not exist.`);
    }
  }

  /*
  =====================================================
  CASH POOL
  =====================================================
  */

  type CashPoolItem = {
    currency: string;
    currency_symbol: string;
    ratio: number;

    original_amount: number;
    usd_remaining: number;
  };

  const cashPool: CashPoolItem[] = [];

  let requestedCashUSD = 0;

  for (const payment of payments) {
    const ratio = currencyRatioMap[payment.currency];

    const usd = Number(payment.amount) / ratio;

    requestedCashUSD += usd;

    cashPool.push({
      currency: payment.currency,

      currency_symbol: currencySymbolMap[payment.currency],

      ratio,

      original_amount: Number(payment.amount),

      usd_remaining: usd,
    });
  }

  /*
  =====================================================
  LOAD CREDIT NOTES
  =====================================================
  */

  const creditIds = creditNotes.map((x) => x.open_invoice_id);

  const dbCreditNotes =
    creditIds.length === 0
      ? []
      : await prisma.open_invoice.findMany({
          where: {
            client_code: user.code,

            open_invoice_id: {
              in: creditIds,
            },

            ...(companyId !== "SADCO" && {
              invoice_type_id: {
                in: [30],
              },
            }),
            ...(companyId === "SADCO" && {
              invoice_type_id: {
                in: [1, 2],
              },
            }),

            remaining_amount: {
              lt: 0,
            },

            is_active: true,
          },

          select: {
            open_invoice_id: true,

            transaction_header_code: true,

            remaining_amount: true,

            currency_code: true,
          },
        });

  if (dbCreditNotes.length !== creditNotes.length) {
    throw new Error("One or more credit notes were not found.");
  }

  /*
  =====================================================
  CREDIT POOL
  =====================================================
  */

  type CreditPoolItem = {
    open_invoice_id: bigint;

    transaction_header_code: string;

    currency: string;

    currency_symbol: string;

    ratio: number;

    original_remaining: number;

    usd_remaining: number;
  };

  const creditPool: CreditPoolItem[] = [];

  let requestedCreditUSD = 0;

  for (const credit of dbCreditNotes) {
    const ratio = currencyRatioMap[credit.currency_code];

    if (!ratio) {
      throw new Error(
        `Missing ratio ${currencySymbolMap[credit.currency_code]}`,
      );
    }

    const requested = creditNotes.find(
      (x) => BigInt(x.open_invoice_id) === credit.open_invoice_id,
    )?.amount;

    const absoluteOriginal = Math.abs(Number(credit.remaining_amount));

    // Requested amount is USD
    const requestedUSD =
      requested !== undefined ? Math.abs(requested) : undefined;

    // Convert requested USD into credit currency
    const requestedOriginal =
      requestedUSD !== undefined ? requestedUSD * ratio : undefined;

    const originalAvailable =
      requestedOriginal !== undefined
        ? Math.min(absoluteOriginal, requestedOriginal)
        : absoluteOriginal;

    const usdAvailable = originalAvailable / ratio;

    requestedCreditUSD += usdAvailable;

    creditPool.push({
      open_invoice_id: credit.open_invoice_id,

      transaction_header_code: credit.transaction_header_code,

      currency: credit.currency_code,

      currency_symbol: currencySymbolMap[credit.currency_code],

      ratio,

      original_remaining: originalAvailable,

      usd_remaining: usdAvailable,
    });
  }

  /*
  =====================================================
  LOAD OPEN INVOICES
  =====================================================
  */

  const invoices = await prisma.open_invoice.findMany({
    where: payableInvoiceWhere(user.code, companyId),

    orderBy: {
      invoice_date: "asc",
    },

    select: {
      open_invoice_id: true,

      transaction_header_code: true,

      remaining_amount: true,
      currency_code: true,

      vat_remaining_amount: true,
      vat_currency_code: true,

      invoice_date: true,
    },
  });

  /*
  =====================================================
  RESULT HOLDERS
  =====================================================
  */

  const allocations: any[] = [];

  const appliedCredits: any[] = [];

  let usedCreditUSD = 0;

  let usedCashUSD = 0;

  let totalVatAppliedUSD = 0;

  /*
  =====================================================
  FIFO ALLOCATION
  =====================================================
  */

  for (const invoice of invoices) {
    const availableCreditUSD = creditPool.reduce(
      (sum, credit) => sum + credit.usd_remaining,
      0,
    );

    const availableCashUSD = cashPool.reduce(
      (sum, cash) => sum + cash.usd_remaining,
      0,
    );

    if (availableCreditUSD + availableCashUSD <= 0) {
      break;
    }

    const baseRatio = currencyRatioMap[invoice.currency_code];
    const vatCode = invoice.vat_currency_code ?? invoice.currency_code;
    const vatRatio = currencyRatioMap[vatCode] ?? 1;

    const baseDueUSD = usdDue(Number(invoice.remaining_amount), baseRatio);
    const vatDueUSD = usdDue(
      Number(invoice.vat_remaining_amount ?? 0),
      vatRatio,
    );

    // Credit and cash draw from base + VAT together
    let invoiceRemainingUSD = baseDueUSD + vatDueUSD;

    if (invoiceRemainingUSD <= 0) {
      continue;
    }

    let invoiceCreditUsedUSD = 0;

    let invoiceCashUsedUSD = 0;

    /*
    -----------------------------------------------------
    APPLY CREDIT FIRST
    -----------------------------------------------------
    */

    for (const credit of creditPool) {
      if (invoiceRemainingUSD <= 0) {
        break;
      }

      if (credit.usd_remaining <= 0) {
        continue;
      }

      const usedUSD = Math.min(invoiceRemainingUSD, credit.usd_remaining);

      credit.usd_remaining -= usedUSD;

      credit.original_remaining = Number(
        (credit.usd_remaining * credit.ratio).toFixed(2),
      );

      invoiceRemainingUSD -= usedUSD;

      invoiceCreditUsedUSD += usedUSD;

      usedCreditUSD += usedUSD;

      /*
      Merge same credit note
      */

      const existingCredit = appliedCredits.find(
        (x) => x.open_invoice_id === credit.open_invoice_id,
      );
      const isLBP =
        companyId === "SADCO"
          ? credit.currency === "1"
          : credit.currency === "MOH_LBP";
      const allocatedAmount = Number(
        (usedUSD * credit.ratio).toFixed(isLBP ? 0 : 2),
      );

      const allocatedUSD = Number(usedUSD.toFixed(2));

      if (existingCredit) {
        existingCredit.allocated_amount = Number(
          (existingCredit.allocated_amount + allocatedAmount).toFixed(2),
        );

        existingCredit.allocated_usd = Number(
          (existingCredit.allocated_usd + allocatedUSD).toFixed(2),
        );
      } else {
        appliedCredits.push({
          open_invoice_id: credit.open_invoice_id,

          transaction_header_code: credit.transaction_header_code,

          currency: credit.currency_symbol,

          allocated_amount: allocatedAmount,

          allocated_usd: allocatedUSD,
        });
      }
    }

    /*
    -----------------------------------------------------
    APPLY CASH AFTER CREDIT
    -----------------------------------------------------
    */

    for (const cash of cashPool) {
      if (invoiceRemainingUSD <= 0) {
        break;
      }

      if (cash.usd_remaining <= 0) {
        continue;
      }

      const usedUSD = Math.min(invoiceRemainingUSD, cash.usd_remaining);

      cash.usd_remaining -= usedUSD;

      invoiceRemainingUSD -= usedUSD;

      invoiceCashUsedUSD += usedUSD;

      usedCashUSD += usedUSD;
    }

    /*
    -----------------------------------------------------
    INVOICE RESULT
    -----------------------------------------------------
    */

    const totalUsedUSD = invoiceCreditUsedUSD + invoiceCashUsedUSD;

    if (totalUsedUSD <= 0) {
      continue;
    }

    // Base first, remainder goes to VAT
    const baseAppliedUSD = Math.min(baseDueUSD, totalUsedUSD);
    const vatAppliedUSD = totalUsedUSD - baseAppliedUSD;

    totalVatAppliedUSD += vatAppliedUSD;

    const baseRemainingFinal = dropDust(
      Math.max(0, baseDueUSD - baseAppliedUSD) * baseRatio,
      currencyDeadMap[invoice.currency_code] ?? 0,
    );

    const vatRemainingFinal =
      vatDueUSD > 0
        ? dropDust(
            Math.max(0, vatDueUSD - vatAppliedUSD) * vatRatio,
            currencyDeadMap[vatCode] ?? 0,
          )
        : 0;

    const isLBP =
      companyId === "SADCO"
        ? invoice.currency_code === "1"
        : invoice.currency_code === "MOH_LBP";

    allocations.push({
      open_invoice_id: invoice.open_invoice_id,
      transaction_header_code: invoice.transaction_header_code,

      currency: currencySymbolMap[invoice.currency_code],
      vat_currency: currencySymbolMap[vatCode],

      credit_used_usd: Number(invoiceCreditUsedUSD.toFixed(2)),
      cash_used_usd: Number(invoiceCashUsedUSD.toFixed(2)),

      allocated_usd: Number(totalUsedUSD.toFixed(2)),
      allocated_amount: Number(
        (totalUsedUSD * baseRatio).toFixed(isLBP ? 0 : 2),
      ),

      base_applied_usd: Number(baseAppliedUSD.toFixed(2)),
      vat_applied_usd: Number(vatAppliedUSD.toFixed(2)),

      remaining_after_payment: Number(
        baseRemainingFinal.toFixed(isLBP ? 0 : 2),
      ),
      remaining_after_payment_usd: Number(
        (baseRemainingFinal / baseRatio).toFixed(2),
      ),

      vat_remaining_after_payment: Number(
        vatRemainingFinal.toFixed(isLBP ? 0 : 2),
      ),
      vat_remaining_after_payment_usd: Number(
        (vatRemainingFinal / vatRatio).toFixed(2),
      ),
    });
  }

  /*
  =====================================================
  UNUSED AMOUNTS
  =====================================================
  */

  const unusedCreditUSD = creditPool.reduce(
    (sum, credit) => sum + credit.usd_remaining,
    0,
  );

  const unusedCashUSD = cashPool.reduce(
    (sum, cash) => sum + cash.usd_remaining,
    0,
  );

  /*
=====================================================
CASH USAGE SUMMARY (PROPORTIONAL)
=====================================================
*/

  const totalRequestedCashUSD = cashPool.reduce(
    (sum, cash) => sum + cash.original_amount / cash.ratio,
    0,
  );

  const cash_usage = cashPool
    .map((cash) => {
      if (usedCashUSD <= 0 || totalRequestedCashUSD <= 0) {
        return null;
      }

      const cashShare =
        cash.original_amount / cash.ratio / totalRequestedCashUSD;

      const usedUSD = usedCashUSD * cashShare;

      const isLBP =
        companyId === "SADCO"
          ? cash.currency === "1"
          : cash.currency === "MOH_LBP";

      return {
        currency: cash.currency,

        currency_symbol: cash.currency_symbol,

        used_usd: Number(usedUSD.toFixed(2)),

        used_amount: Number((usedUSD * cash.ratio).toFixed(isLBP ? 0 : 2)),
      };
    })
    .filter(Boolean);

  /*
  =====================================================
  FINAL RESPONSE
  =====================================================
  */

  return {
    /*
      Everything the user entered
    */
    requested_usd: Number((requestedCashUSD + requestedCreditUSD).toFixed(2)),

    /*
      Actually consumed
    */
    credit_used_usd: Number(usedCreditUSD.toFixed(2)),

    cash_used_usd: Number(usedCashUSD.toFixed(2)),

    used_usd: Number((usedCreditUSD + usedCashUSD).toFixed(2)),

    vat_used_usd: Number(totalVatAppliedUSD.toFixed(2)),

    /*
      Remaining customer balance
    */
    unused_usd: Number((unusedCreditUSD + unusedCashUSD).toFixed(2)),

    credits: appliedCredits,

    allocations,

    cash_usage,
  };
};

const manualPreviewController = async (
  userId: number,
  companyId: string,
  invoices: {
    open_invoice_id: number;
    payments: {
      amount: number;
      currency: string;
    }[];
  }[],
  creditNotes: {
    open_invoice_id: number;
    amount?: number;
  }[],
) => {
  const prisma = getPrisma(companyId);

  if (!invoices.length) throw new Error("No invoices selected.");

  /*
  =====================================================
  USER
  =====================================================
  */

  const user = await prisma.web_accounts.findUnique({
    where: {
      id: userId,
    },
    select: {
      code: true,
    },
  });

  if (!user) {
    throw new Error("User not found");
  }

  /*
  =====================================================
  VALIDATE DUPLICATES
  =====================================================
  */

  const invoiceIds = invoices.map((x) => x.open_invoice_id);

  if (new Set(invoiceIds).size !== invoiceIds.length) {
    throw new Error("Duplicate invoices detected.");
  }

  const creditIds = creditNotes.map((x) => x.open_invoice_id);

  if (new Set(creditIds).size !== creditIds.length) {
    throw new Error("Duplicate credit notes detected.");
  }

  /*
  =====================================================
  LOAD CURRENCIES
  =====================================================
  */

  const currencies = await prisma.currency.findMany({
    select: {
      currency_code: true,
      ratio: true,
      symbol: true,
      dead_amount: true,
    },
  });

  const currencyRatioMap: Record<string, number> = {};
  const currencySymbolMap: Record<string, string> = {};
  const currencyDeadMap: Record<string, number> = {};

  for (const currency of currencies) {
    const ratio = Number(currency.ratio);

    if (ratio <= 0) {
      throw new Error(
        `Currency ${currencySymbolMap[currency.currency_code]} has an invalid ratio.`,
      );
    }

    currencyRatioMap[currency.currency_code] = ratio;
    currencySymbolMap[currency.currency_code] = currency.symbol;
    currencyDeadMap[currency.currency_code] = Number(currency.dead_amount);
  }

  /*
  =====================================================
  LOAD INVOICES
  =====================================================
  */

  const dbInvoices = await prisma.open_invoice.findMany({
    where: {
      ...payableInvoiceWhere(user.code, companyId),
      open_invoice_id: {
        in: invoiceIds,
      },
    },
    select: {
      open_invoice_id: true,
      transaction_header_code: true,
      remaining_amount: true,
      currency_code: true,
      vat_remaining_amount: true,
      vat_currency_code: true,
    },
    orderBy: {
      invoice_date: "asc",
    },
  });

  if (dbInvoices.length !== invoices.length) {
    throw new Error("One or more invoices were not found.");
  }

  /*
  =====================================================
  LOAD CREDIT NOTES
  =====================================================
  */

  const dbCreditNotes =
    creditNotes.length === 0
      ? []
      : await prisma.open_invoice.findMany({
          where: {
            client_code: user.code,
            open_invoice_id: {
              in: creditIds,
            },
            ...(companyId === "SADCO" && {
              invoice_type_id: {
                in: [30],
              },
            }),
            ...(companyId === "SADCO" && {
              invoice_type_id: {
                in: [1, 2],
              },
            }),
            remaining_amount: {
              lt: 0,
            },
            is_active: true,
          },
          select: {
            open_invoice_id: true,
            transaction_header_code: true,
            remaining_amount: true,
            currency_code: true,
          },
          orderBy: {
            invoice_date: "asc",
          },
        });

  if (dbCreditNotes.length !== creditNotes.length) {
    throw new Error("One or more credit notes were not found.");
  }

  /*
  =====================================================
  VALIDATE PAYMENTS
  =====================================================
  */

  for (const invoice of invoices) {
    if (!invoice.payments.length) {
      throw new Error(`Invoice ${invoice.open_invoice_id} has no payments.`);
    }

    for (const payment of invoice.payments) {
      if (payment.amount <= 0) {
        throw new Error(
          `Invalid payment amount on invoice ${invoice.open_invoice_id}.`,
        );
      }

      if (!(payment.currency in currencyRatioMap)) {
        throw new Error(`Currency ${payment.currency} does not exist.`);
      }
    }
  }

  /*
  =====================================================
  PREPARE CREDIT POOL
  =====================================================
  */

  let totalRequestedCashUSD = 0;
  let totalRequestedCreditUSD = 0;

  type CreditPoolItem = {
    open_invoice_id: bigint;
    transaction_header_code: string;
    currency_code: string;
    currency_symbol: string;
    ratio: number;
    usd_remaining: number;
    original_remaining: number;
  };

  const creditPool: CreditPoolItem[] = [];

  for (const credit of dbCreditNotes) {
    const ratio = currencyRatioMap[credit.currency_code];

    if (!ratio) {
      throw new Error(
        `Missing ratio for ${currencySymbolMap[credit.currency_code]}`,
      );
    }

    const requested = creditNotes.find(
      (x) => BigInt(x.open_invoice_id) === credit.open_invoice_id,
    )?.amount;

    const absoluteOriginal = Math.abs(Number(credit.remaining_amount));

    // Requested amount is USD
    const requestedUSD =
      requested !== undefined ? Math.abs(requested) : undefined;

    // Convert requested USD into credit currency
    const requestedOriginal =
      requestedUSD !== undefined ? requestedUSD * ratio : undefined;

    const originalAvailable =
      requestedOriginal !== undefined
        ? Math.min(absoluteOriginal, requestedOriginal)
        : absoluteOriginal;

    const usdAvailable = originalAvailable / ratio;

    totalRequestedCreditUSD += usdAvailable;

    creditPool.push({
      open_invoice_id: credit.open_invoice_id,
      transaction_header_code: credit.transaction_header_code,
      currency_code: credit.currency_code,
      currency_symbol: currencySymbolMap[credit.currency_code],
      ratio,
      usd_remaining: usdAvailable,
      original_remaining: originalAvailable,
    });
  }

  /*
  =====================================================
  RESULT OBJECTS
  =====================================================
  */

  const allocations: any[] = [];
  const appliedCredits: any[] = [];

  const paymentCurrencyUsage: Record<
    string,
    {
      currency: string;
      currency_symbol: string;
      ratio: number;
      usd: number;
    }
  > = {};

  let totalUsedCashUSD = 0;
  let totalUsedCreditUSD = 0;
  let totalVatAppliedUSD = 0;

  /*
  =====================================================
  APPLY PAYMENTS + CREDITS PER INVOICE
  =====================================================
  */

  for (const selectedInvoice of invoices) {
    const invoice = dbInvoices.find(
      (x) => x.open_invoice_id === BigInt(selectedInvoice.open_invoice_id),
    );

    if (!invoice) {
      throw new Error(`Invoice ${selectedInvoice.open_invoice_id} not found.`);
    }

    const invoiceRatio = currencyRatioMap[invoice.currency_code];

    if (!invoiceRatio) {
      throw new Error(
        `Missing currency ratio for ${currencySymbolMap[invoice.currency_code]}`,
      );
    }

    /*
    -----------------------------------------------------
    Invoice remaining balance in USD
    -----------------------------------------------------
    */

    const vatCode = invoice.vat_currency_code ?? invoice.currency_code;
    const vatRatio = currencyRatioMap[vatCode] ?? 1;

    const baseDueUSD = usdDue(Number(invoice.remaining_amount), invoiceRatio);
    const vatDueUSD = usdDue(
      Number(invoice.vat_remaining_amount ?? 0),
      vatRatio,
    );

    let invoiceRemainingUSD = baseDueUSD + vatDueUSD;

    const invoicePaymentsUSD = selectedInvoice.payments.reduce(
      (sum, payment) => {
        const ratio = currencyRatioMap[payment.currency];

        const usd = payment.amount / ratio;

        totalRequestedCashUSD += usd;

        if (!paymentCurrencyUsage[payment.currency]) {
          paymentCurrencyUsage[payment.currency] = {
            currency: payment.currency,
            currency_symbol: currencySymbolMap[payment.currency],
            ratio,
            usd: 0,
          };
        }

        paymentCurrencyUsage[payment.currency].usd += usd;

        return sum + usd;
      },
      0,
    );

    if (
      invoicePaymentsUSD >
      invoiceRemainingUSD +
        currencyDeadMap[invoice.currency_code] / invoiceRatio
    ) {
      throw new Error(
        `Payment exceeds remaining amount for invoice ${invoice.transaction_header_code}`,
      );
    }

    /*
    -----------------------------------------------------
    Apply CASH first
    -----------------------------------------------------
    */

    const cashAppliedUSD = Math.min(invoiceRemainingUSD, invoicePaymentsUSD);

    invoiceRemainingUSD -= cashAppliedUSD;

    totalUsedCashUSD += cashAppliedUSD;

    /*
    -----------------------------------------------------
    Apply credits after cash
    -----------------------------------------------------
    */

    let creditAppliedUSD = 0;

    for (const credit of creditPool) {
      if (invoiceRemainingUSD <= 0) {
        break;
      }

      if (credit.usd_remaining <= 0) {
        continue;
      }

      const usedUSD = Math.min(invoiceRemainingUSD, credit.usd_remaining);

      credit.usd_remaining -= usedUSD;

      credit.original_remaining = Number(
        (credit.usd_remaining * credit.ratio).toFixed(2),
      );

      invoiceRemainingUSD -= usedUSD;

      creditAppliedUSD += usedUSD;

      totalUsedCreditUSD += usedUSD;

      const existingCredit = appliedCredits.find(
        (x) => x.open_invoice_id === credit.open_invoice_id,
      );

      const isLBP =
        companyId === "SADCO"
          ? credit.currency_code === "1"
          : credit.currency_code === "MOH_LBP";
      const allocatedAmount = Number(
        (usedUSD * credit.ratio).toFixed(isLBP ? 0 : 2),
      );

      const allocatedUSD = Number(usedUSD.toFixed(2));

      if (existingCredit) {
        existingCredit.allocated_amount = Number(
          (existingCredit.allocated_amount + allocatedAmount).toFixed(2),
        );

        existingCredit.allocated_usd = Number(
          (existingCredit.allocated_usd + allocatedUSD).toFixed(2),
        );
      } else {
        appliedCredits.push({
          open_invoice_id: credit.open_invoice_id,

          transaction_header_code: credit.transaction_header_code,

          currency: credit.currency_symbol,

          allocated_amount: allocatedAmount,

          allocated_usd: allocatedUSD,
        });
      }
    }

    /*
    -----------------------------------------------------
    Validate overpayment
    -----------------------------------------------------
    */

    const totalAppliedUSD = cashAppliedUSD + creditAppliedUSD;

    if (
      totalAppliedUSD >
      baseDueUSD +
        vatDueUSD +
        currencyDeadMap[invoice.currency_code] / invoiceRatio
    ) {
      throw new Error(
        `Invoice ${invoice.transaction_header_code} was overpaid.`,
      );
    }

    /*
    -----------------------------------------------------
    Remaining balance after payment
    -----------------------------------------------------
    */

    const baseAppliedUSD = Math.min(baseDueUSD, totalAppliedUSD);
    const vatAppliedUSD = totalAppliedUSD - baseAppliedUSD;

    totalVatAppliedUSD += vatAppliedUSD;

    const baseRemainingFinal = dropDust(
      Math.max(0, baseDueUSD - baseAppliedUSD) * invoiceRatio,
      currencyDeadMap[invoice.currency_code] ?? 0,
    );

    const vatRemainingFinal =
      vatDueUSD > 0
        ? dropDust(
            Math.max(0, vatDueUSD - vatAppliedUSD) * vatRatio,
            currencyDeadMap[vatCode] ?? 0,
          )
        : 0;

    const isLBP =
      companyId === "SADCO"
        ? invoice.currency_code === "1"
        : invoice.currency_code === "MOH_LBP";

    allocations.push({
      open_invoice_id: invoice.open_invoice_id,
      transaction_header_code: invoice.transaction_header_code,

      currency: currencySymbolMap[invoice.currency_code],
      vat_currency: currencySymbolMap[vatCode],

      cash_used_usd: Number(cashAppliedUSD.toFixed(2)),
      credit_used_usd: Number(creditAppliedUSD.toFixed(2)),

      allocated_amount: Number(
        (totalAppliedUSD * invoiceRatio).toFixed(isLBP ? 0 : 2),
      ),
      allocated_usd: Number(totalAppliedUSD.toFixed(2)),

      base_applied_usd: Number(baseAppliedUSD.toFixed(2)),
      vat_applied_usd: Number(vatAppliedUSD.toFixed(2)),

      remaining_after_payment: Number(
        baseRemainingFinal.toFixed(isLBP ? 0 : 2),
      ),
      remaining_after_payment_usd: Number(
        (baseRemainingFinal / invoiceRatio).toFixed(2),
      ),

      vat_remaining_after_payment: Number(
        vatRemainingFinal.toFixed(isLBP ? 0 : 2),
      ),
      vat_remaining_after_payment_usd: Number(
        (vatRemainingFinal / vatRatio).toFixed(2),
      ),
    });
  }

  /*
  =====================================================
  CASH USAGE SUMMARY
  =====================================================
  */

  const cash_usage = Object.values(paymentCurrencyUsage).map((payment) => {
    const usedUSD = Math.min(payment.usd, totalUsedCashUSD);

    const isLBP =
      companyId === "SADCO"
        ? payment.currency === "1"
        : payment.currency === "MOH_LBP";

    return {
      currency: payment.currency,

      currency_symbol: payment.currency_symbol,

      used_usd: Number(usedUSD.toFixed(2)),

      used_amount: Number((usedUSD * payment.ratio).toFixed(isLBP ? 0 : 2)),
    };
  });

  /*
  =====================================================
  UNUSED CREDIT
  =====================================================
  */

  const remainingCreditUSD = creditPool.reduce(
    (sum, credit) => sum + credit.usd_remaining,
    0,
  );

  /*
  =====================================================
  FINAL RESPONSE
  =====================================================
  */

  return {
    requested_usd: Number(
      (totalRequestedCashUSD + totalRequestedCreditUSD).toFixed(2),
    ),

    cash_used_usd: Number(totalUsedCashUSD.toFixed(2)),

    credit_used_usd: Number(totalUsedCreditUSD.toFixed(2)),

    used_usd: Number((totalUsedCashUSD + totalUsedCreditUSD).toFixed(2)),

    vat_used_usd: Number(totalVatAppliedUSD.toFixed(2)),

    unused_usd: Number(remainingCreditUSD.toFixed(2)),

    credits: appliedCredits,

    allocations,

    cash_usage,
  };
};

const getCurrenciesController = async (companyId: string) => {
  const prisma = getPrisma(companyId);

  const currencies = await prisma.currency.findMany({
    where: {
      is_active: true,
    },

    orderBy: {
      description: "asc",
    },

    select: {
      currency_code: true,
      description: true,
      symbol: true,
      ratio: true,
      is_main: true,
      dead_amount: true,
    },
  });

  return currencies.map((currency) => ({
    currency_code: currency.currency_code,
    description: currency.description,
    symbol: currency.symbol,
    ratio: Number(currency.ratio),
    isMain: currency.is_main,
    deadAmount: Number(currency.dead_amount),
  }));
};

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: any,
  ) {
    super(message);
  }
}

type Leg = {
  code: string; // app currency code, e.g. "1" or MOH_LBP
  whish: "USD" | "LBP";
  symbol: string;
  amount: number;
};

const WHISH_CURRENCY: Record<string, "USD" | "LBP"> = {
  "2": "USD",
  MOH_USD: "USD",
  "1": "LBP",
  MOH_LBP: "LBP",
};
const MIN: Record<"USD" | "LBP", number> = { USD: 1, LBP: 1000 };

const toWhishAmount = (whish: "USD" | "LBP", amount: number) =>
  whish === "USD" ? amount.toFixed(2) : String(Math.round(amount));

// Preview with only the given currency's payments when onlyCode is set
function runPreview(
  companyId: string,
  userId: number,
  body: any,
  creditNotes: any[],
  onlyCode?: string,
) {
  if (body.mode === "fifo") {
    const payments = (body.payments ?? []).filter(
      (p: any) => !onlyCode || p.currency === onlyCode,
    );
    return fifoPreviewController(userId, companyId, payments, creditNotes);
  }

  const invoices = (body.invoices ?? [])
    .map((inv: any) => ({
      ...inv,
      payments: inv.payments.filter(
        (p: any) => !onlyCode || p.currency === onlyCode,
      ),
    }))
    .filter((inv: any) => inv.payments.length > 0);

  return manualPreviewController(userId, companyId, invoices, creditNotes);
}

async function getAccountCode(companyId: string, userId: number) {
  const [row] = await getPrisma(companyId).$queryRaw<
    { id: number; code: string }[]
  >`SELECT id, code FROM dbo.web_accounts WHERE id = ${userId}`;
  if (!row) throw new HttpError(404, "Account not found");
  return row;
}

async function loadBatchView(companyId: string, batch: any) {
  const prisma = getPrisma(companyId);
  const legs: Leg[] = JSON.parse(batch.legs_json);

  const paid = await prisma.$queryRaw<{ leg_code: string }[]>`
    SELECT leg_code FROM dbo.payment_intent
    WHERE batch_id = ${batch.id} AND status = 'paid'
  `;
  const active = await prisma.$queryRaw<{ leg_code: string }[]>`
    SELECT leg_code FROM dbo.payment_intent
    WHERE batch_id = ${batch.id} AND status IN ('pending', 'processing')
  `;

  const paidSet = new Set(paid.map((p) => p.leg_code));
  const activeSet = new Set(active.map((a) => a.leg_code));

  const views = legs.map((l) => ({
    ...l,
    status: paidSet.has(l.code)
      ? "paid"
      : activeSet.has(l.code)
        ? "in_progress"
        : "due",
  }));

  return {
    id: batch.id,
    legs: views,
    complete: views.every((v) => v.status === "paid"),
    createdAt: batch.created_at,
    invoiceCount: JSON.parse(batch.invoice_ids_json ?? "[]").length,
    creditCount: JSON.parse(batch.credit_ids_json ?? "[]").length,
    totalUsd: Number(batch.total_usd ?? 0),
  };
}

// Batches that are still open (not discarded), newest first
async function activeBatchRows(
  companyId: string,
  userId: number,
  db: any = getPrisma(companyId),
) {
  return db.$queryRaw`
    SELECT id, legs_json, request_json, invoice_ids_json, credit_ids_json, created_at
    FROM dbo.payment_batch
    WHERE web_account_id = ${userId} AND status = 'open'
    ORDER BY created_at DESC
  `;
}

const loadBatch = async (
  companyId: string,
  userId: number,
  batchId: string,
) => {
  const [batch] = await getPrisma(companyId).$queryRaw<any[]>`
    SELECT id, legs_json FROM dbo.payment_batch
    WHERE id = ${batchId} AND web_account_id = ${userId}
  `;
  if (!batch) return null;
  return loadBatchView(companyId, batch);
};

const listOpenBatches = async (companyId: string, userId: number) => {
  const rows = await activeBatchRows(companyId, userId);
  const views = await Promise.all(
    rows.map((r: any) => loadBatchView(companyId, r)),
  );
  return views.filter((v) => !v.complete);
};

const createBatch = async (companyId: string, userId: number, body: any) => {
  if (body.mode !== "fifo" && body.mode !== "manual") {
    throw new HttpError(400, "Invalid mode");
  }

  const creditNotes = body.creditNotes ?? [];
  const preview = await runPreview(companyId, userId, body, creditNotes);

  const legs: Leg[] = [];
  for (const line of preview.cash_usage ?? []) {
    const whish = WHISH_CURRENCY[line.currency];
    if (!whish)
      throw new HttpError(400, `${line.currency_symbol} cannot be paid online`);

    const amount =
      whish === "LBP"
        ? Math.round(Number(line.used_amount))
        : Number(Number(line.used_amount).toFixed(2));

    if (amount < MIN[whish])
      throw new HttpError(400, `Amount is below the minimum for ${whish}`);
    legs.push({
      code: line.currency,
      whish,
      symbol: line.currency_symbol,
      amount,
    });
  }

  if (!legs.length) {
    throw new HttpError(
      400,
      "Nothing to pay online. Credit notes cover this amount.",
    );
  }

  const invoiceIds = (preview.allocations ?? []).map((a: any) =>
    String(a.open_invoice_id),
  );
  const creditIds = (preview.credits ?? []).map((c: any) =>
    String(c.open_invoice_id),
  );
  const mine = new Set([...invoiceIds, ...creditIds]);

  const account = await getAccountCode(companyId, userId);
  const id = randomUUID();
  const prisma = getPrisma(companyId);

  await prisma.$transaction(async (tx) => {
    // Serialize plan creation and payment starts for this account
    await tx.$queryRaw`
      SELECT id FROM dbo.web_accounts WITH (UPDLOCK, HOLDLOCK) WHERE id = ${userId}
    `;

    const rows = await activeBatchRows(companyId, userId, tx);
    for (const r of rows) {
      const view = await loadBatchView(companyId, r);
      if (view.complete) continue;

      const taken = [
        ...JSON.parse(r.invoice_ids_json),
        ...JSON.parse(r.credit_ids_json),
      ];
      if (taken.some((t: string) => mine.has(t))) {
        throw new HttpError(
          409,
          "One of these invoices is already in a payment plan. Continue or discard that plan first.",
          { batchId: r.id },
        );
      }
    }

    await tx.$executeRaw`
      INSERT INTO dbo.payment_batch
        (id, web_account_id, client_code, request_json, legs_json, invoice_ids_json, credit_ids_json)
      VALUES
        (${id}, ${userId}, ${account.code}, ${JSON.stringify(body)},
         ${JSON.stringify(legs)}, ${JSON.stringify(invoiceIds)}, ${JSON.stringify(creditIds)})
    `;
  });

  return loadBatch(companyId, userId, id);
};

const payLeg = async (
  companyId: string,
  userId: number,
  batchId: string,
  code: string,
) => {
  const prisma = getPrisma(companyId);

  const [batch] = await prisma.$queryRaw<any[]>`
    SELECT id, client_code, request_json, legs_json, status FROM dbo.payment_batch
    WHERE id = ${batchId} AND web_account_id = ${userId}
  `;
  if (!batch) throw new HttpError(404, "Payment not found");
  if (batch.status !== "open")
    throw new HttpError(409, "This payment plan was discarded");

  const legs: Leg[] = JSON.parse(batch.legs_json);
  const leg = legs.find((l) => l.code === code);
  if (!leg) throw new HttpError(404, "Currency is not part of this payment");

  const before = await loadBatchView(companyId, batch);
  const anyPaid = before.legs.some((l) => l.status === "paid");

  const request = JSON.parse(batch.request_json);
  const preview = await runPreview(
    companyId,
    userId,
    request,
    anyPaid ? [] : (request.creditNotes ?? []),
    code,
  );

  const line = preview.cash_usage?.find((x: any) => x.currency === code);
  const raw = Number(line?.used_amount ?? 0);
  const amount = leg.whish === "LBP" ? Math.round(raw) : Number(raw.toFixed(2));

  const tolerance = leg.whish === "LBP" ? 1 : 0.01;
  if (Math.abs(amount - leg.amount) > tolerance) {
    throw new HttpError(
      409,
      "The amount changed since you reviewed it. Please review the payment again.",
    );
  }
  if (amount < MIN[leg.whish]) {
    throw new HttpError(400, "Amount is below the minimum for this currency");
  }

  const externalId = randomUUID();

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM dbo.web_accounts WITH (UPDLOCK, HOLDLOCK) WHERE id = ${userId}
    `;

    const view = await loadBatchView(companyId, batch);
    if (view.legs.find((l) => l.code === code)?.status === "paid") {
      throw new HttpError(409, "This currency is already paid");
    }
    if (view.legs.some((l) => l.status === "in_progress")) {
      throw new HttpError(
        409,
        "Another payment is still in progress. Wait for it to finish.",
      );
    }

    await tx.$executeRaw`
      INSERT INTO dbo.payment_intent
        (id, client_code, web_account_id, method, currency, amount,
         allocation_json, batch_id, leg_code)
      VALUES
        (${externalId}, ${batch.client_code}, ${userId}, 'whish', ${leg.whish},
         ${toWhishAmount(leg.whish, amount)}, ${JSON.stringify(preview)},
         ${batchId}, ${code})
    `;
  });

  let collectUrl: string;
  try {
    collectUrl = await createWhishPayment(companyId, {
      amount: toWhishAmount(leg.whish, amount),
      currency: leg.whish,
      externalId,
      invoice: `Invoice payment ${batchId.slice(0, 8)}`,
    });
  } catch {
    await prisma.$executeRaw`
      UPDATE dbo.payment_intent SET status = 'failed', failure_reason = 'whish_create_failed',
        updated_at = GETDATE() WHERE id = ${externalId}
    `;
    throw new HttpError(502, "Could not start the payment. Please try again.");
  }

  await prisma.$executeRaw`
    UPDATE dbo.payment_intent SET collect_url = ${collectUrl}, updated_at = GETDATE()
    WHERE id = ${externalId}
  `;

  return { externalId, collectUrl };
};

const discardBatch = async (
  companyId: string,
  userId: number,
  batchId: string,
) => {
  const prisma = getPrisma(companyId);

  const [batch] = await prisma.$queryRaw<any[]>`
    SELECT id, legs_json, status FROM dbo.payment_batch
    WHERE id = ${batchId} AND web_account_id = ${userId}
  `;
  if (!batch) throw new HttpError(404, "Payment not found");
  if (batch.status !== "open")
    throw new HttpError(409, "This payment plan is already closed");

  let view = await loadBatchView(companyId, batch);
  if (view.legs.some((l) => l.status === "paid")) {
    throw new HttpError(
      409,
      "A currency in this plan is already paid, so it can't be discarded.",
    );
  }

  // Ask Whish about any intent still pending before deciding
  const pending = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM dbo.payment_intent WHERE batch_id = ${batchId} AND status = 'pending'
  `;
  for (const p of pending) {
    await settleIntent(companyId, p.id).catch(console.error);
  }

  view = await loadBatchView(companyId, batch);
  if (view.legs.some((l) => l.status === "paid")) {
    throw new HttpError(
      409,
      "A payment in this plan just completed, so it can't be discarded.",
    );
  }
  if (view.legs.some((l) => l.status === "in_progress")) {
    throw new HttpError(
      409,
      "A payment is still in progress. Try again in a few minutes.",
    );
  }

  await prisma.$executeRaw`
    UPDATE dbo.payment_batch SET status = 'discarded'
    WHERE id = ${batchId} AND status = 'open'
  `;

  return { id: batchId, status: "discarded" };
};

const loadIntentView = async (
  companyId: string,
  userId: number,
  id: string,
) => {
  const prisma = getPrisma(companyId);
  const find = () => prisma.$queryRaw<any[]>`
    SELECT id, status, amount, currency, leg_code, batch_id,
           allocation_json, paid_at, failure_reason
    FROM dbo.payment_intent
    WHERE id = ${id} AND web_account_id = ${userId}
  `;

  let [intent] = await find();
  if (!intent) throw new HttpError(404, "Not found");

  // The result page doubles as a reconciliation trigger
  if (intent.status === "pending") {
    await settleIntent(companyId, id).catch(console.error);
    [intent] = await find();
  }

  const alloc = intent.allocation_json
    ? JSON.parse(intent.allocation_json)
    : {};
  const batch = intent.batch_id
    ? await loadBatch(companyId, userId, intent.batch_id)
    : null;

  return {
    id: intent.id,
    status: intent.status,
    amount: intent.amount,
    currency: intent.currency,
    leg_code: intent.leg_code,
    paid_at: intent.paid_at,
    failure_reason: intent.failure_reason,
    allocations: alloc.allocations ?? [],
    credits: alloc.credits ?? [],
    batch,
  };
};

// PLACEHOLDER: logs only. Replace with the real posting logic.
// The real version must re-validate balances under locks, then insert
// collection_header / collection_body / collection_header_open_invoice
// and reduce open_invoice balances, all in one transaction.
const postCollection = async (companyId: string, intent: any) => {
  console.log("[postCollection placeholder]", {
    companyId,
    intentId: intent.id,
    currency: intent.currency,
    amount: intent.amount,
    allocation: intent.allocation_json,
  });
};

export {
  getPendingOpenInvoices,
  getCreditNotes,
  fifoPreviewController,
  manualPreviewController,
  getCurrenciesController,
  loadBatch,
  listOpenBatches,
  createBatch,
  payLeg,
  discardBatch,
  loadIntentView,
  postCollection,
};
