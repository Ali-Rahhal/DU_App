import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Spinner } from "react-bootstrap";
import { toast } from "react-toastify";

import {
  requestPasswordReset,
  verifyPasswordResetCode,
  resetPassword,
} from "@/utils/apiCalls";

type Step = "request" | "verify" | "reset";

const RESEND_SECONDS = 60;
const MOH_REGEX = /^(?:\d{3}|\d{6})$/;

interface Props {
  initialMohNumber: string;
  onBack: (mohNumber: string) => void;
}

export default function ForgotPasswordForm({
  initialMohNumber,
  onBack,
}: Props) {
  const t = useTranslations("login_register");

  const [step, setStep] = useState<Step>("request");

  const [mohNumber, setMohNumber] = useState(initialMohNumber);
  const [code, setCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const title =
    step === "request"
      ? t("forgot_password.title")
      : step === "verify"
        ? t("forgot_password.title_verify")
        : t("forgot_password.title_reset");

  const subtitle =
    step === "request"
      ? t("forgot_password.subtitle_request")
      : step === "verify"
        ? t("forgot_password.subtitle_verify")
        : t("forgot_password.subtitle_reset");

  const sendCode = async () => {
    const trimmed = mohNumber.trim();

    if (!MOH_REGEX.test(trimmed)) {
      setError(t("errors.moh_number_valid"));
      return;
    }

    setLoading(true);
    setError("");

    try {
      await requestPasswordReset(trimmed);

      setCode("");
      setCooldown(RESEND_SECONDS);
      setStep("verify");

      toast.success(t("forgot_password.code_sent_toast"), {
        position: "bottom-center",
      });
    } catch (e: any) {
      const status = e?.response?.status;
      const message =
        e?.response?.data?.message ?? t("errors.something_went_wrong");

      if (status === 429) {
        setCode("");
        setCooldown(RESEND_SECONDS);
        setStep("verify");
      }

      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError(t("errors.verification_code_invalid"));
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await verifyPasswordResetCode(mohNumber.trim(), code);
      setResetToken(res.data.result.resetToken);
      setStep("reset");
    } catch (e: any) {
      setError(
        e?.response?.data?.message ?? t("errors.invalid_verification_code"),
      );
    } finally {
      setLoading(false);
    }
  };

  const submitNewPassword = async () => {
    if (newPassword.length < 8) {
      setError(t("errors.password_min_length"));
      return;
    }

    if (newPassword.length > 128) {
      setError(t("errors.password_max_length"));
      return;
    }

    if (!/[A-Z]/.test(newPassword)) {
      setError(t("errors.password_uppercase_required"));
      return;
    }

    if (!/[a-z]/.test(newPassword)) {
      setError(t("errors.password_lowercase_required"));
      return;
    }

    if (!/\d/.test(newPassword)) {
      setError(t("errors.password_number_required"));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t("errors.passwords_do_not_match"));
      return;
    }

    setLoading(true);
    setError("");

    try {
      await resetPassword(resetToken, newPassword, confirmPassword);

      setResetToken("");
      setNewPassword("");
      setConfirmPassword("");

      toast.success(t("forgot_password.password_updated_toast"), {
        position: "bottom-center",
      });

      onBack(mohNumber.trim());
    } catch (e: any) {
      const message =
        e?.response?.data?.message ?? t("errors.could_not_update_password");

      setError(message);

      if (
        e?.response?.status === 400 &&
        /expired|no longer valid/i.test(message)
      ) {
        setStep("request");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (step === "request") return onBack(mohNumber.trim());
    setError("");
    setStep(step === "reset" ? "verify" : "request");
  };

  return (
    <>
      <div className="login-header">
        <button
          type="button"
          className="login-back-btn"
          disabled={loading}
          onClick={handleBack}
          aria-label={t("back")}
        >
          <i className="ti ti-arrow-left" />
        </button>

        <div className="login-header-content">
          <h1>{title}</h1>
          <p className="login-subtitle">{subtitle}</p>
        </div>
      </div>

      {step === "request" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendCode();
          }}
        >
          <div className="login-field">
            <label className="login-label">
              {t("pharmacy_license_number")} <span>*</span>
            </label>

            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoComplete="username"
              disabled={loading}
              className={`form-control ${error ? "is-invalid-login" : ""}`}
              value={mohNumber}
              onChange={(e) => {
                setMohNumber(e.target.value);
                setError("");
              }}
            />

            {error && <small className="login-field-error">{error}</small>}
          </div>

          <SubmitButton
            loading={loading}
            label={t("forgot_password.send_code")}
          />
        </form>
      )}

      {step === "verify" && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              verifyCode();
            }}
          >
            <div className="login-field">
              <label className="login-label">
                {t("verification_code")} <span>*</span>
              </label>

              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                disabled={loading}
                className={`form-control login-otp-input ${
                  error ? "is-invalid-login" : ""
                }`}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ""));
                  setError("");
                }}
              />

              {error && <small className="login-field-error">{error}</small>}
            </div>

            <SubmitButton
              loading={loading}
              label={t("forgot_password.verify_code")}
            />
          </form>

          <div className="forgot-links">
            <button
              type="button"
              className="forgot-link-btn"
              disabled={cooldown > 0 || loading}
              onClick={sendCode}
            >
              {cooldown > 0 ? t("forgot_password.resend_in") : t("resend_code")}
            </button>
          </div>
        </>
      )}

      {step === "reset" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitNewPassword();
          }}
        >
          <div className="login-field">
            <label className="login-label">
              {t("forgot_password.new_password")} <span>*</span>
            </label>

            <input
              type="password"
              autoComplete="new-password"
              disabled={loading}
              className="form-control"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="login-field">
            <label className="login-label">
              {t("forgot_password.confirm_password")} <span>*</span>
            </label>

            <input
              type="password"
              autoComplete="new-password"
              disabled={loading}
              className={`form-control ${error ? "is-invalid-login" : ""}`}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setError("");
              }}
            />

            {error && <small className="login-field-error">{error}</small>}
          </div>

          <SubmitButton
            loading={loading}
            label={t("forgot_password.update_password")}
          />
        </form>
      )}

      <div className="forgot-links">
        <button
          type="button"
          className="forgot-link-btn"
          disabled={loading}
          onClick={() => onBack(mohNumber.trim())}
        >
          {t("forgot_password.back_to_sign_in")}
        </button>
      </div>
    </>
  );
}

function SubmitButton({ loading, label }: { loading: boolean; label: string }) {
  const t = useTranslations("login_register");

  return (
    <button type="submit" className="login-button" disabled={loading}>
      {loading ? (
        <>
          <Spinner animation="border" size="sm" />
          <span>{t("forgot_password.please_wait")}</span>
        </>
      ) : (
        <>
          <span>{label}</span>
          <i className="ti ti-arrow-right" />
        </>
      )}
    </button>
  );
}
