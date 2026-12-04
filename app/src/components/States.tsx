import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Inbox } from "lucide-react-native";
import { theme } from "../theme";

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: theme.colors.borderStrong,
        padding: 24,
        alignItems: "center",
        marginBottom: 12,
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: theme.colors.primaryTint,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 10,
        }}
      >
        {icon || <Inbox size={24} color={theme.colors.primary} strokeWidth={2} />}
      </View>
      <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, textAlign: "center" }}>
        {title}
      </Text>
      <Text style={{ fontSize: 14, color: theme.colors.textSecondary, textAlign: "center", marginTop: 4, lineHeight: 20 }}>
        {description}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          style={{
            marginTop: 14,
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radii.md,
            paddingHorizontal: 16,
            paddingVertical: 10,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function LoadingState({ count = 3 }: { count?: number }) {
  return (
    <View style={{ gap: 12 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 16,
            gap: 10,
          }}
        >
          <View style={{ height: 16, width: "55%", borderRadius: 6, backgroundColor: theme.colors.border }} />
          <View style={{ height: 12, width: "85%", borderRadius: 6, backgroundColor: theme.colors.primaryTint }} />
          <View style={{ height: 12, width: "40%", borderRadius: 6, backgroundColor: theme.colors.primaryTint }} />
        </View>
      ))}
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.dangerBg,
        borderRadius: theme.radii.md,
        borderWidth: 1,
        borderColor: theme.colors.dangerBorder,
        padding: 14,
        marginBottom: 14,
      }}
    >
      <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.dangerText }}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity
          onPress={onRetry}
          style={{
            marginTop: 10,
            alignSelf: "flex-start",
            backgroundColor: "#FFFFFF",
            borderRadius: theme.radii.sm,
            borderWidth: 1,
            borderColor: theme.colors.dangerBorder,
            paddingHorizontal: 12,
            paddingVertical: 7,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.dangerText }}>Try Again</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
