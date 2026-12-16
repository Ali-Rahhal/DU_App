import "../styles/theme.scss";
import "react-toastify/dist/ReactToastify.css";
import fr from "../../locales/fr.json";
import en from "../../locales/en.json";
import Head from "next/head";

import { useEffect } from "react";
import { useRouter } from "next/router";
import { useAccountStore, useAuthStore } from "@/store/zustand";
import { Poppins, Nunito } from "next/font/google";
import dynamic from "next/dynamic";
import { NextIntlClientProvider } from "next-intl";
import { useCompanyAssets } from "@/hooks/useCompanyAssets";
import PWAProvider from "@/components/common/PWAProvider";
import NextNProgress from "nextjs-progressbar";
import { Slide } from "react-toastify";
import AppIconNotice from "@/components/common/AppIconNotice";
const ToastContainer = dynamic(
  () => import("react-toastify").then((mod) => mod.ToastContainer),
  { ssr: false },
);

const headingFont = Poppins({
  weight: ["200", "300", "400", "500", "600", "700", "800", "900"],
  display: "swap",
  subsets: ["latin"],
  variable: "--heading-font",
});
const bodyFont = Nunito({
  weight: ["200", "300", "400", "600", "700", "800", "900"],
  display: "swap",
  subsets: ["latin"],
  variable: "--body-font",
});

function App({ Component, pageProps }) {
  const router = useRouter();
  const { refreshUserInfo, refreshCart } = useAccountStore();
  const { isAuth, logout, syncSession } = useAuthStore();
  const { locale } = router;
  const {
    companyHydrated,
    companyDisabled,
    companyStatusLoaded,
    checkCompanyEnabled,
    companyName,
    companyFavicon,
  } = useCompanyAssets();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // Only reload when an existing service worker is replaced.
    if (!navigator.serviceWorker.controller) return;

    let refreshing = false;

    const handleControllerChange = () => {
      if (refreshing) return;

      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange,
    );

    return () => {
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        handleControllerChange,
      );
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const checkForUpdate = () => {
      navigator.serviceWorker.getRegistration().then((reg) => reg?.update());
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") checkForUpdate();
    };

    document.addEventListener("visibilitychange", onVisible);
    const interval = setInterval(checkForUpdate, 30 * 60 * 1000); // every 30 min

    checkForUpdate();

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!companyHydrated) return;
    checkCompanyEnabled();
  }, [companyHydrated]);

  useEffect(() => {
    if (!companyStatusLoaded) return;

    if (companyDisabled) {
      logout();
      router.push("/login");
    }
  }, [companyStatusLoaded, companyDisabled]);

  useEffect(() => {
    if (!isAuth) return;
    refreshUserInfo();
    refreshCart();
  }, [router.pathname, isAuth]);

  useEffect(() => {
    syncSession();

    const onVisible = () => {
      if (document.visibilityState === "visible") syncSession();
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const messages = locale === "fr" ? fr : en;

  return (
    <>
      <Head>
        <title>{companyHydrated ? companyName : "Loading..."}</title>
        <meta name="description" content="" />
        <link rel="icon" href={companyHydrated ? companyFavicon : ""} />

        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="icon/apple-touch-icon.png"
        />

        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Head>
      <div className={headingFont.variable + " " + bodyFont.variable}>
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          <PWAProvider />
          <NextNProgress color="#5B8DEF" height={4} showOnShallow={true} />
          <Component {...pageProps} />
          <ToastContainer
            position="top-center"
            autoClose={1500}
            hideProgressBar={true}
            draggable
            pauseOnHover
            newestOnTop
            transition={Slide}
          />
          <AppIconNotice />
        </NextIntlClientProvider>
      </div>
    </>
  );
}

export default App;
