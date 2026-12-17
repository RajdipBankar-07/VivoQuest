import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MessageCircle, MoreVertical, Send } from "lucide-react-native";
import {
  clearChatMessages,
  deleteChatMessages,
  fetchMessages,
  MessagesThreadResponse,
  PatientMessageItem,
  sendMessage,
} from "../../api";
import {
  ChatConfirmDialog,
  ChatDeleteActionSheet,
  ChatHeaderMenuModal,
  ChatSelectionBar,
  copyTextSafely,
  getChatDeleteStrings,
  isMessageDeletableForEveryone,
} from "../../components/ChatDeleteModals";
import { FamilyHeader } from "../../components/FamilyHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

function formatClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function FamilyChatScreen({
  token,
  patientName,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenAdminChat,
  onLogout,
}: {
  token: string;
  patientName?: string;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenAdminChat?: () => void;
  onLogout?: () => void;
}) {
  const [thread, setThread] = useState<MessagesThreadResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [confirmScope, setConfirmScope] = useState<"for_me" | "for_everyone" | "clear" | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const delStr = getChatDeleteStrings("en");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setThread(await fetchMessages(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load chat");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2000);
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await sendMessage(token, text);
      setDraft("");
      setThread((prev) =>
        prev
          ? { ...prev, messages: [...prev.messages, created] }
          : prev
      );
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) setMultiSelectMode(false);
      return next;
    });
  }

  async function handleConfirmDeleteOrClear() {
    if (!confirmScope || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (confirmScope === "clear") {
        await clearChatMessages(token, thread?.patient_id);
        setConfirmScope(null);
        await load(true);
      } else {
        await deleteChatMessages(token, selectedIds, confirmScope);
        setConfirmScope(null);
        setSelectedIds([]);
        setMultiSelectMode(false);
        await load(true);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not complete action");
    } finally {
      setDeleteBusy(false);
    }
  }

  const membersSummary =
    thread?.members && thread.members.length > 0
      ? thread.members.map((m) => m.full_name).join(", ")
      : patientName || "Care Circle";

  const selectedMsgs = (thread?.messages || []).filter((m) => selectedIds.includes(m.id));
  const canDeleteAll =
    selectedMsgs.length > 0 && selectedMsgs.every((m) => isMessageDeletableForEveryone(m));

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
    >
      <FamilyHeader
        topInset={topInset}
        unreadCount={unreadCount}
        patientFirstName={(patientName || "Patient").split(" ")[0]}
        onOpenNotifications={onOpenNotifications}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />
      <View
        style={{
          backgroundColor: theme.colors.card,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          paddingVertical: 10,
          paddingHorizontal: 16,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
            Care Circle Chat
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 14, color: theme.colors.textSecondary }}>
            {membersSummary}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="Chat options"
          onPress={() => setHeaderMenuOpen(true)}
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            backgroundColor: theme.colors.primaryTint,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <MoreVertical size={20} color={theme.colors.primary} />
        </TouchableOpacity>
      </View>

      {multiSelectMode ? (
        <ChatSelectionBar
          count={selectedIds.length}
          lang="en"
          onCancelPress={() => {
            setMultiSelectMode(false);
            setSelectedIds([]);
          }}
          onDeletePress={() => setActionSheetOpen(true)}
        />
      ) : null}

      {toast ? (
        <View style={{ backgroundColor: theme.colors.successBg, padding: 10 }}>
          <Text style={{ color: theme.colors.successText, fontWeight: "700", textAlign: "center" }}>{toast}</Text>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 20, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !thread || thread.messages.length === 0 ? (
          <EmptyState
            icon={<MessageCircle size={26} color={theme.colors.primary} />}
            title="Care Circle Chat"
            description="Messages sent from now on are visible to everyone in the Care Circle."
          />
        ) : (
          thread.messages.map((m: PatientMessageItem) => {
            const isSelected = selectedIds.includes(m.id);
            return (
              <TouchableOpacity
                key={m.id}
                activeOpacity={0.85}
                onLongPress={() => {
                  setMultiSelectMode(true);
                  setSelectedIds([m.id]);
                }}
                onPress={() => {
                  if (multiSelectMode) toggleSelect(m.id);
                }}
                style={{
                  alignSelf: m.is_mine ? "flex-end" : "flex-start",
                  maxWidth: "82%",
                  marginBottom: 10,
                  borderRadius: 18,
                  padding: isSelected ? 4 : 0,
                  backgroundColor: isSelected ? "#EDE7FF" : "transparent",
                }}
              >
                {m.deleted_for_everyone ? (
                  <View
                    style={{
                      backgroundColor: "#F8F7FC",
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      borderRadius: 16,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontStyle: "italic", color: theme.colors.textSecondary }}>
                      {delStr.deletedPlaceholder}
                    </Text>
                  </View>
                ) : (
                  <View
                    style={{
                      backgroundColor: m.is_mine ? theme.colors.primary : "#FFFFFF",
                      borderRadius: 16,
                      borderWidth: m.is_mine ? 0 : 1,
                      borderColor: theme.colors.border,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    {!m.is_mine && m.sender_name ? (
                      <Text style={{ fontSize: 11.5, fontWeight: "800", color: theme.colors.primary, marginBottom: 3 }}>
                        {m.sender_name}
                        {m.sender_role ? ` · ${m.sender_role.toUpperCase()}` : ""}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 14.5, color: m.is_mine ? "#FFFFFF" : theme.colors.textPrimary, lineHeight: 20 }}>
                      {m.body}
                    </Text>
                  </View>
                )}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: m.is_mine ? "flex-end" : "flex-start",
                    gap: 6,
                    marginTop: 4,
                  }}
                >
                  <Text style={{ fontSize: 11.5, color: theme.colors.textSecondary }}>
                    {formatClock(m.created_at)}
                  </Text>
                  {!multiSelectMode ? (
                    <TouchableOpacity
                      accessibilityLabel="Message options"
                      onPress={() => {
                        setSelectedIds([m.id]);
                        setActionSheetOpen(true);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MoreVertical size={14} color="#7C7694" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 10,
          paddingHorizontal: 12,
          paddingVertical: 10,
          backgroundColor: "#FFFFFF",
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
        }}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message Care Circle..."
          placeholderTextColor="#948FB0"
          multiline
          style={{
            flex: 1,
            minHeight: 44,
            maxHeight: 110,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: "#FAF9FE",
            paddingHorizontal: 14,
            paddingVertical: 10,
            fontSize: 15,
            color: theme.colors.textPrimary,
          }}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!draft.trim() || sending}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={{
            width: 46,
            height: 46,
            borderRadius: 23,
            backgroundColor: draft.trim() ? theme.colors.primary : "#C8BDF2",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Send size={19} color="#FFFFFF" />}
        </TouchableOpacity>
      </View>

      <ChatDeleteActionSheet
        visible={actionSheetOpen}
        lang="en"
        canDeleteForEveryone={canDeleteAll}
        canCopy={selectedMsgs.length === 1 && !selectedMsgs[0]?.deleted_for_everyone}
        showSelectMultiple={!multiSelectMode && selectedIds.length === 1}
        onCopy={async () => {
          if (selectedMsgs[0]?.body) {
            await copyTextSafely(selectedMsgs[0].body);
            showToast("Copied");
          }
          setActionSheetOpen(false);
          setSelectedIds([]);
        }}
        onDeleteForMe={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_me");
        }}
        onDeleteForEveryone={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_everyone");
        }}
        onSelectMultiple={() => {
          setActionSheetOpen(false);
          setMultiSelectMode(true);
        }}
        onClose={() => {
          setActionSheetOpen(false);
          if (!multiSelectMode) setSelectedIds([]);
        }}
      />

      <ChatHeaderMenuModal
        visible={headerMenuOpen}
        lang="en"
        onClearChat={() => {
          setHeaderMenuOpen(false);
          setConfirmScope("clear");
        }}
        onClose={() => setHeaderMenuOpen(false)}
      />

      <ChatConfirmDialog
        visible={confirmScope !== null}
        message={
          confirmScope === "clear"
            ? delStr.confirmClearChat
            : selectedIds.length > 1
              ? delStr.confirmDeleteMulti(selectedIds.length)
              : delStr.confirmDeleteSingle
        }
        confirmLabel={confirmScope === "clear" ? delStr.clearBtn : delStr.deleteBtn}
        cancelLabel={delStr.cancel}
        busy={deleteBusy}
        onConfirm={handleConfirmDeleteOrClear}
        onCancel={() => setConfirmScope(null)}
      />
    </KeyboardAvoidingView>
  );
}
