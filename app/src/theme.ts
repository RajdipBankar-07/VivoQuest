export const theme = {
  colors: {
    primary: "#0F766E",
    primaryDark: "#115E59",
    primarySoft: "#CCFBF1",
    primaryTint: "#F0FDFA",
    background: "#F4F7FA",
    card: "#FFFFFF",
    border: "#E2E8F0",
    borderStrong: "#CBD5E1",
    textPrimary: "#172033",
    textSecondary: "#64748B",
    textMuted: "#94A3B8",

    successBg: "#DCFCE7",
    successText: "#166534",
    successBorder: "#BBF7D0",

    warningBg: "#FEF3C7",
    warningText: "#92400E",
    warningBorder: "#FDE68A",

    dangerBg: "#FEE2E2",
    dangerText: "#991B1B",
    dangerBorder: "#FECACA",

    infoBg: "#DBEAFE",
    infoText: "#1E40AF",
    infoBorder: "#BFDBFE",

    neutralBg: "#F1F5F9",
    neutralText: "#334155",
    neutralBorder: "#E2E8F0",
  },
  radii: {
    sm: 8,
    md: 12,
    lg: 16,
    full: 999,
  },
  shadow: {
    card: {
      shadowColor: "#0F172A",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 2,
    },
  },
} as const;
