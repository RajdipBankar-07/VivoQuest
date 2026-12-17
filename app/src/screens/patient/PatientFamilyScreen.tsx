import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Mail, User, UserPlus, Users } from "lucide-react-native";
import {
  cancelFamilyInvite,
  FamilyMemberItem,
  FamilyRelation,
  fetchFamilyMembers,
  fetchPatientMe,
  inviteFamilyMemberV2,
  removeFamilyMember,
  resendFamilyInvite,
  updateFamilyPermissions,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { theme, useTextScale } from "../../theme";

const COLORS = {
  pageBg: "#F4F1FF",
  cardBg: "#FFFFFF",
  primary: "#5B33D6",
  primaryDark: "#3F1FA8",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  border: "#E6E0F5",
  divider: "#EFEAF8",
  noAccessBg: "#FDECEC",
  noAccessText: "#B3261E",
  readOnlyBg: "#E8F5E9",
  readOnlyText: "#1B6E2D",
  dangerBorder: "#F5C2C7",
  dangerText: "#B3261E",
};

const CARD_SHADOW = {
  shadowColor: "#3F1FA8",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;

const RELATIONS: FamilyRelation[] = ["Son", "Daughter", "Spouse", "Parent", "Sibling", "Other"];

type FamilyPermKey =
  | "can_view_visits"
  | "can_view_medication_records"
  | "can_view_checkins"
  | "can_view_reports";

const PERMISSION_ROWS: Array<{
  key: FamilyPermKey;
  title: string;
  subtitle: string;
}> = [
  {
    key: "can_view_visits",
    title: "Visits and nurse",
    subtitle: "Dates, times and your nurse",
  },
  {
    key: "can_view_medication_records",
    title: "Medicines",
    subtitle: "Today's care and doses",
  },
  {
    key: "can_view_checkins",
    title: "Health readings",
    subtitle: "BP, sugar, SpO2 and other readings",
  },
  {
    key: "can_view_reports",
    title: "Visit reports",
    subtitle: "Reports and the PDF",
  },
];

function getInitials(name: string): string {
  return (
    (name || "FM")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "FM"
  );
}

function getMemberPermValue(m: FamilyMemberItem, key: FamilyPermKey): boolean {
  if (key === "can_view_medication_records") {
    return Boolean(m.can_view_medication_records ?? m.can_tick_reminders);
  }
  return Boolean(m[key]);
}

function hasAnyReadOnlyAccess(m: FamilyMemberItem): boolean {
  return PERMISSION_ROWS.some((row) => getMemberPermValue(m, row.key));
}

export default function PatientFamilyScreen({
  token,
  patientName = "Patient",
  lang = "en",
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onBack,
}: {
  token: string;
  patientName?: string;
  lang?: AppLang;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onBack: () => void;
}) {
  const { s } = useTextScale();
  const [patientId, setPatientId] = useState<number | null>(null);
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [relationsById, setRelationsById] = useState<Record<number, string>>({});

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [relation, setRelation] = useState<FamilyRelation>("Son");
  const [isEmergencyContact, setIsEmergencyContact] = useState(false);
  const [emergencyConsent, setEmergencyConsent] = useState(false);
  const [inviteInfo, setInviteInfo] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<FamilyMemberItem | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const me = await fetchPatientMe(token);
        setPatientId(me.id);
        setMembers(await fetchFamilyMembers(token, me.id));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load family list");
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

  const trimmedName = fullName.trim();
  const trimmedEmail = email.trim().toLowerCase();
  const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const emergencyOk = !isEmergencyContact || emergencyConsent;
  const canInvite =
    trimmedName.length > 0 &&
    isValidEmail &&
    emergencyOk &&
    members.length < 6 &&
    busyKey !== "invite";

  async function handleInvite() {
    if (!canInvite) return;
    setBusyKey("invite");
    setError("");
    setInviteInfo("");
    try {
      const created = await inviteFamilyMemberV2(token, {
        full_name: trimmedName,
        email: trimmedEmail,
        relation,
        is_emergency_contact: isEmergencyContact,
        emergency_contact_consent: isEmergencyContact ? emergencyConsent : false,
      });
      setRelationsById((prev) => ({ ...prev, [created.id]: relation }));
      setInviteInfo(
        `Invite email sent to ${trimmedEmail} (valid 48 hours).`
      );
      setFullName("");
      setEmail("");
      setRelation("Son");
      setIsEmergencyContact(false);
      setEmergencyConsent(false);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not invite family member");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResend(m: FamilyMemberItem) {
    if (busyKey) return;
    setBusyKey(`resend-${m.id}`);
    setError("");
    try {
      await resendFamilyInvite(token, m.id);
      showToast(`Invite resent to ${m.email}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not resend invite");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCancelInvite(m: FamilyMemberItem) {
    if (busyKey) return;
    setBusyKey(`cancel-${m.id}`);
    setError("");
    try {
      await cancelFamilyInvite(token, m.id);
      setMembers((prev) => prev.filter((item) => item.id !== m.id));
      showToast(`Invite to ${m.full_name} cancelled`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not cancel invite");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleEmergency(m: FamilyMemberItem, val: boolean) {
    if (!patientId) return;
    setError("");
    try {
      const updated = await updateFamilyPermissions(token, patientId, m.id, {
        is_emergency_contact: val,
        emergency_contact_consent: val,
      });
      setMembers((prev) =>
        prev.map((item) =>
          item.id === m.id
            ? {
                ...item,
                is_emergency_contact: Boolean(updated.is_emergency_contact),
                emergency_contact_consent: Boolean(updated.emergency_contact_consent),
              }
            : item
        )
      );
      showToast(val ? `${m.full_name} set as emergency contact` : "Emergency contact removed");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not update emergency contact");
    }
  }

  async function handleTogglePerm(
    m: FamilyMemberItem,
    key: FamilyPermKey,
    val: boolean
  ) {
    if (!patientId) return;
    const prevMembers = members;
    setMembers((prev) =>
      prev.map((item) =>
        item.id === m.id
          ? {
              ...item,
              [key]: val,
            }
          : item
      )
    );
    setError("");
    try {
      await updateFamilyPermissions(token, patientId, m.id, { [key]: val });
      showToast(getStr(lang, "savedToast"));
    } catch (e: unknown) {
      setMembers(prevMembers);
      setError(e instanceof Error ? e.message : "Could not save permission");
    }
  }

  async function confirmRemove() {
    if (!patientId || !revokeTarget || busyKey) return;
    setBusyKey("remove");
    setError("");
    try {
      const removedId = revokeTarget.id;
      await removeFamilyMember(token, patientId, removedId);
      setMembers((prev) => prev.filter((item) => item.id !== removedId));
      setRevokeTarget(null);
      showToast(`${revokeTarget.full_name} removed`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not remove family member");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.pageBg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PatientAppHeader
        title={`Family (${members.length}/6)`}
        patientName={patientName}
        lang={lang}
        topInset={topInset}
        unreadCount={unreadCount}
        onOpenNotifications={onOpenNotifications}
        onBack={onBack}
      />

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 16 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
        }
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {toast ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: 14,
              padding: 12,
            }}
          >
            <Text style={{ fontSize: s(14), fontWeight: "700", color: theme.colors.successText }}>
              {toast}
            </Text>
          </View>
        ) : null}

        {/* Invite a family member Card */}
        <View
          style={{
            backgroundColor: COLORS.cardBg,
            borderRadius: 24,
            padding: 18,
            gap: 12,
            ...CARD_SHADOW,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: COLORS.primary,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <UserPlus size={20} color="#FFFFFF" strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: s(17), fontWeight: "800", color: COLORS.text }}>
                Invite a family member
              </Text>
              <Text style={{ fontSize: s(13), color: COLORS.textSecondary, marginTop: 1 }}>
                {members.length} of 6 invited
              </Text>
            </View>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: 16,
              paddingHorizontal: 14,
              minHeight: 50,
              backgroundColor: "#FAF9FE",
            }}
          >
            <User size={18} color={COLORS.primary} />
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Full name"
              placeholderTextColor="#948FB0"
              style={{ flex: 1, fontSize: s(15), color: COLORS.text, paddingVertical: 10 }}
              accessibilityLabel="Full name"
            />
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: 16,
              paddingHorizontal: 14,
              minHeight: 50,
              backgroundColor: "#FAF9FE",
            }}
          >
            <Mail size={18} color={COLORS.primary} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Family member's email address"
              placeholderTextColor="#948FB0"
              autoCapitalize="none"
              keyboardType="email-address"
              style={{ flex: 1, fontSize: s(15), color: COLORS.text, paddingVertical: 10 }}
              accessibilityLabel="Family member email"
            />
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: s(13), fontWeight: "700", color: COLORS.text }}>
              Relation
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {RELATIONS.map((relOption) => {
                const selected = relation === relOption;
                return (
                  <TouchableOpacity
                    key={relOption}
                    onPress={() => setRelation(relOption)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: selected ? COLORS.primary : COLORS.border,
                      backgroundColor: selected ? COLORS.primary : "#FAF9FE",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: s(13.5),
                        fontWeight: "700",
                        color: selected ? "#FFFFFF" : COLORS.text,
                      }}
                    >
                      {relOption}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View
            style={{
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: 16,
              padding: 12,
              backgroundColor: "#FAF9FE",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                  Emergency contact
                </Text>
                <Text style={{ fontSize: s(12), color: COLORS.textSecondary, marginTop: 2 }}>
                  Receives short urgent alerts (urgent reading or no response), even if later removed from Care Circle.
                </Text>
              </View>
              <Switch
                value={isEmergencyContact}
                onValueChange={(val) => {
                  setIsEmergencyContact(val);
                  if (!val) setEmergencyConsent(false);
                }}
                trackColor={{ false: "#E2DCF5", true: COLORS.primary }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Designate as emergency contact"
              />
            </View>

            {isEmergencyContact ? (
              <TouchableOpacity
                onPress={() => setEmergencyConsent((v) => !v)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: emergencyConsent }}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 4 }}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    borderWidth: 2,
                    borderColor: emergencyConsent ? COLORS.primary : COLORS.border,
                    backgroundColor: emergencyConsent ? COLORS.primary : "#FFFFFF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {emergencyConsent ? <Text style={{ color: "#FFF", fontWeight: "800", fontSize: 13 }}>✓</Text> : null}
                </View>
                <Text style={{ flex: 1, fontSize: s(12.5), fontWeight: "600", color: COLORS.text }}>
                  I consent to sending serious urgent alerts to this emergency contact.
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View
            style={{
              backgroundColor: "#F6F3FF",
              borderRadius: 12,
              padding: 11,
              borderWidth: 1,
              borderColor: COLORS.border,
            }}
          >
            <Text style={{ fontSize: s(12.5), fontWeight: "600", color: COLORS.primaryDark, lineHeight: 18 }}>
              Everyone in the care chat can see messages, visits and the readings you allow.
            </Text>
          </View>

          {inviteInfo ? (
            <View
              style={{
                backgroundColor: theme.colors.infoBg,
                borderColor: theme.colors.infoBorder,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
              }}
            >
              <Text style={{ fontSize: s(13.5), fontWeight: "700", color: theme.colors.infoText }}>
                {inviteInfo}
              </Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={handleInvite}
            disabled={!canInvite}
            accessibilityRole="button"
            accessibilityLabel="Send Invite"
            activeOpacity={0.8}
            style={{
              minHeight: 50,
              borderRadius: 16,
              backgroundColor: canInvite ? COLORS.primary : "#C8BDF2",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 16,
            }}
          >
            {busyKey === "invite" ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={{ fontSize: s(15.5), fontWeight: "800", color: "#FFFFFF" }}>
                {members.length >= 6 ? "Maximum 6 members reached" : "Send Invite"}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* FAMILY MEMBERS (n) */}
        <Text
          style={{
            fontSize: s(12.5),
            fontWeight: "800",
            color: COLORS.textSecondary,
            letterSpacing: 0.6,
            marginTop: 2,
          }}
        >
          FAMILY MEMBERS ({members.length})
        </Text>

        {loading ? (
          <LoadingState count={2} />
        ) : members.length === 0 ? (
          <EmptyState
            icon={<Users size={24} color={COLORS.primary} />}
            title="No family members invited yet"
            description="Invite up to 6 family members above to let them view your care details."
          />
        ) : (
          members.map((m) => {
            const hasAccess = hasAnyReadOnlyAccess(m);
            const rel = m.relation || relationsById[m.id];
            const isPending = m.invite_status === "PENDING";
            const contactLine =
              m.phone && (!m.email || m.email.endsWith("@phone.vivoquest.local"))
                ? m.phone
                : m.email || m.phone || "";

            return (
              <View
                key={m.id}
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 24,
                  padding: 18,
                  gap: 12,
                  ...CARD_SHADOW,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: COLORS.lightPurple,
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Text style={{ fontSize: s(16), fontWeight: "800", color: COLORS.primaryDark }}>
                      {getInitials(m.full_name)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={2} style={{ fontSize: s(16.5), fontWeight: "800", color: COLORS.text }}>
                      {m.full_name}
                      {rel ? ` (${rel})` : ""}
                    </Text>
                    {contactLine ? (
                      <Text numberOfLines={1} style={{ fontSize: s(13), color: COLORS.textSecondary, marginTop: 1 }}>
                        {contactLine}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={{
                      backgroundColor: isPending
                        ? "#FFF4E5"
                        : hasAccess
                          ? COLORS.readOnlyBg
                          : COLORS.noAccessBg,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                      flexShrink: 0,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: s(11.5),
                        fontWeight: "700",
                        color: isPending
                          ? "#9A5B00"
                          : hasAccess
                            ? COLORS.readOnlyText
                            : COLORS.noAccessText,
                      }}
                    >
                      {isPending ? "Invite pending" : hasAccess ? "Read-only access" : "No access"}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {m.is_legal_guardian ? (
                    <View
                      style={{
                        backgroundColor: "#E8F0FE",
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ fontSize: s(11.5), fontWeight: "700", color: "#1A56DB" }}>
                        Legal Guardian (Admin-verified)
                      </Text>
                    </View>
                  ) : null}
                  {m.is_emergency_contact ? (
                    <View
                      style={{
                        backgroundColor: "#FDECEC",
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ fontSize: s(11.5), fontWeight: "700", color: COLORS.noAccessText }}>
                        Emergency Contact
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text style={{ fontSize: s(13), fontWeight: "700", color: COLORS.primary }}>
                  What {m.full_name} can see (read-only)
                </Text>

                <View>
                  {PERMISSION_ROWS.map((row, idx) => {
                    const enabled = getMemberPermValue(m, row.key);
                    return (
                      <View
                        key={row.key}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          paddingVertical: 11,
                          borderBottomWidth: idx < PERMISSION_ROWS.length - 1 ? 1 : 0,
                          borderBottomColor: COLORS.divider,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: s(14.5), fontWeight: "700", color: COLORS.text }}>
                            {row.title}
                          </Text>
                          <Text style={{ fontSize: s(12.5), color: COLORS.textSecondary, marginTop: 1 }}>
                            {row.subtitle}
                          </Text>
                        </View>
                        <Switch
                          value={enabled}
                          onValueChange={(val) => handleTogglePerm(m, row.key, val)}
                          trackColor={{ false: "#E2DCF5", true: COLORS.primary }}
                          thumbColor="#FFFFFF"
                          accessibilityLabel={`${row.title} for ${m.full_name}`}
                        />
                      </View>
                    );
                  })}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingVertical: 11,
                      borderTopWidth: 1,
                      borderTopColor: COLORS.divider,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: s(14.5), fontWeight: "700", color: COLORS.text }}>
                        Emergency contact
                      </Text>
                      <Text style={{ fontSize: s(12.5), color: COLORS.textSecondary, marginTop: 1 }}>
                        Short urgent alerts only (even if removed)
                      </Text>
                    </View>
                    <Switch
                      value={Boolean(m.is_emergency_contact)}
                      onValueChange={(val) => handleToggleEmergency(m, val)}
                      trackColor={{ false: "#E2DCF5", true: COLORS.primary }}
                      thumbColor="#FFFFFF"
                      accessibilityLabel={`Emergency contact for ${m.full_name}`}
                    />
                  </View>
                </View>

                <Text style={{ fontSize: s(12), color: COLORS.textSecondary, lineHeight: 17 }}>
                  Family members can only view. They cannot change anything. You can turn this off at any time.
                </Text>

                {m.is_legal_guardian ? (
                  <View
                    style={{
                      backgroundColor: "#F3F6FA",
                      borderRadius: 12,
                      padding: 10,
                    }}
                  >
                    <Text style={{ fontSize: s(12.5), fontWeight: "600", color: COLORS.textSecondary }}>
                      Legal guardian / authorised representative — managed by VivoQuest Admin.
                    </Text>
                  </View>
                ) : (
                  <>
                    {isPending ? (
                      <View style={{ flexDirection: "row", gap: 10 }}>
                        <TouchableOpacity
                          onPress={() => handleResend(m)}
                          disabled={busyKey === `resend-${m.id}`}
                          accessibilityRole="button"
                          style={{
                            flex: 1,
                            minHeight: 46,
                            borderRadius: 14,
                            backgroundColor: COLORS.lightPurple,
                            alignItems: "center",
                            justifyContent: "center",
                            paddingHorizontal: 12,
                          }}
                        >
                          <Text style={{ fontSize: s(14), fontWeight: "700", color: COLORS.primaryDark }}>
                            {busyKey === `resend-${m.id}` ? "Sending..." : "Resend Invite"}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleCancelInvite(m)}
                          disabled={busyKey === `cancel-${m.id}`}
                          accessibilityRole="button"
                          style={{
                            flex: 1,
                            minHeight: 46,
                            borderRadius: 14,
                            borderWidth: 1,
                            borderColor: COLORS.dangerBorder,
                            backgroundColor: "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                            paddingHorizontal: 12,
                          }}
                        >
                          <Text style={{ fontSize: s(14), fontWeight: "700", color: COLORS.dangerText }}>
                            {busyKey === `cancel-${m.id}` ? "Cancelling..." : "Cancel Invite"}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      onPress={() => setRevokeTarget(m)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${m.full_name}`}
                      activeOpacity={0.75}
                      style={{
                        minHeight: 48,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: COLORS.dangerBorder,
                        backgroundColor: "#FFFFFF",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 16,
                      }}
                    >
                      <Text style={{ fontSize: s(14.5), fontWeight: "700", color: COLORS.dangerText }}>
                        Remove {m.full_name}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(revokeTarget)}
        title={`Remove ${revokeTarget?.full_name || "family member"}?`}
        message="They will immediately lose access to your care details."
        confirmLabel="Remove"
        danger
        busy={busyKey === "remove"}
        onConfirm={confirmRemove}
        onCancel={() => setRevokeTarget(null)}
      />
    </KeyboardAvoidingView>
  );
}
