import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, Text, TextInput, TouchableOpacity, View } from "react-native";
import { PatientMessageItem } from "../api";
import { AppLang } from "../i18n";

export interface ChatDeleteStrings {
  deleteForMe: string;
  deleteForEveryone: string;
  edit: string;
  editedLabel: string;
  copy: string;
  selectMultiple: string;
  cancel: string;
  clearChat: string;
  deletedPlaceholder: string;
  confirmDeleteSingle: string;
  confirmDeleteMulti: (n: number) => string;
  confirmClearChat: string;
  selectedCount: (n: number) => string;
  deleteBtn: string;
  clearBtn: string;
  emptyCleared: string;
  copiedNotice: string;
}

const STRINGS: Record<AppLang, ChatDeleteStrings> = {
  en: {
    deleteForMe: "Delete for me",
    deleteForEveryone: "Delete for everyone",
    edit: "Edit",
    editedLabel: "Edited",
    copy: "Copy",
    selectMultiple: "Select multiple",
    cancel: "Cancel",
    clearChat: "Clear chat",
    deletedPlaceholder: "This message was deleted",
    confirmDeleteSingle: "Delete this message?",
    confirmDeleteMulti: (n) => `Delete ${n} messages?`,
    confirmClearChat: "Clear all messages from this chat? The other person will still see them.",
    selectedCount: (n) => `${n} selected`,
    deleteBtn: "Delete",
    clearBtn: "Clear",
    emptyCleared: "No messages yet",
    copiedNotice: "Copied",
  },
  hi: {
    deleteForMe: "मेरे लिए हटाएं",
    deleteForEveryone: "सभी के लिए हटाएं",
    edit: "संपादित करें",
    editedLabel: "संपादित",
    copy: "कॉपी करें",
    selectMultiple: "कई चुनें",
    cancel: "रद्द करें",
    clearChat: "चैट साफ़ करें",
    deletedPlaceholder: "यह संदेश हटाया गया",
    confirmDeleteSingle: "यह संदेश हटाएं?",
    confirmDeleteMulti: (n) => `${n} संदेश हटाएं?`,
    confirmClearChat: "इस चैट के सभी संदेश हटाएं? दूसरे व्यक्ति को वे फिर भी दिखेंगे।",
    selectedCount: (n) => `${n} चुने गए`,
    deleteBtn: "हटाएं",
    clearBtn: "साफ़ करें",
    emptyCleared: "अभी कोई संदेश नहीं है",
    copiedNotice: "कॉपी किया गया",
  },
  mr: {
    deleteForMe: "माझ्यासाठी हटवा",
    deleteForEveryone: "सर्वांसाठी हटवा",
    edit: "संपादित करा",
    editedLabel: "संपादित",
    copy: "कॉपी करा",
    selectMultiple: "अनेक निवडा",
    cancel: "रद्द करा",
    clearChat: "चॅट साफ करा",
    deletedPlaceholder: "हा संदेश हटवला आहे",
    confirmDeleteSingle: "हा संदेश हटवायचा?",
    confirmDeleteMulti: (n) => `${n} संदेश हटवायचे?`,
    confirmClearChat: "या चॅटमधील सर्व संदेश साफ करायचे? समोरच्या व्यक्तीला ते तरीही दिसतील.",
    selectedCount: (n) => `${n} निवडले`,
    deleteBtn: "हटवा",
    clearBtn: "साफ करा",
    emptyCleared: "अद्याप कोणतेही संदेश नाहीत",
    copiedNotice: "कॉपी केले",
  },
};

export function getChatDeleteStrings(lang: AppLang = "en"): ChatDeleteStrings {
  return STRINGS[lang] || STRINGS.en;
}

export function isMessageDeletableForEveryone(m: PatientMessageItem): boolean {
  if (m.deleted_for_everyone || !m.is_mine) return false;
  if (typeof m.can_delete_for_everyone === "boolean") {
    return m.can_delete_for_everyone;
  }
  const createdMs = new Date(m.created_at).getTime();
  if (Number.isNaN(createdMs)) return false;
  return Date.now() - createdMs <= 60 * 60 * 1000;
}

export function isMessageEditable(m: PatientMessageItem): boolean {
  if (m.deleted_for_everyone || !m.is_mine) return false;
  if ((m.message_type || "TEXT") !== "TEXT") return false;
  if (typeof m.can_edit === "boolean") {
    return m.can_edit;
  }
  const createdMs = new Date(m.created_at).getTime();
  if (Number.isNaN(createdMs)) return false;
  return Date.now() - createdMs <= 15 * 60 * 1000;
}

export async function copyTextSafely(text: string): Promise<void> {
  try {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const rn = require("react-native");
    if (rn?.Clipboard?.setString) {
      rn.Clipboard.setString(text);
    }
  } catch {
    // ignore if clipboard not available
  }
}

