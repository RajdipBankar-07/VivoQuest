import { Platform } from "react-native";

export const theme = {
  colors: {
    // Official Brand Colours (VivoQuest Colour & Typography PDF)
    primary: "#6D42E8", // Purple: logo, primary buttons, links, focus rings, active tabs
    primaryDark: "#4520B8", // Deep purple: pressed states, eyebrow labels, purple text on tints
    primaryLight: "#6D42E8",
    primarySoft: "#EAE4FF", // Lavender tint: selected rows, chips, icon backgrounds, callouts
    primaryTint: "#F3F0FF", // Soft tint: section bands and subtle backgrounds
    background: "#F7F5FF", // Page ground

    // Text & Neutrals
    card: "#FFFFFF",
    surfaceTint: "#F3F0FF",
    border: "#D8D2EC",
    borderStrong: "#D8D2EC",
    textPrimary: "#1E1636", // Ink
    textSecondary: "#4B5565", // Slate text
    textMuted: "#4B5565",

    // Semantic Status Colours (PDF source of truth)
    successBg: "#E6F4EC",
    successText: "#1B6E3C",
    successBorder: "#B7E1C7",

    warningBg: "#FFE7A8",
    warningText: "#8A5A00",
    warningBorder: "#F5D076",

    dangerBg: "#FBE9EA",
    dangerText: "#B42332",
    dangerBorder: "#F5C2C7",

    infoBg: "#EAE4FF",
    infoText: "#4520B8",
    infoBorder: "#D8D2EC",

    neutralBg: "#F3F0FF",
    neutralText: "#1E1636",
    neutralBorder: "#D8D2EC",
  },
  typography: {
    fontFamily: Platform.select({
      web: "'Google Sans Flex', 'Google Sans', 'Roboto Flex', 'Segoe UI', Arial, sans-serif",
      android: "sans-serif",
      ios: "System",
      default: "sans-serif",
    }),
    weights: {
      regular: "400" as const,
      medium: "500" as const,
      semibold: "600" as const,
      bold: "700" as const,
    },
    scale: {
      display: { fontSize: 56, lineHeight: 59, fontWeight: "700" as const },
      h1: { fontSize: 32, lineHeight: 36, fontWeight: "700" as const },
      h2: { fontSize: 24, lineHeight: 28, fontWeight: "700" as const },
      h3: { fontSize: 20, lineHeight: 24, fontWeight: "600" as const },
      body: { fontSize: 16, lineHeight: 24, fontWeight: "400" as const },
      small: { fontSize: 14, lineHeight: 20, fontWeight: "400" as const },
      eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: "600" as const, letterSpacing: 1.6 },
    },
  },
  radii: {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
    full: 999,
  },
  shadow: {
    card: {
      shadowColor: "#1E1636",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
      elevation: 2,
    },
    elevated: {
      shadowColor: "#4520B8",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.14,
      shadowRadius: 12,
      elevation: 4,
    },
  },
} as const;
