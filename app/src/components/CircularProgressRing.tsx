import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { theme } from "../theme";

export function CircularProgressRing({
  progress,
  size = 76,
  strokeWidth = 8,
  label,
  sublabel,
  color = theme.colors.primary,
  trackColor = theme.colors.primarySoft,
  textColor = theme.colors.textPrimary,
}: {
  progress: number;
  size?: number;
  strokeWidth?: number;
  label: string;
  sublabel?: string;
  color?: string;
  trackColor?: string;
  textColor?: string;
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped);

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      <View style={{ position: "absolute", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: size >= 72 ? 16 : 13, fontWeight: "800", color: textColor }}>{label}</Text>
        {sublabel ? (
          <Text style={{ fontSize: 10, fontWeight: "600", color: theme.colors.textSecondary }}>{sublabel}</Text>
        ) : null}
      </View>
    </View>
  );
}
