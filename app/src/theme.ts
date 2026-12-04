export const theme = {
  colors: {
    primary: "#0F766E",
    primaryDark: "#115E59",
    primaryLight: "#14B8A6",
    primarySoft: "#CCFBF1",
    primaryTint: "#F0FDFA",
    background: "#F4F7FA",
    card: "#FFFFFF",
    surfaceTint: "#F8FAFC",
    border: "#E2E8F0",
    borderStrong: "#CBD5E1",
    textPrimary: "#0F172A",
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
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
    full: 999,
  },
  shadow: {
    card: {
      shadowColor: "#0F172A",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 8,
      elevation: 2,
    },
    elevated: {
      shadowColor: "#0F766E",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
  },
} as const;
