import { createHash, randomInt } from "crypto";
import jwt from "jsonwebtoken";
import { Context } from "hono";
import { getPrisma } from "../lib/prisma";
import { sendPasswordResetEmail } from "../lib/sendPasswordResetEmail";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESET_TOKEN_TTL = "10m";

const GENERIC_REQUEST_MESSAGE =
  "If an account matches this license number, a verification code has been sent to the registered email.";

const isValidMoh = (value: string) => /^(?:\d{3}|\d{6})$/.test(value);

const sha256Hex = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

// Same encoding as login and changePassword, so existing passwords still match
const hashPassword = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("base64");

/**
 * Finds the active account for a license number, using the same lookup as login.
 * Returns null for anything that shouldn't be able to reset a password.
 */
const findAccount = async (companyId: string, mohNumber: string) => {
  const prisma = getPrisma(companyId);

  type Client = {
    client_code: string;
    web_status_id: number;
    email: string | null;
  };

  const clients =
    companyId === "SADCO"
      ? await prisma.$queryRaw<Client[]>`
        SELECT TOP 1 client_code, web_status_id, email
        FROM dbo.client
        WHERE nfc_code = ${mohNumber}
      `
      : await prisma.$queryRaw<Client[]>`
        SELECT TOP 1 client_code, web_status_id, email
        FROM dbo.client
        WHERE moh_number = ${mohNumber}
      `;

  const client = clients[0];

  if (!client || client.web_status_id !== 1) return null;

  const email = client.email?.trim();
  if (!email) return null;

  const user = await prisma.web_accounts.findFirst({
    where: { code: client.client_code },
    select: { id: true, is_blocked: true, token_version: true },
  });

  if (!user || user.is_blocked) return null;

  return { prisma, user, email };
};

/* ---------------------------------------------------------
   1. Request a code
--------------------------------------------------------- */

const requestPasswordReset = async (c: Context, companyId: string) => {
  const body = await c.req.json();
  const mohNumber = String(body.moh_number ?? "").trim();

  if (!isValidMoh(mohNumber)) {
    return c.json(
      {
        message: "Pharmacy license number must be 3 or 6 digits",
        result: null,
      },
      400,
    );
  }

  const found = await findAccount(companyId, mohNumber);

  // Same response whether or not the account exists
  if (!found) {
    return c.json({ message: GENERIC_REQUEST_MESSAGE, result: null }, 200);
  }

  const { prisma, user, email } = found;

  const latest = await prisma.password_reset_codes.findFirst({
    where: { moh_number: mohNumber, used: false },
    orderBy: { created_at: "desc" },
  });

  if (latest && Date.now() - latest.created_at.getTime() < RESEND_COOLDOWN_MS) {
    return c.json(
      {
        message: "Please wait a minute before requesting another code",
        result: null,
      },
      429,
    );
  }

  const code = randomInt(100000, 1000000).toString();

  // Invalidate older codes so only the newest one works
  await prisma.password_reset_codes.updateMany({
    where: { moh_number: mohNumber, used: false },
    data: { used: true },
  });

  await prisma.password_reset_codes.create({
    data: {
      moh_number: mohNumber,
      account_id: user.id,
      email,
      code_hash: sha256Hex(code),
      expires_at: new Date(Date.now() + CODE_TTL_MS),
    },
  });

  await sendPasswordResetEmail({ email, code });

  return c.json({ message: GENERIC_REQUEST_MESSAGE, result: null }, 200);
};

/* ---------------------------------------------------------
   2. Verify the code, issue a reset token
--------------------------------------------------------- */

const verifyPasswordResetCode = async (c: Context, companyId: string) => {
  const body = await c.req.json();
  const mohNumber = String(body.moh_number ?? "").trim();
  const code = String(body.code ?? "").trim();

  const invalid = () =>
    c.json({ message: "Invalid verification code", result: null }, 400);

  if (!isValidMoh(mohNumber) || !/^\d{6}$/.test(code)) return invalid();

  const found = await findAccount(companyId, mohNumber);
  if (!found) return invalid();

  const { prisma, user } = found;

  const record = await prisma.password_reset_codes.findFirst({
    where: { moh_number: mohNumber, used: false },
    orderBy: { created_at: "desc" },
  });

  if (!record || record.expires_at < new Date()) {
    return c.json(
      {
        message: "This code has expired. Request a new one.",
        result: null,
      },
      400,
    );
  }

  if (record.attempts >= MAX_ATTEMPTS) {
    return c.json(
      {
        message: "Too many attempts. Request a new code.",
        result: null,
      },
      429,
    );
  }

  if (record.code_hash !== sha256Hex(code)) {
    await prisma.password_reset_codes.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return invalid();
  }

  // Single use: the code can't be used again after this point
  await prisma.password_reset_codes.update({
    where: { id: record.id },
    data: { used: true },
  });

  const resetToken = jwt.sign(
    {
      purpose: "password_reset",
      companyId,
      accountId: user.id,
      tokenVersion: user.token_version,
    },
    process.env.JWT_SECRET as string,
    { expiresIn: RESET_TOKEN_TTL },
  );

  return c.json({ message: "Code verified", result: { resetToken } }, 200);
};

/* ---------------------------------------------------------
   3. Set the new password
--------------------------------------------------------- */

const resetPassword = async (c: Context, companyId: string) => {
  const body = await c.req.json();
  const resetToken = String(body.reset_token ?? "");
  const newPassword = String(body.new_password ?? "");
  const confirmPassword = String(body.confirm_password ?? "");

  if (!resetToken) {
    return c.json({ message: "Reset token is required", result: null }, 400);
  }

  if (newPassword !== confirmPassword) {
    return c.json({ message: "Passwords do not match", result: null }, 400);
  }

  if (newPassword.length < 8) {
    return c.json(
      { message: "Password must be at least 8 characters", result: null },
      400,
    );
  }

  let payload: any;
  try {
    payload = jwt.verify(resetToken, process.env.JWT_SECRET as string);
  } catch {
    return c.json(
      { message: "This reset link has expired. Start again.", result: null },
      400,
    );
  }

  if (payload.purpose !== "password_reset" || payload.companyId !== companyId) {
    return c.json({ message: "Invalid reset token", result: null }, 400);
  }

  const prisma = getPrisma(companyId);

  const user = await prisma.web_accounts.findUnique({
    where: { id: payload.accountId },
    select: { id: true, is_blocked: true, token_version: true },
  });

  // token_version changes after a successful reset, so a used token fails here
  if (!user || user.is_blocked || user.token_version !== payload.tokenVersion) {
    return c.json(
      { message: "This reset link is no longer valid", result: null },
      400,
    );
  }

  await prisma.web_accounts.update({
    where: { id: user.id },
    data: {
      password: hashPassword(newPassword),
      // Signs out every existing session on other devices
      token_version: { increment: 1 },
    },
  });

  return c.json(
    { message: "Password updated successfully", result: null },
    200,
  );
};

export { requestPasswordReset, verifyPasswordResetCode, resetPassword };
