import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { ArrowLeft, ChevronRight, MessageCircle, MoreVertical, ShieldCheck, Send, Users } from "lucide-react-native";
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

function getInitials(name: string, role?: string): string {
  const cleaned =
    (role || "").toLowerCase() === "nurse"
      ? (name || "").replace(/^nurse\s+/i, "").trim()
      : (name || "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getShortMemberName(fullName: string, role?: string): string {
  const raw = (fullName || "").trim();
  if (!raw) return "Member";
  const cleaned =
    (role || "").toLowerCase() === "nurse"
      ? raw.replace(/^nurse\s+/i, "").trim() || raw
      : raw;
  return cleaned.split(/\s+/)[0] || cleaned;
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
  const [membersModalOpen, setMembersModalOpen] = useState(false);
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

      {/* COMPACT CARE CIRCLE BAR (tap to see all members) */}
      <TouchableOpacity
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`View ${members.length} Care Circle members`}
        onPress={() => setMembersModalOpen(true)}
        style={styles.membersCard}
      >
        <View style={styles.membersCompactRow}>
          {/* Overlapping initials avatar stack */}
          <View style={styles.avatarStack}>
            {visibleMembers.slice(0, 3).map((mem, idx) => {
              const isMe = Boolean(myUserId && mem.id === myUserId);
              const av = getRoleAvatarStyle(mem.role, isMe);
              return (
                <View
                  key={mem.id}
                  style={[
                    styles.stackAvatar,
                    {
                      borderColor: av.borderColor,
                      backgroundColor: av.bg,
                      marginLeft: idx === 0 ? 0 : -12,
                      zIndex: 10 - idx,
                    },
                  ]}
                >
                  <Text style={[styles.stackAvatarText, { color: av.text }]}>
                    {getInitials(mem.full_name, mem.role)}
                  </Text>
                </View>
              );
            })}
            {members.length > 3 ? (
              <View
                style={[
                  styles.stackAvatar,
                  {
                    borderColor: "#6D42E8",
                    backgroundColor: "#EAE4FF",
                    marginLeft: -12,
                    zIndex: 6,
                  },
                ]}
              >
                <Text style={[styles.stackAvatarText, { color: "#4520B8" }]}>
                  +{members.length - 3}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.membersTextCol}>
            <Text style={styles.membersTitle} numberOfLines={1}>
              Care Circle
            </Text>
            <Text style={styles.membersSub} numberOfLines={1}>
              {members.length} member{members.length === 1 ? "" : "s"} · Tap to view
            </Text>
          </View>

          <View style={styles.membersRightActions}>
            <View style={styles.viewAllPill}>
              <Text style={styles.viewAllPillText}>View</Text>
              <ChevronRight size={14} color="#4520B8" strokeWidth={2.4} />
            </View>
            <TouchableOpacity
              accessibilityLabel="Chat options"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={(e) => {
                e.stopPropagation();
                setHeaderMenuOpen(true);
              }}
              style={styles.chatMenuBtn}
            >
              <MoreVertical size={18} color={theme.colors.primaryDark} />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>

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

      {/* FULL-SCREEN CARE CIRCLE MEMBERS & PROFILES */}
      <Modal
        visible={membersModalOpen}
        animationType="slide"
        onRequestClose={() => setMembersModalOpen(false)}
      >
        <View style={styles.fullMembersScreen}>
          <View style={[styles.fullMembersHeader, { paddingTop: (topInset || 24) + 12 }]}>
            <TouchableOpacity
              onPress={() => setMembersModalOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Back to chat"
              style={styles.fullMembersBackBtn}
            >
              <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.4} />
            </TouchableOpacity>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.fullMembersTitle}>Care Circle</Text>
              <Text style={styles.fullMembersSubtitle}>
                {members.length} active member{members.length === 1 ? "" : "s"}
              </Text>
            </View>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
          >
            {members.map((mem) => {
              const isMe = Boolean(myUserId && mem.id === myUserId);
              const av = getRoleAvatarStyle(mem.role, isMe);
              const roleText = roleLabel(mem.role);
              const p = mem.profile || {};
              const detailRows: Array<{ label: string; value: string }> = [];

              if (mem.role === "patient") {
                const ageGender = [p.age != null ? `${p.age} yrs` : "", p.gender || ""]
                  .filter(Boolean)
                  .join(" · ");
                if (ageGender) detailRows.push({ label: "Age & gender", value: ageGender });
                if (p.condition) detailRows.push({ label: "Care condition", value: p.condition });
                if (p.city) detailRows.push({ label: "City", value: p.city });
                if (p.service_zone) detailRows.push({ label: "Area", value: p.service_zone });
              } else if (mem.role === "nurse") {
                if (p.city) detailRows.push({ label: "City", value: p.city });
                if (p.gender) detailRows.push({ label: "Gender", value: p.gender });
                if (p.staff_type) {
                  detailRows.push({
                    label: "Role type",
                    value: p.staff_type === "nursing" ? "Registered Nursing" : "Care Staff",
                  });
                }
                if (p.languages && p.languages.length > 0) {
                  detailRows.push({ label: "Languages", value: p.languages.join(", ") });
                }
                if (p.skills && p.skills.length > 0) {
                  detailRows.push({ label: "Skills", value: p.skills.join(", ") });
                }
                if (p.service_zones && p.service_zones.length > 0) {
                  detailRows.push({ label: "Service areas", value: p.service_zones.join(", ") });
                }
              } else {
                const rel = p.relation || mem.relation;
                if (rel && rel.toLowerCase() !== "other") {
                  detailRows.push({ label: "Relation", value: rel });
                }
                if (p.is_emergency_contact) {
                  detailRows.push({ label: "Role", value: "Emergency contact" });
                }
                if (p.is_legal_guardian) {
                  detailRows.push({ label: "Authorisation", value: "Legal guardian" });
                }
                if (p.joined_at) {
                  const jLabel = getDateSeparatorLabel(p.joined_at);
                  if (jLabel) detailRows.push({ label: "Joined", value: jLabel });
                }
              }

              return (
                <View key={mem.id} style={styles.memberProfileCard}>
                  <View style={styles.memberProfileTop}>
                    <View
                      style={[
                        styles.memberProfileAvatar,
                        { borderColor: av.borderColor, backgroundColor: av.bg },
                      ]}
                    >
                      <Text style={[styles.memberProfileInitials, { color: av.text }]}>
                        {getInitials(mem.full_name, mem.role)}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Text style={styles.memberProfileName} numberOfLines={2}>
                          {mem.full_name}
                          {isMe ? " (You)" : ""}
                        </Text>
                        {p.verified ? (
                          <ShieldCheck size={16} color="#1B6E3C" />
                        ) : null}
                      </View>
                      <View style={[styles.memberRolePill, { backgroundColor: av.bg, alignSelf: "flex-start", marginTop: 4 }]}>
                        <Text style={[styles.memberRolePillText, { color: av.text }]}>
                          {isMe ? `${roleText} · You` : roleText}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {detailRows.length > 0 ? (
                    <View style={styles.memberDetailsBox}>
                      {detailRows.map((dr, idx) => (
                        <View
                          key={dr.label}
                          style={[
                            styles.memberDetailRow,
                            idx > 0 ? { borderTopWidth: 1, borderTopColor: "#EFEBF8" } : null,
                          ]}
                        >
                          <Text style={styles.memberDetailLabel}>{dr.label}</Text>
                          <Text style={styles.memberDetailValue}>{dr.value}</Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.memberNoExtra}>
                      No additional profile details added yet.
                    </Text>
                  )}
                </View>
              );
            })}

            <Text style={styles.membersPrivacyNote}>
              For privacy, phone numbers, email addresses, and home addresses are never shown here.
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  membersCard: {
    marginHorizontal: 14,
    marginTop: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    shadowColor: "#1E1636",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  membersCompactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatarStack: {
    flexDirection: "row",
    alignItems: "center",
  },
  stackAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  stackAvatarText: {
    fontSize: 12.5,
    fontWeight: "800",
  },
  membersTextCol: {
    flex: 1,
    minWidth: 0,
  },
  membersTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  membersSub: {
    fontSize: 12.5,
    fontWeight: "600",
    color: theme.colors.textSecondary,
    marginTop: 1,
  },
  membersRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  viewAllPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F3F0FF",
  },
  viewAllPillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#4520B8",
  },
  chatMenuBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#F3F0FF",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarsRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "center",
    gap: 12,
  },
  avatarItem: {
    alignItems: "center",
    width: 72,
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
    textAlign: "center",
  },
  avatarRole: {
    fontSize: 12.5,
    fontWeight: "600",
    textAlign: "center",
  },
  fullMembersScreen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  fullMembersHeader: {
    backgroundColor: "#4520B8",
    paddingHorizontal: 16,
    paddingBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  fullMembersBackBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  fullMembersTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  fullMembersSubtitle: {
    fontSize: 14,
    color: "rgba(255,255,255,0.88)",
    marginTop: 1,
  },
  memberProfileCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 12,
  },
  memberProfileTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  memberProfileAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  memberProfileInitials: {
    fontSize: 19,
    fontWeight: "800",
  },
  memberProfileName: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  memberDetailsBox: {
    backgroundColor: "#FAF9FE",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#EFEBF8",
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  memberDetailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 9,
  },
  memberDetailLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textSecondary,
  },
  memberDetailValue: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.textPrimary,
    flex: 1,
    textAlign: "right",
  },
  memberNoExtra: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    fontStyle: "italic",
  },
  memberRolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  memberRolePillText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  membersPrivacyNote: {
    fontSize: 13,
    color: theme.colors.textSecondary,
    textAlign: "center",
    marginTop: 4,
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