export function ChatSelectionBar({
  count,
  lang = "en",
  onDeletePress,
  onCancelPress,
}: {
  count: number;
  lang?: AppLang;
  onDeletePress: () => void;
  onCancelPress: () => void;
}) {
  const s = getChatDeleteStrings(lang);
  return (
    <View
      style={{
        backgroundColor: "#5B33D6",
        paddingHorizontal: 14,
        paddingVertical: 10,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
        {s.selectedCount(count)}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TouchableOpacity
          onPress={onDeletePress}
          disabled={count === 0}
          style={{
            minHeight: 48,
            paddingHorizontal: 16,
            borderRadius: 12,
            backgroundColor: "#FFFFFF",
            alignItems: "center",
            justifyContent: "center",
            opacity: count === 0 ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "700", color: "#B3261E" }}>{s.deleteBtn}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onCancelPress}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: 12,
            backgroundColor: "rgba(255,255,255,0.2)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>{s.cancel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function ChatDeleteActionSheet({
  visible,
  lang = "en",
  canDeleteForEveryone,
  canEdit = false,
  canCopy,
  showSelectMultiple,
  onDeleteForMe,
  onDeleteForEveryone,
  onEdit,
  onCopy,
  onSelectMultiple,
  onClose,
}: {
  visible: boolean;
  lang?: AppLang;
  canDeleteForEveryone: boolean;
  canEdit?: boolean;
  canCopy: boolean;
  showSelectMultiple: boolean;
  onDeleteForMe: () => void;
  onDeleteForEveryone: () => void;
  onEdit?: () => void;
  onCopy: () => void;
  onSelectMultiple: () => void;
  onClose: () => void;
}) {
  const s = getChatDeleteStrings(lang);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: "rgba(17, 12, 34, 0.45)",
          justifyContent: "flex-end",
        }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            backgroundColor: "#FFFFFF",
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingHorizontal: 18,
            paddingTop: 14,
            paddingBottom: 24,
            gap: 10,
          }}
        >
          <View
            style={{
              width: 40,
              height: 4,
              borderRadius: 2,
              backgroundColor: "#D8D2EC",
              alignSelf: "center",
              marginBottom: 4,
            }}
          />
          {canDeleteForEveryone ? (
            <TouchableOpacity
              onPress={onDeleteForEveryone}
              style={{
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#FDE8E6",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#B3261E" }}>
                {s.deleteForEveryone}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={onDeleteForMe}
            style={{
              minHeight: 48,
              borderRadius: 14,
              backgroundColor: "#F5F3FF",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
              {s.deleteForMe}
            </Text>
          </TouchableOpacity>

          {canEdit && onEdit ? (
            <TouchableOpacity
              onPress={onEdit}
              style={{
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#F5F3FF",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#4520B8" }}>{s.edit}</Text>
            </TouchableOpacity>
          ) : null}

          {canCopy ? (
            <TouchableOpacity
              onPress={onCopy}
              style={{
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#F5F3FF",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B33D6" }}>{s.copy}</Text>
            </TouchableOpacity>
          ) : null}

          {showSelectMultiple ? (
            <TouchableOpacity
              onPress={onSelectMultiple}
              style={{
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#F5F3FF",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B33D6" }}>
                {s.selectMultiple}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={onClose}
            style={{
              minHeight: 48,
              borderRadius: 14,
              backgroundColor: "#FFFFFF",
              borderWidth: 1,
              borderColor: "#E5DEFF",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B5478" }}>{s.cancel}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function ChatHeaderMenuModal({
  visible,
  lang = "en",
  onClearChat,
  onClose,
}: {
  visible: boolean;
  lang?: AppLang;
  onClearChat: () => void;
  onClose: () => void;
}) {
  const s = getChatDeleteStrings(lang);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: "rgba(17, 12, 34, 0.35)",
          justifyContent: "flex-end",
        }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            backgroundColor: "#FFFFFF",
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingHorizontal: 18,
            paddingTop: 16,
            paddingBottom: 24,
            gap: 10,
          }}
        >
          <TouchableOpacity
            onPress={onClearChat}
            style={{
              minHeight: 48,
              borderRadius: 14,
              backgroundColor: "#FDE8E6",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#B3261E" }}>
              {s.clearChat}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onClose}
            style={{
              minHeight: 48,
              borderRadius: 14,
              backgroundColor: "#F5F3FF",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B5478" }}>{s.cancel}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function ChatConfirmDialog({
  visible,
  message,
  confirmLabel,
  cancelLabel,
  busy = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(17, 12, 34, 0.5)",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 20,
            padding: 20,
            gap: 16,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#1E1540", lineHeight: 22 }}>
            {message}
          </Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity
              disabled={busy}
              onPress={onCancel}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#F5F3FF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B5478" }}>
                {cancelLabel}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={onConfirm}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 14,
                backgroundColor: "#B3261E",
                alignItems: "center",
                justifyContent: "center",
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                {confirmLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function ChatEditModal({
  visible,
  initialText,
  busy = false,
  lang = "en",
  onSave,
  onCancel,
}: {
  visible: boolean;
  initialText: string;
  busy?: boolean;
  lang?: AppLang;
  onSave: (newText: string) => void;
  onCancel: () => void;
}) {
  const s = getChatDeleteStrings(lang);
  const [text, setText] = useState(initialText);

  useEffect(() => {
    if (visible) setText(initialText);
  }, [visible, initialText]);

  const trimmed = text.trim();
  const canSave = trimmed.length > 0 && !busy;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(17, 12, 34, 0.45)",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 20,
            padding: 20,
            gap: 14,
          }}
        >
          <Text style={{ fontSize: 17, fontWeight: "700", color: "#1E1540" }}>{s.edit}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            autoFocus
            maxLength={2000}
            style={{
              borderWidth: 1,
              borderColor: "#D8D2EC",
              borderRadius: 14,
              padding: 12,
              fontSize: 15,
              color: "#1E1540",
              minHeight: 80,
              maxHeight: 180,
              textAlignVertical: "top",
            }}
          />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity
              disabled={busy}
              onPress={onCancel}
              style={{
                flex: 1,
                minHeight: 46,
                borderRadius: 14,
                backgroundColor: "#F5F3FF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B33D6" }}>{s.cancel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={!canSave}
              onPress={() => onSave(trimmed)}
              style={{
                flex: 1,
                minHeight: 46,
                borderRadius: 14,
                backgroundColor: "#5B33D6",
                alignItems: "center",
                justifyContent: "center",
                opacity: canSave ? 1 : 0.5,
              }}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
