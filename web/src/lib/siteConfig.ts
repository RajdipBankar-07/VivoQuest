export const SITE_CONFIG = {
  /** Leave empty until real app store / download URLs are provided */
  APP_DOWNLOAD_URL: "",
  ANDROID_APP_URL: "",
  IOS_APP_URL: "",
  /** Set to true once official SVG badges are placed in web/public/store-badges/ */
  USE_OFFICIAL_STORE_BADGES: false,
  /** Leave empty until real WhatsApp support URL is provided */
  HELP_WHATSAPP_URL: "",
  /** Central support phone number */
  HELP_PHONE: "9240299624",
  /** Emergency helpline number */
  EMERGENCY_PHONE: "92402999",
  /** Current deployment environment label */
  ENVIRONMENT: process.env.NEXT_PUBLIC_APP_ENV || "Local",
  /** Supported cities for homecare service requests */
  SERVICE_CITIES: ["Mumbai", "Thane", "Navi Mumbai"] as const,
} as const;
