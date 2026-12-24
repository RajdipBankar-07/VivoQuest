import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { ArrowLeft, Briefcase, Calendar, Camera, Clock, MapPin, Phone, WifiOff } from "lucide-react-native";
import {
  acceptStaffCareJob,
  completeStaffCareJob,
  declineStaffCareJob,
  fetchStaffCareJobs,
  StaffCareJob,
  startStaffCareJob,
} from "../../api";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { AppLang, getNurseStr } from "../../i18n";
import { subscribeToStaffPushNotifications } from "../../notifications";
import { useNurseConnectivity } from "../../storage/nurseOffline";
import { nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const CACHE_KEY_PREFIX = "vq_staff_care_jobs_cache_";

function formatCareTypeLabel(careType: string): string {
  const k = (careType || "").toUpperCase();
  if (k === "CHECKUP_VISIT") return "Checkup visit";
  if (k === "FEW_HOURS") return "Stay a few hours";
  if (k === "FULL_DAY") return "Full day care";
  if (k === "BED_CARE") return "Bed care";
  return careType || "Extra Care";
}

function formatCountdown(expiresAt: string | null, nowMs: number): string | null {
  if (!expiresAt) return null;
  const target = Date.parse(expiresAt);
  if (Number.isNaN(target)) return null;
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec === 0) return "Response window expired";
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${secs < 10 ? "0" : ""}${secs}s left to respond`;
}

export default function StaffRequestsScreen({
  token,
  lang = "en",
  isFocused = true,
  onAccepted,
  onOpenNotifications,
  unreadNotifications = 0,
  onBack,
}: {
  token: string;
  lang?: AppLang;
  isFocused?: boolean;
  onAccepted?: (careRequestId: number, visitIds: number[]) => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
  onBack?: () => void;
}) {
  const [tab, setTab] = useState<"pending" | "accepted" | "done">("pending");
  const [items, setItems] = useState<StaffCareJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [bannerMsg, setBannerMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [declineTarget, setDeclineTarget] = useState<StaffCareJob | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [completeTarget, setCompleteTarget] = useState<StaffCareJob | null>(null);
  const [careNotes, setCareNotes] = useState("");
  const [completionPhotoDataUrl, setCompletionPhotoDataUrl] = useState<string | null>(null);
  const { isOnline } = useNurseConnectivity(token);

  const loadJobs = useCallback(
    async (isRefresh = false, targetTab: "pending" | "accepted" | "done" = tab) => {
      if (isRefresh) setRefreshing(true);
      else setLoading((prev) => (items.length === 0 ? true : prev));
      setErrorMsg("");
      try {
        const res = await fetchStaffCareJobs(token, targetTab);
        setItems(res);
        AsyncStorage.setItem(`${CACHE_KEY_PREFIX}${targetTab}`, JSON.stringify(res)).catch(() => {});
      } catch (e: unknown) {
        try {
          const cached = await AsyncStorage.getItem(`${CACHE_KEY_PREFIX}${targetTab}`);
          if (cached) setItems(JSON.parse(cached) as StaffCareJob[]);
        } catch {}
        if (isOnline) {
          setErrorMsg(e instanceof Error ? e.message : "Could not load jobs");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, isOnline, tab, items.length]
  );

  useEffect(() => {
    if (!isFocused) return;
    loadJobs(false, tab);
    const id = setInterval(() => loadJobs(false, tab), 20000);
    return () => clearInterval(id);
  }, [isFocused, tab, loadJobs]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const unsub = subscribeToStaffPushNotifications((data) => {
      const typ = String(data?.type || "");
      const crId = Number(data?.care_request_id || 0);
      if (
        typ === "extra_care_job" ||
        typ === "extra_care_offer" ||
        typ === "extra_care_taken" ||
        typ === "extra_care_reminder"
      ) {
        if (crId) setHighlightedId(crId);
        setTab("pending");
        loadJobs(false, "pending");
      }
    });
    return unsub;
  }, [loadJobs]);

  async function handleAccept(job: StaffCareJob) {
    if (!isOnline || busyId !== null) return;
    setBusyId(job.care_request_id);
    setBannerMsg("");
    setErrorMsg("");
    try {
      await acceptStaffCareJob(token, job.care_request_id);
      setItems((prev) => prev.filter((x) => x.care_request_id !== job.care_request_id));
      setBannerMsg(`Accepted job #${job.care_request_id}. Patient details are now available under Accepted.`);
      onAccepted?.(job.care_request_id, []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.toLowerCase().includes("409") || msg.toLowerCase().includes("already been taken")) {
        setBannerMsg("This job has already been taken.");
        setItems((prev) => prev.filter((x) => x.care_request_id !== job.care_request_id));
      } else {
        setErrorMsg(msg || "Could not accept job");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDecline() {
    if (!declineTarget || !isOnline || busyId !== null) return;
    const clean = declineReason.trim();
    if (!clean) {
      setErrorMsg("Please enter a reason for declining.");
      return;
    }
    setBusyId(declineTarget.care_request_id);
    setErrorMsg("");
    try {
      await declineStaffCareJob(token, declineTarget.care_request_id, clean);
      setItems((prev) => prev.filter((x) => x.care_request_id !== declineTarget.care_request_id));
      setDeclineTarget(null);
      setDeclineReason("");
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Could not decline job");
    } finally {
      setBusyId(null);
    }
  }

  async function handleStartJob(job: StaffCareJob) {
    if (!isOnline || busyId !== null) return;
    setBusyId(job.care_request_id);
    setErrorMsg("");
    try {
      await startStaffCareJob(token, job.care_request_id);
      await loadJobs(false, tab);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Could not mark arrival");
    } finally {
      setBusyId(null);
    }
  }

  async function pickCompletionPhoto() {
    setErrorMsg("");
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg("Camera permission is required for completion photo.");
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.6,
        base64: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      if (asset.base64) {
        setCompletionPhotoDataUrl(`data:${asset.mimeType || "image/jpeg"};base64,${asset.base64}`);
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Could not capture photo.");
    }
  }

  async function handleConfirmComplete() {
    if (!completeTarget || !isOnline || busyId !== null) return;
    setBusyId(completeTarget.care_request_id);
    setErrorMsg("");
    try {
      await completeStaffCareJob(token, completeTarget.care_request_id, {
        care_notes: careNotes.trim(),
        completion_photo_data_url: completionPhotoDataUrl,
      });
      setCompleteTarget(null);
      setCareNotes("");
      setCompletionPhotoDataUrl(null);
      await loadJobs(false, tab);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Could not complete visit");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        subtitle="My jobs · Extra care"
        unreadNotifs={unreadNotifications}
        onOpenNotifications={onOpenNotifications}
        lang={lang}
      />

      {/* Tabs */}
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: 6,
        }}
      >
        {(
          [
            { key: "pending", label: "Pending" },
            { key: "accepted", label: "Accepted" },
            { key: "done", label: "Done" },
          ] as const
        ).map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTab(t.key)}
              style={{
                flex: 1,
                borderRadius: 12,
                paddingVertical: 9,
                alignItems: "center",
                backgroundColor: active ? "#4520B8" : "#FFFFFF",
                borderWidth: 1,
                borderColor: active ? "#4520B8" : "#E4DFF5",
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#FFFFFF" : "#17143A" }}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 110, gap: 12 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadJobs(true, tab)}
            tintColor={nurseTheme.colors.primary}
          />
        }
      >
        {onBack ? (
          <TouchableOpacity
            onPress={onBack}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}
          >
            <ArrowLeft size={16} color={nurseTheme.colors.primary} />
            <Text style={{ fontSize: 14, fontWeight: "600", color: nurseTheme.colors.primary }}>
              Back
            </Text>
          </TouchableOpacity>
        ) : null}

        {!isOnline ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: "#FEF3C7",
              borderRadius: 12,
              padding: 12,
            }}
          >
            <WifiOff size={16} color="#92400E" />
            <Text style={{ flex: 1, fontSize: 13, color: "#92400E", fontWeight: "600" }}>
              Offline — showing cached jobs
            </Text>
          </View>
        ) : null}

        {bannerMsg ? (
          <View style={{ backgroundColor: "#EEF2FF", borderRadius: 12, padding: 12 }}>
            <Text style={{ fontSize: 13, color: "#3730A3", fontWeight: "600" }}>{bannerMsg}</Text>
          </View>
        ) : null}

        {errorMsg ? (
          <View style={{ backgroundColor: "#FEF2F2", borderRadius: 12, padding: 12 }}>
            <Text style={{ fontSize: 13, color: "#B91C1C", fontWeight: "600" }}>{errorMsg}</Text>
          </View>
        ) : null}

        {loading && items.length === 0 ? (
          <View style={{ paddingVertical: 48, alignItems: "center" }}>
            <ActivityIndicator size="large" color={nurseTheme.colors.primary} />
          </View>
        ) : items.length === 0 ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 18,
              padding: 28,
              alignItems: "center",
              borderWidth: 1,
              borderColor: "#E4DFF5",
            }}
          >
            <Briefcase size={34} color={nurseTheme.colors.primary} />
            <Text
              style={{
                marginTop: 12,
                fontSize: 16,
                fontWeight: "700",
                color: nurseTheme.colors.ink,
                textAlign: "center",
              }}
            >
              No {tab} care jobs
            </Text>
          </View>
        ) : (
          items.map((job) => {
            const isBusy = busyId === job.care_request_id;
            const countdown = tab === "pending" ? formatCountdown(job.assignment_expires_at, nowMs) : null;
            const isHi = highlightedId === job.care_request_id;
            return (
              <View
                key={job.care_request_id}
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 18,
                  padding: 16,
                  borderWidth: isHi ? 2 : 1,
                  borderColor: isHi ? "#4520B8" : "#E4DFF5",
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {formatCareTypeLabel(job.care_type)} · #{job.care_request_id}
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                      <MapPin size={14} color={nurseTheme.colors.primary} />
                      <Text style={{ fontSize: 13.5, color: "#4B5565", fontWeight: "600" }}>
                        {job.area}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={{
                      backgroundColor: "#ECFDF5",
                      borderRadius: 12,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: "800", color: "#065F46" }}>
                      ₹{Math.round(job.staff_amount_paise / 100)}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Calendar size={14} color="#667085" />
                    <Text style={{ fontSize: 13.5, color: nurseTheme.colors.ink, fontWeight: "600" }}>
                      {formatFriendlyDate(job.start_date, lang)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Clock size={14} color="#667085" />
                    <Text style={{ fontSize: 13.5, color: nurseTheme.colors.ink, fontWeight: "600" }}>
                      {job.start_time} · {job.duration_text}
                    </Text>
                  </View>
                </View>

                {countdown ? (
                  <View style={{ backgroundColor: "#FFF4E5", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#8A4B00" }}>{countdown}</Text>
                  </View>
                ) : null}

                {/* Patient details revealed ONLY after acceptance */}
                {job.patient_name ? (
                  <View style={{ backgroundColor: "#FAF8FF", borderRadius: 12, padding: 10, gap: 4 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#17143A" }}>
                      Patient: {job.patient_name}
                    </Text>
                    {job.patient_address ? (
                      <Text style={{ fontSize: 12.5, color: "#4B5565" }}>{job.patient_address}</Text>
                    ) : null}
                    {job.patient_phone ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                        <Phone size={13} color="#4520B8" />
                        <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#4520B8" }}>
                          {job.patient_phone}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {tab === "pending" ? (
                  <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                    <TouchableOpacity
                      disabled={!isOnline || isBusy}
                      onPress={() => setDeclineTarget(job)}
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: "#E4DFF5",
                        paddingVertical: 12,
                        alignItems: "center",
                        opacity: !isOnline || isBusy ? 0.5 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "700", color: "#4B5565" }}>
                        Decline
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={!isOnline || isBusy}
                      onPress={() => handleAccept(job)}
                      style={{
                        flex: 2,
                        borderRadius: 12,
                        backgroundColor: "#4520B8",
                        paddingVertical: 12,
                        alignItems: "center",
                        opacity: !isOnline || isBusy ? 0.6 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                        {isBusy ? "Accepting..." : "Accept"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {tab === "accepted" ? (
                  <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                    {job.stage === "accepted" ? (
                      <TouchableOpacity
                        disabled={!isOnline || isBusy}
                        onPress={() => handleStartJob(job)}
                        style={{
                          flex: 1,
                          borderRadius: 12,
                          backgroundColor: "#4520B8",
                          paddingVertical: 12,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                          Arrived at home
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        disabled={!isOnline || isBusy}
                        onPress={() => {
                          setCompleteTarget(job);
                          setCareNotes("");
                          setCompletionPhotoDataUrl(null);
                        }}
                        style={{
                          flex: 1,
                          borderRadius: 12,
                          backgroundColor: "#18845B",
                          paddingVertical: 12,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                          Complete visit (notes &amp; photo)
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Complete Visit (Care notes + Photo) modal */}
      <Modal
        visible={!!completeTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setCompleteTarget(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(23,20,58,0.45)",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 18, gap: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: "#17143A" }}>
              Complete visit #{completeTarget?.care_request_id}
            </Text>
            <Text style={{ fontSize: 13, color: "#667085" }}>
              Record care details and take a completion photo before finishing.
            </Text>
            <TextInput
              value={careNotes}
              onChangeText={setCareNotes}
              placeholder="Care notes (tasks completed, patient status)"
              multiline
              style={{
                borderWidth: 1,
                borderColor: "#D9D2EE",
                borderRadius: 12,
                padding: 12,
                minHeight: 80,
                fontSize: 14,
                color: "#17143A",
              }}
            />
            <TouchableOpacity
              onPress={pickCompletionPhoto}
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "#4520B8",
                paddingVertical: 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <Camera size={16} color="#4520B8" />
              <Text style={{ fontWeight: "700", color: "#4520B8" }}>
                {completionPhotoDataUrl ? "Retake completion photo" : "Take completion photo"}
              </Text>
            </TouchableOpacity>
            {completionPhotoDataUrl ? (
              <Image
                source={{ uri: completionPhotoDataUrl }}
                style={{ width: "100%", height: 140, borderRadius: 12 }}
              />
            ) : null}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => setCompleteTarget(null)}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D9D2EE",
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#17143A" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmComplete}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  backgroundColor: "#18845B",
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>Confirm Complete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Decline reason modal */}
      <Modal
        visible={!!declineTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setDeclineTarget(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(23,20,58,0.45)",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 18, gap: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: "#17143A" }}>
              Decline job #{declineTarget?.care_request_id}
            </Text>
            <Text style={{ fontSize: 13, color: "#667085" }}>
              Please tell us why you cannot take this job so admin can reassign it quickly.
            </Text>
            <TextInput
              value={declineReason}
              onChangeText={setDeclineReason}
              placeholder="Enter reason (required)"
              style={{
                borderWidth: 1,
                borderColor: "#D9D2EE",
                borderRadius: 12,
                padding: 12,
                fontSize: 14,
                color: "#17143A",
              }}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => {
                  setDeclineTarget(null);
                  setDeclineReason("");
                }}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D9D2EE",
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#17143A" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDecline}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  backgroundColor: "#B42318",
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>Confirm Decline</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
