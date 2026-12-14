const BASE =
  process.env.WHISH_ENV === "production"
    ? "https://api.whish.money/itel-service/api"
    : "https://partner.api.sbx.whish.money/itel-service/api";

type Envelope<T = any> = {
  status: boolean;
  code: string | null;
  dialog: any;
  actions?: string | null;
  extra?: string | null;
  retrieved?: boolean;
  data: T | null;
};

function creds(companyId: string) {
  const k = companyId.toUpperCase();
  const channel = process.env[`WHISH_${k}_CHANNEL`];
  const secret = process.env[`WHISH_${k}_SECRET`];
  const websiteUrl = process.env[`WHISH_${k}_WEBSITE_URL`];

  if (!channel || !secret || !websiteUrl) {
    throw new Error(`Whish is not configured for ${companyId}`);
  }
  return { channel, secret, websiteUrl };
}

async function whishPost<T>(
  companyId: string,
  path: string,
  body: unknown,
): Promise<Envelope<T>> {
  const c = creds(companyId);

  const res = await fetch(BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      channel: c.channel,
      secret: c.secret,
      websiteUrl: c.websiteUrl,
      "User-Agent": process.env.WHISH_USER_AGENT!,
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // HTML means a non-public URL or a blocked IP, not an API answer
    throw new Error(`Whish returned non-JSON (HTTP ${res.status})`);
  }
}

export async function createWhishPayment(
  companyId: string,
  params: {
    amount: string;
    currency: "USD" | "LBP";
    externalId: string;
    invoice?: string;
  },
) {
  const base = `${process.env.PUBLIC_API_URL}/payment/whish`;
  const qs = `externalId=${params.externalId}`;

  const r = await whishPost<{ collectUrl: string }>(
    companyId,
    "/payment/whish",
    {
      amount: params.amount,
      currency: params.currency,
      invoice: params.invoice ?? "Invoice payment",
      externalId: params.externalId,
      successCallbackUrl: `${base}/success/${companyId}?${qs}`,
      failureCallbackUrl: `${base}/failure/${companyId}?${qs}`,
      successRedirectUrl: `${process.env.PUBLIC_WEB_URL}/collection/result/${params.externalId}`,
      failureRedirectUrl: `${process.env.PUBLIC_WEB_URL}/collection/result/${params.externalId}`,
    },
  );

  if (!r.status) throw new Error(r.code ?? "whish_create_failed");
  return r.data!.collectUrl;
}

export async function getWhishStatus(
  companyId: string,
  currency: "USD" | "LBP",
  externalId: string,
) {
  const r = await whishPost<{
    collectStatus: string;
    payerPhoneNumber?: string;
  }>(companyId, "/payment/collect/status", { currency, externalId });

  // 500 = unknown outcome, anything else false = error
  if (!r.status) {
    return { ok: false as const, code: r.code };
  }
  return { ok: true as const, collectStatus: r.data!.collectStatus };
}

export async function refundWhishPayment(
  companyId: string,
  currency: "USD" | "LBP",
  externalId: string,
  reason: string,
) {
  // Requires the server's egress IP to be allowlisted by Whish
  const r = await whishPost(companyId, "/payment/whish/refund", {
    currency,
    externalId,
    refundReason: reason,
  });
  return r.status || r.retrieved === true;
}
