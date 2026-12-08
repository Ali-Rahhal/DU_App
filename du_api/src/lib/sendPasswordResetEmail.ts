import { transporter } from "./sendRegistrationVerificationEmail";

export const sendPasswordResetEmail = async ({
  email,
  code,
}: {
  email: string;
  code: string;
}) => {
  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    to: email,
    subject: `Password reset code - ${code}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
        <h2>Password reset</h2>
        <p>Use this code to reset your password:</p>
        <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px;
                    text-align: center; margin: 30px 0;">
          ${code}
        </div>
        <p>This code expires in 10 minutes.</p>
        <p>If you did not request a password reset, you can ignore this email.
           Your password will not change.</p>
      </div>
    `,
  });
};
