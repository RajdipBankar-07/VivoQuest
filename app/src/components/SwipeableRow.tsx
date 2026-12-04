import React, { useRef } from "react";
import { Animated, PanResponder, Text, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import { theme } from "../theme";

export function SwipeableRow({
  children,
  onSwipeDismiss,
  enabled = true,
  dismissLabel = "Dismiss",
}: {
  children: React.ReactNode;
  onSwipeDismiss: () => void;
  enabled?: boolean;
  dismissLabel?: string;
}) {
  const translateX = useRef(new Animated.Value(0)).current;

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        enabled && Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderMove: (_evt, gesture) => {
        if (!enabled) return;
        if (gesture.dx < 0) {
          translateX.setValue(Math.max(gesture.dx, -140));
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (!enabled) return;
        if (gesture.dx < -85) {
          Animated.timing(translateX, {
            toValue: -320,
            duration: 180,
            useNativeDriver: true,
          }).start(() => {
            onSwipeDismiss();
            translateX.setValue(0);
          });
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
      },
    })
  ).current;

  return (
    <View style={{ position: "relative", marginBottom: 12 }}>
      {enabled ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            right: 0,
            left: 0,
            backgroundColor: theme.colors.dangerBg,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.dangerBorder,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "flex-end",
            paddingRight: 20,
            gap: 6,
          }}
        >
          <Trash2 size={16} color={theme.colors.dangerText} strokeWidth={2.2} />
          <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.dangerText }}>
            {dismissLabel}
          </Text>
        </View>
      ) : null}
      <Animated.View style={{ transform: [{ translateX }] }} {...(enabled ? panResponder.panHandlers : {})}>
        {children}
      </Animated.View>
    </View>
  );
}
