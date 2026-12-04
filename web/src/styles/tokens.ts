/**
 * VivoQuest Design Tokens — single source of truth for the healthcare palette,
 * typography scale, spacing, radii, and status semantics.
 */
export const tokens = {
  colors: {
    primary: "#0F766E",
    primaryHover: "#115E59",
    primarySoft: "#CCFBF1",
    primaryText: "#134E4A",

    bgPage: "#F4F7FA",
    bgCard: "#FFFFFF",
    bgSubtle: "#F8FAFC",
    border: "#E2E8F0",
    borderStrong: "#CBD5E1",

    textPrimary: "#0F172A",
    textSecondary: "#475569",
    textMuted: "#64748B",

    status: {
      success: { bg: "#DCFCE7", text: "#166534", border: "#BBF7D0" },
      warning: { bg: "#FEF3C7", text: "#92400E", border: "#FDE68A" },
      danger: { bg: "#FEE2E2", text: "#991B1B", border: "#FECACA" },
      info: { bg: "#DBEAFE", text: "#1E40AF", border: "#BFDBFE" },
      neutral: { bg: "#F1F5F9", text: "#334155", border: "#E2E8F0" },
    },
  },
  radii: {
    sm: "0.375rem",
    md: "0.5rem",
    lg: "0.75rem",
    xl: "1rem",
  },
  shadows: {
    card: "0 1px 3px 0 rgb(15 23 42 / 0.06), 0 1px 2px -1px rgb(15 23 42 / 0.04)",
    modal: "0 20px 25px -5px rgb(15 23 42 / 0.12), 0 8px 10px -6px rgb(15 23 42 / 0.08)",
  },
} as const;
