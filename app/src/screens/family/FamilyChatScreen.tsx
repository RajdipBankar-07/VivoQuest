import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MessageCircle, MoreVertical, Send } from "lucide-react-native";
import {
  clearChatMessages,
  deleteChatMessages,
  editChatMessage,
  fetchMessages,
  MessagesThreadResponse,
  PatientMessageItem,
  sendMessage,
} from "../../api";
import {
  ChatConfirmDialog,
  ChatDeleteActionSheet,
  ChatEditModal,
  ChatHeaderMenuModal,
  ChatSelectionBar,
  copyTextSafely,
  getChatDeleteStrings,
  isMessageDeletableForEveryone,
  isMessageEditable,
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

function getDateSeparatorLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((today - target) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  const wd = d.toLocaleDateString("en-GB", { weekday: "short" });
  const day = d.getDate();
  const mo = d.toLocaleDateString("en-GB", { month: "short" });
  return `${wd} ${day} ${mo}`;
}

function getInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getRoleAvatarStyle(role: string, isMe: boolean) {
  if (isMe) return { borderColor: "#4520B8", bg: "#F0ECFF", text: "#4520B8" };
  if (role === "patient") return { borderColor: "#1B6E3C", bg: "#E6F4EC", text: "#1B6E3C" };
  if (role === "nurse") return { borderColor: "#1D4ED8", bg: "#E8F1FF", text: "#1D4ED8" };
  return { borderColor: "#B45309", bg: "#FDEBD0", text: "#9A3412" };
}

function getBubbleStyle(m: PatientMessageItem) {
  if (m.is_mine) {
    return { bg: "#5B33D6", text: "#FFFFFF", meta: "rgba(255,255,255,0.85)", senderColor: "#4520B8" };
  }
  const role = (m.sender_role || "").toLowerCase();
  if (role === "patient") {
    return { bg: "#E6F4EC", text: "#1E1636", meta: "#4B5565", senderColor: "#1B6E3C" };
  }
  if (role === "nurse") {
    return { bg: "#E8F1FF", text: "#1E1636", meta: "#4B5565", senderColor: "#1D4ED8" };
  }
  return { bg: "#FDEBD0", text: "#1E1636", meta: "#4B5565", senderColor: "#9A3412" };
}

function roleLabel(role?: string): string {
  const r = (role || "").toLowerCase();
  if (r === "patient") return "Patient";
  if (r === "nurse") return "Nurse";
  if (r === "family") return "Family";
  return "Member";
}

type ChatRow =
  | { kind: "date"; key: string; label: string }
  | { kind: "system"; key: string; text: string }
  | { kind: "message"; key: string; msg: PatientMessageItem };

export default function FamilyChatScreen({
  token,
  myUserId,
  patientName,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenStore,
  onOpenAdminChat,
  onLogout,
}: {
  token: string;
  myUserId?: number;
  patientName?: string;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenStore?: () => void;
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
  const [confirmScope, setConfirmScope] = useState<null | "for_me" | "for_everyone" | "clear">(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [editTarget, setEditTarget] = useState<PatientMessageItem | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const delStr = getChatDeleteStrings("en");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setThread(await fetchMessages(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load Care Circle chat");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") load(true);
    });
    const timer = setInterval(() => load(true), 20_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2200);
  }

  async function handleSend() {
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setError("");
    try {
      const sent = await sendMessage(token, clean);
      setDraft("");
      setThread((prev) =>
        prev ? { ...prev, messages: [...prev.messages, sent] } : prev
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

  const selectedMessages = (thread?.messages || []).filter((m) => selectedIds.includes(m.id));
  const canDeleteSelectedForEveryone =
    selectedMessages.length > 0 && selectedMessages.every(isMessageDeletableForEveryone);
  const canEditSelected =
    selectedMessages.length === 1 && isMessageEditable(selectedMessages[0]);
  const canCopySelected =
    selectedMessages.length === 1 &&
    !selectedMessages[0].deleted_for_everyone &&
    (!selectedMessages[0].message_type || selectedMessages[0].message_type === "TEXT");

  async function handleConfirmDeleteOrClear() {
    if (!confirmScope || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (confirmScope === "clear") {
        await clearChatMessages(token);
        setThread((prev) => (prev ? { ...prev, messages: [] } : prev));
        setSelectedIds([]);
        setMultiSelectMode(false);
      } else {
        await deleteChatMessages(token, selectedIds, confirmScope);
        if (confirmScope === "for_me") {
          const rm = new Set(selectedIds);
          setThread((prev) =>
            prev ? { ...prev, messages: prev.messages.filter((m) => !rm.has(m.id)) } : prev
          );
        } else {
          const upd = new Set(selectedIds);
          setThread((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    upd.has(m.id)
                      ? { ...m, deleted_for_everyone: true, body: delStr.deletedPlaceholder }
                      : m
                  ),
                }
              : prev
          );
        }
        setSelectedIds([]);
        setMultiSelectMode(false);
      }
      setConfirmScope(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not delete message");
    } finally {
      setDeleteBusy(false);
    }
  }

  const members = thread?.members || [];
  const visibleMembers = members.slice(0, 4);
  const extraMembersCount = Math.max(0, members.length - 4);

  const timelineRows: ChatRow[] = useMemo(() => {
    const combined: Array<{ sortTs: number; dateStr: string; item: { type: "sys"; id: string; text: string } | { type: "msg"; msg: PatientMessageItem } }> = [];
    for (const je of thread?.joined_events || []) {
      const ts = je.created_at ? new Date(je.created_at).getTime() : 0;
      combined.push({
        sortTs: Number.isNaN(ts) ? 0 : ts,
        dateStr: je.created_at || "",
        item: { type: "sys", id: je.id, text: je.text },
      });
    }
    for (const m of thread?.messages || []) {
      const ts = m.created_at ? new Date(m.created_at).getTime() : 0;
      combined.push({
        sortTs: Number.isNaN(ts) ? 0 : ts,
        dateStr: m.created_at || "",
        item: { type: "msg", msg: m },
      });
    }
    combined.sort((a, b) => a.sortTs - b.sortTs);

    const out: ChatRow[] = [];
    let lastDateLabel = "";
    for (const entry of combined) {
      const dl = getDateSeparatorLabel(entry.dateStr);
      if (dl && dl !== lastDateLabel) {
        out.push({ kind: "date", key: `date:${dl}:${entry.sortTs}`, label: dl });
        lastDateLabel = dl;
      }
      if (entry.item.type === "sys") {
        out.push({ kind: "system", key: entry.item.id, text: entry.item.text });
      } else {
        out.push({ kind: "message", key: `msg:${entry.item.msg.id}`, msg: entry.item.msg });
      }
    }
    return out;
  }, [thread]);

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
        onOpenStore={onOpenStore}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />

      {/* CARE CIRCLE MEMBERS CARD */}
      <View style={styles.membersCard}>
        <View style={styles.membersHeaderRow}>
          <Text style={styles.membersTitle}>
            CARE CIRCLE · {members.length} MEMBER{members.length === 1 ? "" : "S"}
          </Text>
          <TouchableOpacity
            accessibilityLabel="Chat options"
            onPress={() => setHeaderMenuOpen(true)}
            style={styles.chatMenuBtn}
          >
            <MoreVertical size={18} color={theme.colors.primaryDark} />
          </TouchableOpacity>
        </View>

        <View style={styles.avatarsRow}>
          {visibleMembers.map((mem) => {
            const isMe = Boolean(myUserId && mem.id === myUserId);
            const av = getRoleAvatarStyle(mem.role, isMe);
            const first = (mem.full_name || "").trim().split(/\s+/)[0] || mem.full_name;
            return (
              <View key={mem.id} style={styles.avatarItem}>
                <View style={[styles.avatarCircle, { borderColor: av.borderColor, backgroundColor: av.bg }]}>
                  <Text style={[styles.avatarInitials, { color: av.text }]}>{getInitials(mem.full_name)}</Text>
                </View>
                <Text style={styles.avatarName} numberOfLines={1}>
                  {isMe ? "You" : first}
                </Text>
                <Text style={[styles.avatarRole, { color: av.text }]} numberOfLines={1}>
                  {isMe ? first : roleLabel(mem.role)}
                </Text>
              </View>
            );
          })}
          {extraMembersCount > 0 ? (
            <View style={styles.avatarItem}>
              <View style={[styles.avatarCircle, { borderColor: "#6D42E8", backgroundColor: "#EAE4FF" }]}>
                <Text style={[styles.avatarInitials, { color: "#4520B8" }]}>+{extraMembersCount}</Text>
              </View>
              <Text style={styles.avatarName}>More</Text>
              <Text style={[styles.avatarRole, { color: "#6D42E8" }]}>Members</Text>
            </View>
          ) : null}
        </View>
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
        <View style={styles.toastBar}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 14, paddingBottom: 20, flexGrow: 1, gap: 8 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : timelineRows.length === 0 ? (
          <EmptyState
            icon={<MessageCircle size={26} color={theme.colors.primary} />}
            title="Care Circle Chat"
            description="Messages sent here are visible to everyone in the Care Circle."
          />
        ) : (
          timelineRows.map((row) => {
            if (row.kind === "date") {
              return (
                <View key={row.key} style={styles.datePillWrap}>
                  <View style={styles.datePill}>
                    <Text style={styles.datePillText}>{row.label}</Text>
                  </View>
                </View>
              );
            }
            if (row.kind === "system") {
              return (
                <Text key={row.key} style={styles.systemLine}>
                  {row.text}
                </Text>
              );
            }

            const m = row.msg;
            const isSelected = selectedIds.includes(m.id);
            const bStyle = getBubbleStyle(m);
            const senderHeader = m.is_mine
              ? "You"
              : `${m.sender_name || "Care Member"} · ${roleLabel(m.sender_role)}`;

            return (
              <View
                key={row.key}
                style={{
                  alignSelf: m.is_mine ? "flex-end" : "flex-start",
                  maxWidth: "82%",
                  marginBottom: 4,
                }}
              >
                <Text
                  style={[
                    styles.senderLabel,
                    {
                      color: bStyle.senderColor,
                      textAlign: m.is_mine ? "right" : "left",
                    },
                  ]}
                >
                  {senderHeader}
                </Text>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onLongPress={() => {
                    setMultiSelectMode(true);
                    setSelectedIds([m.id]);
                    setActionSheetOpen(true);
                  }}
                  onPress={() => {
                    if (multiSelectMode) toggleSelect(m.id);
                  }}
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: bStyle.bg,
                      borderColor: isSelected ? "#F59E0B" : "transparent",
                      borderWidth: isSelected ? 2 : 0,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.bubbleBody,
                      {
                        color: bStyle.text,
                        fontStyle: m.deleted_for_everyone ? "italic" : "normal",
                      },
                    ]}
                  >
                    {m.body}
                  </Text>
                  <Text
                    style={[
                      styles.bubbleTime,
                      {
                        color: bStyle.meta,
                        textAlign: m.is_mine ? "right" : "left",
                      },
                    ]}
                  >
                    {m.is_edited ? `${delStr.editedLabel} · ` : ""}
                    {formatClock(m.created_at)}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Compact Emergency Notice */}
      <Text style={styles.emergencyNote}>
        For medical emergencies, please call emergency services directly.
      </Text>

      {/* Rounded Input Bar */}
      <View style={styles.composerBar}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message Care Circle..."
          placeholderTextColor={theme.colors.textSecondary}
          multiline
          maxLength={2000}
          style={styles.composerInput}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!draft.trim() || sending}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={[
            styles.sendBtn,
            { backgroundColor: draft.trim() ? "#5B33D6" : "#CFC7EE" },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Send size={19} color="#FFFFFF" />
          )}
        </TouchableOpacity>
      </View>

      <ChatDeleteActionSheet
        visible={actionSheetOpen}
        lang="en"
        canDeleteForEveryone={canDeleteSelectedForEveryone}
        canEdit={canEditSelected}
        canCopy={canCopySelected}
        showSelectMultiple={!multiSelectMode && selectedIds.length === 1}
        onDeleteForMe={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_me");
        }}
        onDeleteForEveryone={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_everyone");
        }}
        onEdit={() => {
          const target = selectedMessages[0];
          setActionSheetOpen(false);
          setMultiSelectMode(false);
          setSelectedIds([]);
          if (target) setEditTarget(target);
        }}
        onCopy={async () => {
          if (selectedMessages[0]) {
            await copyTextSafely(selectedMessages[0].body);
            showToast(delStr.copiedNotice);
          }
          setActionSheetOpen(false);
          setMultiSelectMode(false);
          setSelectedIds([]);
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

      <ChatEditModal
        visible={Boolean(editTarget)}
        initialText={editTarget?.body || ""}
        busy={editBusy}
        lang="en"
        onCancel={() => setEditTarget(null)}
        onSave={async (newText) => {
          if (!editTarget || editBusy) return;
          setEditBusy(true);
          try {
            const updated = await editChatMessage(token, editTarget.id, newText);
            setThread((prev) =>
              prev
                ? { ...prev, messages: prev.messages.map((m) => (m.id === updated.id ? updated : m)) }
                : prev
            );
            setEditTarget(null);
          } catch (e: unknown) {
            setError(e instanceof Error ? e.message : "Could not edit message");
          } finally {
            setEditBusy(false);
          }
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
        onCancel={() => setConfirmScope(null)}
        onConfirm={handleConfirmDeleteOrClear}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  membersCard: {
    marginHorizontal: 14,
    marginTop: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    gap: 10,
  },
  membersHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  membersTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#4520B8",
    letterSpacing: 0.4,
  },
  chatMenuBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#F3F0FF",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    gap: 8,
  },
  avatarItem: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  avatarInitials: {
    fontSize: 15,
    fontWeight: "800",
  },
  avatarName: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  avatarRole: {
    fontSize: 14,
    fontWeight: "600",
  },
  toastBar: {
    backgroundColor: theme.colors.successBg,
    padding: 8,
    marginHorizontal: 14,
    marginTop: 6,
    borderRadius: 10,
  },
  toastText: {
    fontSize: 14,
    color: theme.colors.successText,
    fontWeight: "700",
    textAlign: "center",
  },
  datePillWrap: {
    alignItems: "center",
    marginVertical: 4,
  },
  datePill: {
    backgroundColor: "#EAE4FF",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  datePillText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#4520B8",
  },
  systemLine: {
    textAlign: "center",
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginVertical: 2,
  },
  senderLabel: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 3,
    marginHorizontal: 4,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleBody: {
    fontSize: 15,
    lineHeight: 21,
  },
  bubbleTime: {
    fontSize: 14,
    marginTop: 4,
  },
  emergencyNote: {
    fontSize: 12.5,
    color: theme.colors.textSecondary,
    textAlign: "center",
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  composerBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: 10,
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: "#FAF9FE",
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.colors.textPrimary,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
});
