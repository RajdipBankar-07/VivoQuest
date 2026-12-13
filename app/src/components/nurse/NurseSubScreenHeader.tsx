import React from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { getNurseHeaderTopPad } from "./NurseTopBar";

export function NurseSubScreenHeader({
  title,
  subtitle,
  onBack,
  rightAction,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightAction?: React.ReactNode;
}) {
  const topPad = getNurseHeaderTopPad();
  const webSafeTop =
    Platform.OS === "web"
      ? ({ paddingTop: "max(12px, calc(env(safe-area-inset-top, 0px) + 12px))" } as object)
      : { paddingTop: topPad };

  return (
    <View style={[styles.bar, webSafeTop]}>
      <TouchableOpacity
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        activeOpacity={0.75}
        style={styles.backBtn}
      >
        <ChevronLeft size={22} color="#FFFFFF" strokeWidth={2.3} />
      </TouchableOpacity>

      <View style={styles.titleWrap}>
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {rightAction ? <View style={styles.rightWrap}>{rightAction}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "#3F1FA8",
    paddingHorizontal: 12,
    paddingBottom: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    zIndex: 20,
    shadowColor: "#1E1540",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  title: {
    fontSize: 19,
    fontWeight: "800",
    color: "#FFFFFF",
    lineHeight: 24,
  },
  subtitle: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.82)",
    marginTop: 2,
  },
  rightWrap: {
    flexShrink: 0,
  },
});
