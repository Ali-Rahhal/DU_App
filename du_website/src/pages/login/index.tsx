import { useEffect, useState } from "react";

import { Spinner } from "react-bootstrap";
import { toast } from "react-toastify";
import { useRouter } from "next/router";
import { useTranslations } from "next-intl";
import { Store } from "lucide-react";

import {
  useAccountStore,
  useAuthStore,
  useCompanyStore,
} from "@/store/zustand";

import { Companies, CompanyId } from "@/utils/config_companies";
import ChangeLangDropdown from "@/components/common/ChangeLangDropdown";
import InstallPWAButton from "@/components/common/InstalPWAButton";
import { getCompanyStatus, getLicensedCompanies } from "@/utils/apiCalls";
import ForgotPasswordForm from "@/components/login/ForgotPasswordForm";

// Temporarily disabled: set to true to bring back the company selection step
const SHOW_COMPANY_SELECTION = false;

export default function LoginPage() {
  const [licensedCompanies, setLicensedCompanies] = useState<CompanyId[]>([]);
  const [loadingCompanies, setLoadingCompanies] = useState(true);

  const [mohNumber, setMohNumber] = useState("");
  const [password, setPassword] = useState("");

  const [errors, setErrors] = useState({
    mohNumber: "",
    password: "",
  });

  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  const [step, setStep] = useState<"company" | "login">(
    SHOW_COMPANY_SELECTION ? "company" : "login",
  );

  const { login } = useAuthStore();
  const { refreshCart } = useAccountStore();
  const { companyId, setCompany } = useCompanyStore();

  const [companyStatus, setCompanyStatus] = useState<Record<string, boolean>>(
    {},
  );

  const [forgotOpen, setForgotOpen] = useState(false);

  const closeForgot = (mohFromForm: string) => {
    setMohNumber(mohFromForm);
    setForgotOpen(false);
  };

  const router = useRouter();
  const t = useTranslations("login_register");

  useEffect(() => {
    async function loadCompanies() {
      try {
        if (!SHOW_COMPANY_SELECTION) {
          //!!!force everyone onto the default company!!!
          const def = process.env.NEXT_PUBLIC_DEFAULT_COMPANY as CompanyId;
          setCompany(def);
          document.cookie = `companyIdCustomerPortalApp=${def}; path=/; max-age=31536000; SameSite=Lax`;
        }

        const [statusResponse, licensesResponse] = await Promise.all([
          getCompanyStatus(),
          getLicensedCompanies(),
        ]);

        const status: Record<string, boolean> =
          statusResponse.data.result ?? {};

        const companies: CompanyId[] = licensesResponse.data.companies ?? [];

        setCompanyStatus(status);
        setLicensedCompanies(companies);

        const enabledCompanies = companies.filter(
          (company) => status[company] === true,
        );

        if (enabledCompanies.length === 1) {
          const selectedCompany = enabledCompanies[0];
          setCompany(selectedCompany);

          document.cookie = `companyIdCustomerPortalApp=${selectedCompany}; path=/; max-age=31536000; SameSite=Lax`;

          setStep("login");
        }
      } catch (error) {
        console.error("Failed to load companies:", error);
        setLicensedCompanies([]);
      } finally {
        setLoadingCompanies(false);
      }
    }

    loadCompanies();
  }, [setCompany]);

  useEffect(() => {
    if (loadingCompanies) return;

    const enabledCompanies = licensedCompanies.filter(
      (company) => companyStatus[company] === true,
    );

    if (enabledCompanies.length === 0) return;

    if (!enabledCompanies.includes(companyId)) {
      const firstAvailableCompany = enabledCompanies[0];
      setCompany(firstAvailableCompany);
      document.cookie = `companyIdCustomerPortalApp=${firstAvailableCompany}; path=/; max-age=31536000; SameSite=Lax`;
      setStep(
        !SHOW_COMPANY_SELECTION || enabledCompanies.length === 1
          ? "login"
          : "company",
      );
    }
  }, [
    loadingCompanies,
    licensedCompanies,
    companyStatus,
    companyId,
    setCompany,
  ]);

  useEffect(() => {
    const cookie = document.cookie
      .split("; ")
      .find((row) => row.startsWith("companyIdCustomerPortalApp="));

    if (!cookie) {
      document.cookie = `companyIdCustomerPortalApp=${
        process.env.NEXT_PUBLIC_DEFAULT_COMPANY
      }; path=/; max-age=31536000; SameSite=Lax`;
    }
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();

    const newErrors = {
      mohNumber: "",
      password: "",
    };

    const trimmedMohNumber = mohNumber.trim();

    if (!trimmedMohNumber) {
      newErrors.mohNumber = t("errors.moh_number_required");
    } else if (!/^(?:\d{3}|\d{6})$/.test(trimmedMohNumber)) {
      newErrors.mohNumber = t("errors.moh_number_invalid");
    }

    if (!password) {
      newErrors.password = t("errors.password_required");
    }

    setErrors(newErrors);

    if (newErrors.mohNumber || newErrors.password) {
      return;
    }

    setLoading(true);

    try {
      await login({
        moh_number: trimmedMohNumber,
        password,
      });

      setRedirecting(true);

      toast.success(t("login_success"), {
        position: "bottom-center",
      });

      setMohNumber("");
      setPassword("");

      await refreshCart();
      router.push("/");
    } catch (error: any) {
      toast.error(error?.response?.data?.message ?? t("errors.login_failed"), {
        position: "top-right",
      });
    } finally {
      setLoading(false);
    }
  }

  function selectCompany(company: CompanyId) {
    setCompany(company);

    document.cookie = `companyIdCustomerPortalApp=${company}; path=/; max-age=31536000; SameSite=Lax`;

    setStep("login");
  }

  const company = Companies[companyId];

  return (
    <div className="login-page">
      {/* Language */}
      <div className="login-language">
        <ChangeLangDropdown />
      </div>
      <InstallPWAButton className="login-pwa-button" showIcon />

      <div className="login-card">
        {/* Loading Overlay */}
        {redirecting && (
          <div className="login-overlay">
            <Spinner animation="border" variant="primary" />

            <span>{t("loading_your_account")}</span>
          </div>
        )}

        {/* ==================================================
            COMPANY SELECTION
        ================================================== */}
        {step === "company" ? (
          <>
            <div className="login-header">
              <div className="login-header-content">
                <div className="login-selection-icon">
                  <Store size={18} />
                </div>

                <h1>{t("welcome")}</h1>

                <p className="login-subtitle">
                  {t("select_company_description")}
                </p>
              </div>
            </div>

            <div className="company-grid">
              {loadingCompanies ? (
                <div className="text-center w-100 py-4">
                  <Spinner animation="border" variant="primary" />
                </div>
              ) : (
                Object.values(Companies)
                  .filter(
                    (c) =>
                      companyStatus[c.id] &&
                      licensedCompanies.includes(c.id as CompanyId),
                  )
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`company-card ${
                        c.id === companyId ? "active" : ""
                      }`}
                      disabled={loading || redirecting}
                      onClick={() => selectCompany(c.id as CompanyId)}
                    >
                      <img
                        src={c.logo}
                        alt={c.name}
                        className="company-card-logo"
                      />

                      <div className="company-card-content">
                        <h4>{c.name}</h4>
                      </div>

                      <i className="ti ti-chevron-right company-card-arrow" />
                    </button>
                  ))
              )}
            </div>
          </>
        ) : forgotOpen ? (
          <ForgotPasswordForm
            initialMohNumber={mohNumber}
            onBack={closeForgot}
          />
        ) : (
          <>
            {/* ==================================================
                LOGIN
            ================================================== */}
            <div className="login-header">
              {SHOW_COMPANY_SELECTION && (
                <button
                  type="button"
                  className="login-back-btn"
                  disabled={loading || redirecting}
                  onClick={() => setStep("company")}
                >
                  <i className="ti ti-arrow-left" />
                </button>
              )}

              <div className="login-header-content">
                <img
                  src={company.logo}
                  alt={company.name}
                  className="login-company-logo mb-5"
                />

                <h1>{t("welcome")}</h1>

                <p className="login-subtitle">
                  {t("sign_in_to_pharmacy_account")}
                </p>
              </div>
            </div>

            <form onSubmit={handleLogin}>
              {/* MOH Number */}
              <div className="login-field">
                <label className="login-label">
                  {t("pharmacy_license_number")} <span>*</span>
                </label>

                <input
                  type="text"
                  maxLength={6}
                  disabled={loading || redirecting}
                  className={`form-control ${
                    errors.mohNumber ? "is-invalid-login" : ""
                  }`}
                  placeholder={t("license_number_placeholder")}
                  value={mohNumber}
                  onChange={(e) => {
                    setMohNumber(e.target.value);

                    if (errors.mohNumber) {
                      setErrors((prev) => ({
                        ...prev,
                        mohNumber: "",
                      }));
                    }
                  }}
                  autoComplete="username"
                />

                {errors.mohNumber && (
                  <small className="login-field-error">
                    {errors.mohNumber}
                  </small>
                )}
              </div>

              {/* Password */}
              <div className="login-field">
                <label className="login-label">
                  {t("password")} <span>*</span>
                </label>

                <input
                  type="password"
                  disabled={loading || redirecting}
                  className={`form-control ${
                    errors.password ? "is-invalid-login" : ""
                  }`}
                  placeholder={t("password")}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);

                    if (errors.password) {
                      setErrors((prev) => ({
                        ...prev,
                        password: "",
                      }));
                    }
                  }}
                  autoComplete="current-password"
                />

                {errors.password && (
                  <small className="login-field-error">{errors.password}</small>
                )}
              </div>

              {/* forgot pass */}
              <button
                type="button"
                className="login-forgot-button"
                disabled={loading || redirecting}
                onClick={() => setForgotOpen(true)}
              >
                <i className="ti ti-lock" />
                <span>{t("forgot_password?")}</span>
              </button>

              {/* Login */}
              <button
                type="submit"
                className="login-button"
                disabled={loading || redirecting}
              >
                {loading || redirecting ? (
                  <>
                    <Spinner animation="border" size="sm" />

                    <span>{t("loading")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("login")}</span>

                    <i className="ti ti-arrow-right" />
                  </>
                )}
              </button>
            </form>

            {/* Request to Join */}
            <button
              type="button"
              className="request-join-button"
              disabled={loading || redirecting}
              onClick={() => router.push("/register")}
            >
              <span>{t("request_to_join")}</span>
              <i className="ti ti-arrow-right" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
