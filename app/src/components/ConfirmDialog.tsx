import React from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { theme } from "../theme";

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(15, 23, 42, 0.55)",
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 380,
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            padding: 20,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
            {title}
          </Text>
          <Text style={{ fontSize: 15, color: theme.colors.textSecondary, marginTop: 8, lineHeight: 22 }}>
            {message}
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
            <TouchableOpacity
              disabled={busy}
              onPress={onCancel}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
                backgroundColor: "#FFFFFF",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={onConfirm}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: theme.radii.md,
                backgroundColor: danger ? theme.colors.dangerText : theme.colors.primary,
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                {busy ? "Please wait..." : confirmLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
