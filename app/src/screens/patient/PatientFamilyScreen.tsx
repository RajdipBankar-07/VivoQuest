import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Eye, Lock, Trash2, UserPlus, Users } from "lucide-react-native";
import {
  FamilyMemberItem,
  FamilyPreviewResponse,
  fetchFamilyMembers,
  fetchFamilyPreview,
  fetchPatientMe,
  inviteFamilyMemberV2,
  removeFamilyMember,
  updateFamilyPermissions,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { AppLang, getStr } from "../../i18n";
import { theme, useTextScale } from "../../theme";

const PERMISSION_ROWS: Array<{
  key:
    | "can_view_visits"
    | "can_view_care_plan"
    | "can_view_medication_records"
    | "can_view_reports"
    | "can_view_checkins"
    | "can_view_charges"
    | "can_tick_reminders";
  label: string;
}> = [
  { key: "can_view_visits", label: "Visits and schedule" },
  { key: "can_view_care_plan", label: "Care plan" },
  { key: "can_view_medication_records", label: "Medication records" },
  { key: "can_view_reports", label: "Reports" },
  { key: "can_view_checkins", label: "Symptom check-ins" },
  { key: "can_view_charges", label: "Can view charges" },
  { key: "can_tick_reminders", label: "Can tick reminders for me" },
];

function getAccessChip(m: FamilyMemberItem): { label: string; status: string } {
  const vals = [
    Boolean(m.can_view_visits),
    Boolean(m.can_view_care_plan ?? m.can_view_plan),
    Boolean(m.can_view_medication_records ?? m.can_tick_reminders),
    Boolean(m.can_view_reports),
    Boolean(m.can_view_checkins),
    Boolean(m.can_view_charges),
    Boolean(m.can_tick_reminders),
  ];
  const onCount = vals.filter(Boolean).length;
  if (onCount === 0) return { label: "No access", status: "CANCELLED" };
  if (onCount === vals.length) return { label: "Full access", status: "CONFIRMED" };
  return { label: "Limited", status: "PENDING" };
}

export default function PatientFamilyScreen({
  token,
  patientName = "Patient",
  lang = "en",
  onBack,
}: {
  token: string;
  patientName?: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const { s } = useTextScale();
  const [patientId, setPatientId] = useState<number | null>(null);
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [relationsById, setRelationsById] = useState<Record<number, string>>({});
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);

  const [fullName, setFullName] = useState("");
  const [contact, setContact] = useState("");
  const [relation, setRelation] = useState("");
  const [inviteInfo, setInviteInfo] = useState("");

  const [previewData, setPreviewData] = useState<FamilyPreviewResponse | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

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

  async function handleInvite() {
    if (busyKey) return;
    const nameTrim = fullName.trim();
    const contactTrim = contact.trim();
    if (!nameTrim || !contactTrim) {
      setError("Please enter name and email or phone.");
      return;
    }
    const isEmail = contactTrim.includes("@");
    setBusyKey("invite");
    setError("");
    setInviteInfo("");
    try {
      const created = await inviteFamilyMemberV2(token, {
        full_name: nameTrim,
        ...(isEmail ? { email: contactTrim } : { phone: contactTrim }),
      });
      if (relation.trim()) {
        setRelationsById((prev) => ({ ...prev, [created.id]: relation.trim() }));
      }
      setInviteInfo(`Invite sent to ${created.full_name}. Code: ${created.otp_code}`);
      setFullName("");
      setContact("");
      setRelation("");
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not invite family member");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTogglePerm(
    m: FamilyMemberItem,
    key:
      | "can_view_visits"
      | "can_view_care_plan"
      | "can_view_medication_records"
      | "can_view_reports"
      | "can_view_checkins"
      | "can_view_charges"
      | "can_tick_reminders",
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
              ...(key === "can_view_care_plan" ? { can_view_plan: val } : {}),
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

  async function handleOpenPreview(m: FamilyMemberItem) {
    if (previewBusy) return;
    setPreviewBusy(true);
    setError("");
    try {
      setPreviewData(await fetchFamilyPreview(token, m.id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load preview");
    } finally {
      setPreviewBusy(false);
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
      if (selectedMemberId === removedId) setSelectedMemberId(null);
      setRevokeTarget(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not remove family member");
    } finally {
      setBusyKey(null);
    }
  }

  const selectedMember = members.find((m) => m.id === selectedMemberId) || null;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PatientAppHeader
        title={selectedMember ? `What ${selectedMember.full_name} can see` : `Family (${members.length}/6)`}
        patientName={patientName}
        onBack={() => {
          if (selectedMember) setSelectedMemberId(null);
          else onBack();
        }}
      />

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {toast ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: theme.radii.md,
              padding: 10,
            }}
          >
            <Text style={{ fontSize: s(15), fontWeight: "700", color: theme.colors.successText }}>{toast}</Text>
          </View>
        ) : null}

        {selectedMember ? (
          <>
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                gap: 6,
                ...theme.shadow.card,
              }}
            >
              {PERMISSION_ROWS.map((row) => {
                const currentVal =
                  row.key === "can_view_care_plan"
                    ? Boolean(selectedMember.can_view_care_plan ?? selectedMember.can_view_plan)
                    : row.key === "can_view_medication_records"
                      ? Boolean(selectedMember.can_view_medication_records ?? selectedMember.can_tick_reminders)
                      : Boolean(selectedMember[row.key]);

                return (
                  <View
                    key={row.key}
                    style={{
                      minHeight: 52,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.border,
                      paddingVertical: 6,
                    }}
                  >
                    <Text style={{ fontSize: s(16), fontWeight: "600", color: theme.colors.textPrimary, flex: 1 }}>
                      {row.label}
                    </Text>
                    <Switch
                      accessibilityLabel={`${row.label} for ${selectedMember.full_name}`}
                      value={currentVal}
                      onValueChange={(v) => handleTogglePerm(selectedMember, row.key, v)}
                      trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
                    />
                  </View>
                );
              })}

              {/* Locked Clinical Notes Row */}
              <View
                style={{
                  minHeight: 52,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingTop: 8,
                }}
              >
                <Lock size={18} color={theme.colors.textSecondary} />
                <Text style={{ fontSize: s(15), fontWeight: "600", color: theme.colors.textSecondary, flex: 1 }}>
                  Clinical notes: Visible to care professionals only
                </Text>
              </View>
            </View>

            <TouchableOpacity
              accessibilityLabel={`Preview what ${selectedMember.full_name} sees`}
              disabled={previewBusy}
              onPress={() => handleOpenPreview(selectedMember)}
              style={{
                minHeight: 50,
                borderRadius: theme.radii.md,
                backgroundColor: theme.colors.primary,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: previewBusy ? 0.65 : 1,
              }}
            >
              {previewBusy ? <ActivityIndicator color="#FFFFFF" /> : <Eye size={19} color="#FFFFFF" />}
              <Text style={{ fontSize: s(16), fontWeight: "700", color: "#FFFFFF" }}>
                Preview what {selectedMember.full_name} sees
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityLabel={`Remove ${selectedMember.full_name}'s access`}
              onPress={() => setRevokeTarget(selectedMember)}
              style={{
                minHeight: 50,
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.dangerBorder,
                backgroundColor: theme.colors.dangerBg,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <Trash2 size={18} color={theme.colors.dangerText} />
              <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.dangerText }}>
                Remove {selectedMember.full_name}&apos;s access
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            {inviteInfo ? (
              <View
                style={{
                  backgroundColor: theme.colors.successBg,
                  borderColor: theme.colors.successBorder,
                  borderWidth: 1,
                  borderRadius: theme.radii.lg,
                  padding: 14,
                }}
              >
                <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.successText }}>{inviteInfo}</Text>
              </View>
            ) : null}

            {/* Invite Form (no password field) */}
            {members.length < 6 ? (
              <View
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 16,
                  gap: 10,
                  ...theme.shadow.card,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <UserPlus size={20} color={theme.colors.primary} />
                  <Text style={{ fontSize: s(18), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Invite family member ({members.length}/6)
                  </Text>
                </View>

                <TextInput
                  accessibilityLabel="Family member name"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Full name"
                  style={{ minHeight: 48, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, paddingHorizontal: 12, fontSize: s(16), backgroundColor: "#FFFFFF" }}
                />
                <TextInput
                  accessibilityLabel="Email or phone"
                  value={contact}
                  onChangeText={setContact}
                  placeholder="Email or phone number"
                  autoCapitalize="none"
                  style={{ minHeight: 48, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, paddingHorizontal: 12, fontSize: s(16), backgroundColor: "#FFFFFF" }}
                />
                <TextInput
                  accessibilityLabel="Relation"
                  value={relation}
                  onChangeText={setRelation}
                  placeholder="Relation (e.g. Son, Daughter, Spouse)"
                  style={{ minHeight: 48, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md, paddingHorizontal: 12, fontSize: s(16), backgroundColor: "#FFFFFF" }}
                />
                <Text style={{ fontSize: s(14), color: theme.colors.textSecondary }}>
                  They will get an invite and set their own password.
                </Text>

                <TouchableOpacity
                  accessibilityLabel="Send family invite"
                  disabled={busyKey === "invite"}
                  onPress={handleInvite}
                  style={{
                    minHeight: 50,
                    backgroundColor: theme.colors.primary,
                    borderRadius: theme.radii.md,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    opacity: busyKey === "invite" ? 0.65 : 1,
                  }}
                >
                  {busyKey === "invite" ? <ActivityIndicator color="#FFFFFF" /> : null}
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: "#FFFFFF" }}>Send Invite</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Member List */}
            <SectionHeader title={`Family Members (${members.length})`} />
            {loading ? (
              <LoadingState count={3} />
            ) : members.length === 0 ? (
              <EmptyState
                icon={<Users size={26} color={theme.colors.primary} />}
                title="No family members added"
                description="Invite up to 6 trusted family members and choose what each person can see."
              />
            ) : (
              <View style={{ gap: 10 }}>
                {members.map((m) => {
                  const chip = getAccessChip(m);
                  const rel = relationsById[m.id];
                  return (
                    <TouchableOpacity
                      key={m.id}
                      accessibilityLabel={`Manage ${m.full_name} access`}
                      onPress={() => setSelectedMemberId(m.id)}
                      style={{
                        minHeight: 72,
                        backgroundColor: theme.colors.card,
                        borderRadius: theme.radii.lg,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        padding: 14,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        ...theme.shadow.card,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                          {m.full_name}
                        </Text>
                        <Text style={{ fontSize: s(14), color: theme.colors.textSecondary, marginTop: 2 }}>
                          {[rel, m.email || m.phone].filter(Boolean).join(" • ")}
                        </Text>
                      </View>
                      <StatusBadge status={chip.status} labelOverride={chip.label} lang={lang} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Preview Modal */}
      <Modal visible={previewData !== null} transparent animationType="slide" onRequestClose={() => setPreviewData(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}>
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 20,
              maxHeight: "80%",
              gap: 12,
            }}
          >
            <Text style={{ fontSize: s(18), fontWeight: "700", color: theme.colors.textPrimary }}>
              Read-only Member Preview
            </Text>
            <ScrollView contentContainerStyle={{ gap: 10 }}>
              {previewData ? (
                <>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Visits: {previewData.visits ? `${previewData.visits.length} visible` : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Care plan: {previewData.care_plan ? `${previewData.care_plan.length} visible` : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Medication records: {previewData.medication_records ? `${previewData.medication_records.length} visible` : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Reports: {previewData.reports ? `${previewData.reports.length} visible` : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Symptom check-ins: {previewData.checkins ? `${previewData.checkins.length} visible` : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(16), fontWeight: "700", color: theme.colors.textPrimary }}>
                    Charges: {previewData.permissions?.can_view_charges ? "Visible" : "Hidden"}
                  </Text>
                  <Text style={{ fontSize: s(15), color: theme.colors.textSecondary }}>
                    Clinical notes: Always hidden (care professionals only)
                  </Text>
                </>
              ) : null}
            </ScrollView>
            <TouchableOpacity
              accessibilityLabel="Close preview"
              onPress={() => setPreviewData(null)}
              style={{
                minHeight: 48,
                borderRadius: theme.radii.md,
                backgroundColor: theme.colors.primary,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: s(16), fontWeight: "700", color: "#FFFFFF" }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={revokeTarget !== null}
        title={`Remove ${revokeTarget?.full_name || "member"}'s access?`}
        message="They will immediately lose access to your VivoQuest data."
        confirmLabel="Remove"
        danger
        busy={busyKey === "remove"}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={confirmRemove}
      />
    </KeyboardAvoidingView>
  );
}
