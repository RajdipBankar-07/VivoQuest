import React from "react";
import { Text, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { theme } from "../theme";

export function VivoQuestLogo({
  size = 34,
  showWordmark = true,
  showTagline = false,
  subtitle,
}: {
  size?: number;
  showWordmark?: boolean;
  showTagline?: boolean;
  subtitle?: string;
}) {
  const { width } = useWindowDimensions();
  const canShowTagline = showTagline && width >= 370;

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          backgroundColor: "#3F22B0",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill="none">
          <Path
            d="M3.5 11 12 3.5 20.5 11V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z"
            stroke="#FFFFFF"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M12 17.2c-2.4-1.6-3.6-2.8-3.6-4.2a1.9 1.9 0 0 1 3.6-.8 1.9 1.9 0 0 1 3.6.8c0 1.4-1.2 2.6-3.6 4.2z"
            fill="#FFFFFF"
          />
        </Svg>
      </View>

      {showWordmark ? (
        <View>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.colors.textPrimary,
              letterSpacing: -0.3,
              lineHeight: 20,
            }}
          >
            VivoQuest
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={{
                fontSize: 13,
                fontWeight: "500",
                color: theme.colors.textSecondary,
                lineHeight: 17,
                marginTop: 1,
              }}
            >
              {subtitle}
            </Text>
          ) : canShowTagline ? (
            <Text
              style={{
                fontSize: 12,
                fontWeight: "400",
                color: theme.colors.textSecondary,
                lineHeight: 14,
              }}
            >
              Care, Closer to Home
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
