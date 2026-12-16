export const APP_ICON_VERSION = process.env.NEXT_PUBLIC_APP_ICON_VERSION || "2";
const STORAGE_KEY = "appIconVersion";

export const isInstalledApp = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (window.navigator as any).standalone === true;

export const iconNeedsReinstall = () =>
  localStorage.getItem(STORAGE_KEY) !== APP_ICON_VERSION;

export const confirmIconVersion = () =>
  localStorage.setItem(STORAGE_KEY, APP_ICON_VERSION);
