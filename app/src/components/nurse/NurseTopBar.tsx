import React, { useEffect, useState } from "react";
import {
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Bell } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { AppLang, getNurseStr } from "../../i18n";

const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function formatLiveHeaderDate(d: Date): string {
  return `${DAYS_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

function msUntilNextMidnight(): number {
  const now = new Date();
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1
  );
  return Math.max(1000, next.getTime() - now.getTime());
}

export function getNurseHeaderTopPad(): number {
  return Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 12 : 12;
}

export function NurseTopBar({
  lang = "en",
  unreadNotifs = 0,
  subtitle,
  onOpenNotifications,
}: {
  lang?: AppLang;
  unreadNotifs?: number;
  subtitle?: string;
  onOpenNotifications?: () => void;
}) {
  const [dateText, setDateText] = useState(() => formatLiveHeaderDate(new Date()));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setDateText(formatLiveHeaderDate(new Date()));
        schedule();
      }, msUntilNextMidnight());
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  const topPad = getNurseHeaderTopPad();
  const webSafeTop =
    Platform.OS === "web"
      ? ({ paddingTop: "max(12px, calc(env(safe-area-inset-top, 0px) + 12px))" } as object)
      : { paddingTop: topPad };

  return (
    <View style={[styles.bar, webSafeTop]}>
      <View style={styles.brandRow}>
        <View style={styles.logoTile}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Path
              d="M3.5 11 12 3.5 20.5 11V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z"
              stroke="#3F1FA8"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d="M12 17.2c-2.4-1.6-3.6-2.8-3.6-4.2a1.9 1.9 0 0 1 3.6-.8 1.9 1.9 0 0 1 3.6.8c0 1.4-1.2 2.6-3.6 4.2z"
              fill="#3F1FA8"
            />
          </Svg>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={styles.brandTitle}>
            VivoQuest
          </Text>
          <Text numberOfLines={1} style={styles.dateSub}>
            {subtitle ? `${subtitle} · ${dateText}` : dateText}
          </Text>
        </View>
      </View>

      {onOpenNotifications ? (
        <TouchableOpacity
          onPress={onOpenNotifications}
          accessibilityRole="button"
          accessibilityLabel={getNurseStr(lang, "notifications")}
          style={styles.bellBtn}
          activeOpacity={0.75}
        >
          <Bell size={20} color="#FFFFFF" strokeWidth={2.1} />
          {unreadNotifs > 0 ? (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>
                {unreadNotifs > 9 ? "9+" : unreadNotifs}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "#3F1FA8",
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 20,
    shadowColor: "#1E1540",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  logoTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  brandTitle: {
    fontSize: 18.5,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.2,
  },
  dateSub: {
    fontSize: 12,
    fontWeight: "500",
    color: "rgba(255,255,255,0.85)",
    marginTop: 1,
  },
  bellBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  bellBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: "#E53935",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#3F1FA8",
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
  },
});
