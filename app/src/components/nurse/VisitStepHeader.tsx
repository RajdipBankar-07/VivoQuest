import React, { useState } from "react";
import { Platform, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ArrowLeft, WifiOff } from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

export type VisitFlowStep = 1 | 2 | 3 | 4 | 5;

const STEPS: { num: VisitFlowStep; label: string }[] = [
  { num: 1, label: "Before" },
  { num: 2, label: "Vitals" },
  { num: 3, label: "Checkups" },
  { num: 4, label: "Notes" },
  { num: 5, label: "Extras" },
];

export function VisitStepHeader({
  title,
  currentStep,
  onBack,
  onSaveDraft,
  draftMsg,
  isOffline = false,
}: {
  title: string;
  currentStep: VisitFlowStep;
  onBack: () => void;
  onSaveDraft?: () => void;
  draftMsg?: string;
  isOffline?: boolean;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const topPad = Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 8 : 50;

  return (
    <View>
      {isOffline ? (
        <View style={styles.offlineBanner}>
          <WifiOff size={14} color="#92400E" />
          <Text style={styles.offlineText}>Offline · changes will sync later</Text>
        </View>
      ) : null}

      <View
        style={[styles.hero, { paddingTop: topPad }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== size.width || height !== size.height) {
            setSize({ width, height });
          }
        }}
      >
        {size.width > 0 && size.height > 0 && (
          <Svg
            width={size.width}
            height={size.height}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="visitStepGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#3F1FA8" />
                <Stop offset="1" stopColor="#6D42E8" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={size.width} height={size.height} fill="url(#visitStepGrad)" />
          </Svg>
        )}

        <View style={styles.topBar}>
          <TouchableOpacity
            onPress={onBack}
            accessibilityLabel="Back"
            style={styles.backBtn}
            activeOpacity={0.75}
          >
            <ArrowLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <Text numberOfLines={1} style={styles.title}>
            {title}
          </Text>
          {onSaveDraft ? (
            <TouchableOpacity
              onPress={onSaveDraft}
              style={styles.draftBtn}
              activeOpacity={0.75}
            >
              <Text style={styles.draftBtnText}>{draftMsg ? "Saved" : "Save draft"}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.progressRow}>
          {STEPS.map((st) => {
            const active = st.num === currentStep;
            const done = st.num < currentStep;
            return (
              <View key={st.num} style={styles.stepCol}>
                <View
                  style={[
                    styles.stepBar,
                    {
                      backgroundColor: active
                        ? "#FFFFFF"
                        : done
                          ? "rgba(255,255,255,0.75)"
                          : "rgba(255,255,255,0.28)",
                    },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.stepLabel,
                    {
                      color: active ? "#FFFFFF" : "rgba(255,255,255,0.78)",
                      fontWeight: active ? "800" : "600",
                    },
                  ]}
                >
                  {st.label}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 14,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  offlineText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#92400E",
  },
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: "hidden",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  draftBtn: {
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    minHeight: 36,
    justifyContent: "center",
  },
  draftBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  progressRow: {
    flexDirection: "row",
    gap: 6,
  },
  stepCol: {
    flex: 1,
    gap: 4,
  },
  stepBar: {
    height: 4,
    borderRadius: 2,
  },
  stepLabel: {
    fontSize: 11,
  },
});
