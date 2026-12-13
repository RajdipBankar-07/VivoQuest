import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as LocalAuthentication from "expo-local-authentication";
import {
  AlertTriangle,
  Calendar,
  CalendarOff,
  Camera,
  ChevronLeft,
  ChevronRight,
  Lock,
  LogOut,
  MessageSquare,
  Phone,
  Plus,
  Shield,
  SlidersHorizontal,
  Smartphone,
} from "lucide-react-native";
import {
  AuthUser,
  confirmNursePhoneConsent,
  fetchNurseProfile,
  NurseCredentialItem,
  patchNurseProfile,
  reportNurseProblem,
} from "../../api";
import { IncomingCoverRequestsCard } from "../../components/nurse/IncomingCoverRequestsCard";
import { NurseSubScreenHeader } from "../../components/nurse/NurseSubScreenHeader";
import { getInitials } from "../../components/nurse/NurseSyncPill";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { BUILD_LABEL } from "../../generated/buildInfo";
import { AppLang, getNurseStr } from "../../i18n";
import { TextSizeSetting } from "../../storage/localState";
import { getTotalPendingUploadCount } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import NurseLeaveScreen from "./NurseLeaveScreen";
import { isValidIndianMobile } from "./NurseWorkPhoneGateScreen";

type MoreSub = "menu" | "profile" | "settings" | "privacy" | "leave";

const DEFAULT_LANGUAGE_OPTIONS = ["English", "मराठी", "हिंदी", "Kannada"];
const ADMIN_SUPPORT_PHONE = "+918000000000";

function StatusPill({ status }: { status: string }) {
  const isVerified = status === "Verified";
  const isRejected = status === "Rejected";
  const bg = isVerified ? "#DCFCE7" : isRejected ? "#FEE2E2" : "#FEF3C7";
  const fg = isVerified ? "#166534" : isRejected ? "#991B1B" : "#92400E";
  return (
    <View
      style={{
        backgroundColor: bg,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: "700", color: fg }}>{status}</Text>
    </View>
  );
}

export default function NurseMoreScreen({
  token,
  user,
  lang,
  unreadNotifs = 0,
  textSize,
  appLockEnabled,
  onChangeLang,
  onChangeTextSize,
  onToggleAppLock,
  onOpenNurseChat,
  onOpenAdminChat,
  onProfileUpdated,
  onOpenNotifications,
  onLogout,
}: {
  token: string;
  user: AuthUser;
  lang: AppLang;
  unreadNotifs?: number;
  textSize: TextSizeSetting;
  appLockEnabled: boolean;
  onChangeLang: (l: AppLang) => void;
  onChangeTextSize: (s: TextSizeSetting) => void;
  onToggleAppLock: (enabled: boolean) => void;
  onOpenPatientsTab?: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onOpenAdminChat?: (prefill?: string) => void;
  onProfileUpdated?: (phone: string) => void;
  onOpenNotifications?: () => void;
  onLogout: () => void;
}) {
  const [sub, setSub] = useState<MoreSub>("menu");
  const [hasBiometrics, setHasBiometrics] = useState(false);
  const [visitNotifs, setVisitNotifs] = useState(true);
  const [scheduleReminders, setScheduleReminders] = useState(true);

  // Profile state
  const [fullName, setFullName] = useState(user.full_name || "");
  const [workPhone, setWorkPhone] = useState("");
  const [savedWorkPhone, setSavedWorkPhone] = useState<string | null>(null);
  const [homeAddress, setHomeAddress] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [languages, setLanguages] = useState<string[]>(["English", "मराठी"]);
  const [serviceZones, setServiceZones] = useState<string[]>(["Mumbai"]);
  const [education, setEducation] = useState<NurseCredentialItem[]>([]);
  const [certificates, setCertificates] = useState<NurseCredentialItem[]>([]);
  const [completenessPct, setCompletenessPct] = useState<number>(60);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");

  // Add language / area / credential modals
  const [addingLang, setAddingLang] = useState(false);
  const [newLangInput, setNewLangInput] = useState("");
  const [addingArea, setAddingArea] = useState(false);
  const [newAreaInput, setNewAreaInput] = useState("");
  const [credModalKind, setCredModalKind] = useState<"education" | "certificate" | null>(null);
  const [credTitle, setCredTitle] = useState("");
  const [credInstitute, setCredInstitute] = useState("");
  const [credYear, setCredYear] = useState("");
  const [credPhoto, setCredPhoto] = useState<string | null>(null);

  // Problem report modal
  const [problemModalOpen, setProblemModalOpen] = useState(false);
  const [problemNote, setProblemNote] = useState("");
  const [problemPhoto, setProblemPhoto] = useState<string | null>(null);
  const [sendingProblem, setSendingProblem] = useState(false);
  const [problemStatus, setProblemStatus] = useState("");

  useEffect(() => {
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ])
      .then(([hw, enrolled]) => setHasBiometrics(Boolean(hw && enrolled)))
      .catch(() => setHasBiometrics(false));

    fetchNurseProfile(token)
      .then((prof) => {
        setFullName(prof.full_name || user.full_name);
        setWorkPhone(prof.work_phone || "");
        setSavedWorkPhone(prof.work_phone || null);
        setHomeAddress(prof.home_address || "");
        setPhotoDataUrl(prof.photo_data_url || null);
        if (Array.isArray(prof.languages) && prof.languages.length > 0) {
          setLanguages(prof.languages);
        }
        if (Array.isArray(prof.service_zones) && prof.service_zones.length > 0) {
          setServiceZones(prof.service_zones);
        }
        if (Array.isArray(prof.education)) setEducation(prof.education);
        if (Array.isArray(prof.certificates)) setCertificates(prof.certificates);
        if (typeof prof.completeness_pct === "number") {
          setCompletenessPct(prof.completeness_pct);
        }
      })
      .catch(() => {});
  }, [token, user.full_name]);

  async function pickImageAsDataUrl(source: "camera" | "gallery"): Promise<string | null> {
    try {
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission needed", `Please allow ${source} access to attach a photo.`);
        return null;
      }
      const res =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.6 })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ["images"],
              base64: true,
              quality: 0.6,
            });
      if (res.canceled || !res.assets?.length) return null;
      const asset = res.assets[0];
      if (asset.base64) {
        return `data:${asset.mimeType || "image/jpeg"};base64,${asset.base64}`;
      }
      return asset.uri || null;
    } catch {
      return null;
    }
  }

  function promptAvatarPick() {
    Alert.alert("Profile photo", "Choose how to update your photo", [
      {
        text: "Camera",
        onPress: async () => {
          const uri = await pickImageAsDataUrl("camera");
          if (uri) setPhotoDataUrl(uri);
        },
      },
      {
        text: "Gallery",
        onPress: async () => {
          const uri = await pickImageAsDataUrl("gallery");
          if (uri) setPhotoDataUrl(uri);
        },
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  async function handleSaveProfile() {
    if (savingProfile) return;
    if (!fullName.trim()) {
      setProfileErr("Full name cannot be empty.");
      setProfileMsg("");
      return;
    }
    if (!isValidIndianMobile(workPhone)) {
      setProfileErr(getNurseStr(lang, "workPhoneRequiredError"));
      setProfileMsg("");
      return;
    }
    setSavingProfile(true);
    setProfileMsg("");
    setProfileErr("");
    try {
      const updated = await patchNurseProfile(token, {
        full_name: fullName.trim(),
        work_phone: workPhone.trim(),
        home_address: homeAddress.trim(),
        photo_data_url: photoDataUrl,
        languages,
        service_zones: serviceZones,
        education,
        certificates,
      });
      await confirmNursePhoneConsent(token).catch(() => {});
      const normalized = updated.work_phone || workPhone.trim();
      setWorkPhone(normalized);
      setSavedWorkPhone(normalized);
      if (typeof updated.completeness_pct === "number") {
        setCompletenessPct(updated.completeness_pct);
      }
      if (Array.isArray(updated.education)) setEducation(updated.education);
      if (Array.isArray(updated.certificates)) setCertificates(updated.certificates);
      setProfileMsg(getNurseStr(lang, "savedToast"));
      onProfileUpdated?.(normalized);
    } catch (e: unknown) {
      setProfileErr(e instanceof Error ? e.message : "Could not save profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddCredential() {
    if (!credTitle.trim()) {
      Alert.alert("Required", "Please enter the course or degree name.");
      return;
    }
    const newItem: NurseCredentialItem = {
      id: `cred-${Date.now()}`,
      title: credTitle.trim(),
      institute: credInstitute.trim() || "Institute",
      year: credYear.trim() || String(new Date().getFullYear()),
      photo_data_url: credPhoto,
      status: "Waiting for admin",
    };
    if (credModalKind === "education") {
      setEducation((prev) => [...prev, newItem]);
    } else if (credModalKind === "certificate") {
      setCertificates((prev) => [...prev, newItem]);
    }
    setCredModalKind(null);
    setCredTitle("");
    setCredInstitute("");
    setCredYear("");
    setCredPhoto(null);
  }

  async function handleSubmitProblem() {
    if (!problemNote.trim() && !problemPhoto) {
      Alert.alert("Add details", "Please write a note or attach a screenshot.");
      return;
    }
    setSendingProblem(true);
    try {
      await reportNurseProblem(token, {
        note: problemNote.trim() || "Screenshot attached",
        screenshot_data_url: problemPhoto,
        build_label: BUILD_LABEL,
        device_info: `${Platform.OS} ${Platform.Version}`,
      });
      setProblemModalOpen(false);
      setProblemNote("");
      setProblemPhoto(null);
      setProblemStatus("Sent to admin support.");
    } catch (e: unknown) {
      Alert.alert("Could not send", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setSendingProblem(false);
    }
  }

  async function confirmSignOut() {
    const pendingCount = await getTotalPendingUploadCount();
    if (pendingCount > 0) {
      Alert.alert(
        getNurseStr(lang, "signOut"),
        getNurseStr(lang, "logoutQueueWarning", { count: pendingCount }),
        [
          { text: getNurseStr(lang, "staySignedIn"), style: "cancel" },
          { text: getNurseStr(lang, "signOutAnyway"), style: "destructive", onPress: onLogout },
        ]
      );
      return;
    }
    Alert.alert("Sign out?", "Any unsaved drafts on this device will stay saved until your visits are completed.", [
      { text: "Cancel", style: "cancel" },
      { text: getNurseStr(lang, "signOut"), style: "destructive", onPress: onLogout },
    ]);
  }

  if (sub === "leave") {
    return (
      <NurseLeaveScreen
        token={token}
        userId={user.id}
        lang={lang}
        onBack={() => setSub("menu")}
      />
    );
  }

  if (sub === "profile") {
    const allLangChoices = Array.from(new Set([...DEFAULT_LANGUAGE_OPTIONS, ...languages]));
    return (
      <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
        <NurseSubScreenHeader title="Profile" onBack={() => setSub("menu")} />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 14 }}
        >
          {/* Header Card */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              ...nurseTheme.shadow.card,
            }}
          >
            <TouchableOpacity onPress={promptAvatarPick} accessibilityLabel="Change profile photo">
              <View
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 30,
                  backgroundColor: nurseTheme.colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                {photoDataUrl ? (
                  <Image source={{ uri: photoDataUrl }} style={{ width: 60, height: 60 }} />
                ) : (
                  <Text style={{ fontSize: 20, fontWeight: "800", color: "#FFFFFF" }}>
                    {getInitials(fullName || user.full_name)}
                  </Text>
                )}
              </View>
              <View
                style={{
                  position: "absolute",
                  right: -2,
                  bottom: -2,
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: nurseTheme.colors.surface,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Camera size={13} color={nurseTheme.colors.primary} />
              </View>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {fullName || user.full_name}
              </Text>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                Care Nurse
              </Text>
            </View>
            <View
              style={{
                backgroundColor: "#FEF3C7",
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: "#92400E" }}>
                Profile {completenessPct}% complete
              </Text>
            </View>
          </View>

          {/* Personal details */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 12,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Personal details
            </Text>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                Full name
              </Text>
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  fontSize: 15,
                  color: nurseTheme.colors.ink,
                  backgroundColor: nurseTheme.colors.background,
                }}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                Email
              </Text>
              <View
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  justifyContent: "center",
                  backgroundColor: nurseTheme.colors.background,
                }}
              >
                <Text style={{ fontSize: 15, color: nurseTheme.colors.muted }}>{user.email}</Text>
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                Role
              </Text>
              <View
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  justifyContent: "center",
                  backgroundColor: nurseTheme.colors.background,
                }}
              >
                <Text style={{ fontSize: 15, color: nurseTheme.colors.ink }}>Care Nurse</Text>
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                {getNurseStr(lang, "workPhoneLabel")} <Text style={{ color: nurseTheme.colors.badText }}>*</Text>
              </Text>
              <TextInput
                value={workPhone}
                onChangeText={(val) => {
                  setWorkPhone(val);
                  setProfileMsg("");
                  setProfileErr("");
                }}
                keyboardType="phone-pad"
                placeholder={getNurseStr(lang, "workPhonePlaceholder")}
                placeholderTextColor={nurseTheme.colors.muted}
                style={{
                  minHeight: 46,
                  borderWidth: 1.5,
                  borderColor: profileErr ? nurseTheme.colors.badText : nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  fontSize: 15,
                  color: nurseTheme.colors.ink,
                  backgroundColor: nurseTheme.colors.background,
                }}
              />
              <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, lineHeight: 17 }}>
                This number is visible to nurses in your team, so a nurse can call you about a cover request.
              </Text>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.muted }}>
                Home address
              </Text>
              <View
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: nurseTheme.colors.background,
                }}
              >
                <TextInput
                  value={homeAddress}
                  onChangeText={setHomeAddress}
                  placeholder="Add your home address"
                  placeholderTextColor={nurseTheme.colors.muted}
                  style={{ flex: 1, fontSize: 15, color: nurseTheme.colors.ink }}
                />
                <Lock size={16} color={nurseTheme.colors.primary} />
              </View>
              <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, lineHeight: 17 }}>
                Only you and the admin can see your home address. No other nurse, patient or family member can.
              </Text>
            </View>
          </View>

          {/* Languages I speak */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Languages I speak
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {allLangChoices.map((item) => {
                const active = languages.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() =>
                      setLanguages((prev) =>
                        prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
                      )
                    }
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                      borderWidth: 1.5,
                      borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                      backgroundColor: active ? nurseTheme.colors.lavender : nurseTheme.colors.surface,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "700",
                        color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                      }}
                    >
                      {item}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => setAddingLang(true)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderStyle: "dashed",
                  borderColor: nurseTheme.colors.primary,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Plus size={14} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Add
                </Text>
              </TouchableOpacity>
            </View>
            {addingLang ? (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                <TextInput
                  value={newLangInput}
                  onChangeText={setNewLangInput}
                  placeholder="Enter language (e.g. Gujarati)"
                  style={{
                    flex: 1,
                    minHeight: 40,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                  }}
                />
                <TouchableOpacity
                  onPress={() => {
                    const val = newLangInput.trim();
                    if (val && !languages.includes(val)) setLanguages((p) => [...p, val]);
                    setNewLangInput("");
                    setAddingLang(false);
                  }}
                  style={{
                    backgroundColor: nurseTheme.colors.primary,
                    borderRadius: 10,
                    paddingHorizontal: 14,
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: "#FFF", fontWeight: "700" }}>Add</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted }}>
              Used when a patient or another nurse looks for a nurse who speaks their language.
            </Text>
          </View>

          {/* Areas I work in */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Areas I work in
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {serviceZones.map((area) => (
                <TouchableOpacity
                  key={area}
                  onPress={() =>
                    setServiceZones((prev) =>
                      prev.length > 1 ? prev.filter((x) => x !== area) : prev
                    )
                  }
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    borderWidth: 1.5,
                    borderColor: nurseTheme.colors.primary,
                    backgroundColor: nurseTheme.colors.lavender,
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                    {area}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                onPress={() => setAddingArea(true)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderStyle: "dashed",
                  borderColor: nurseTheme.colors.primary,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Plus size={14} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Add area
                </Text>
              </TouchableOpacity>
            </View>
            {addingArea ? (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                <TextInput
                  value={newAreaInput}
                  onChangeText={setNewAreaInput}
                  placeholder="Enter area (e.g. Bhayandar)"
                  style={{
                    flex: 1,
                    minHeight: 40,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                  }}
                />
                <TouchableOpacity
                  onPress={() => {
                    const val = newAreaInput.trim();
                    if (val && !serviceZones.includes(val)) setServiceZones((p) => [...p, val]);
                    setNewAreaInput("");
                    setAddingArea(false);
                  }}
                  style={{
                    backgroundColor: nurseTheme.colors.primary,
                    borderRadius: 10,
                    paddingHorizontal: 14,
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: "#FFF", fontWeight: "700" }}>Add</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {/* Education */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                Education
              </Text>
              <TouchableOpacity
                onPress={() => setCredModalKind("education")}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Plus size={15} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Add
                </Text>
              </TouchableOpacity>
            </View>
            {education.length === 0 ? (
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                No education entries added yet.
              </Text>
            ) : (
              education.map((item) => (
                <View
                  key={item.id}
                  style={{
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 12,
                    padding: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      backgroundColor: nurseTheme.colors.lavender,
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                    }}
                  >
                    {item.photo_data_url ? (
                      <Image source={{ uri: item.photo_data_url }} style={{ width: 44, height: 44 }} />
                    ) : (
                      <Camera size={18} color={nurseTheme.colors.primary} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {item.title}
                    </Text>
                    <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                      {item.institute} · {item.year}
                    </Text>
                    {item.status === "Rejected" && item.rejection_reason ? (
                      <Text style={{ fontSize: 12, color: nurseTheme.colors.badText, marginTop: 2 }}>
                        Reason: {item.rejection_reason}
                      </Text>
                    ) : null}
                  </View>
                  <StatusPill status={item.status || "Waiting for admin"} />
                </View>
              ))
            )}
          </View>

          {/* Courses and certificates */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                Courses and certificates
              </Text>
              <TouchableOpacity
                onPress={() => setCredModalKind("certificate")}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Plus size={15} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Add
                </Text>
              </TouchableOpacity>
            </View>
            {certificates.length === 0 ? (
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                No certificates added yet.
              </Text>
            ) : (
              certificates.map((item) => (
                <View
                  key={item.id}
                  style={{
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 12,
                    padding: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      backgroundColor: nurseTheme.colors.lavender,
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                    }}
                  >
                    {item.photo_data_url ? (
                      <Image source={{ uri: item.photo_data_url }} style={{ width: 44, height: 44 }} />
                    ) : (
                      <Camera size={18} color={nurseTheme.colors.primary} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {item.title}
                    </Text>
                    <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                      {item.institute} · {item.year}
                    </Text>
                    {item.status === "Rejected" && item.rejection_reason ? (
                      <Text style={{ fontSize: 12, color: nurseTheme.colors.badText, marginTop: 2 }}>
                        Reason: {item.rejection_reason}
                      </Text>
                    ) : null}
                  </View>
                  <StatusPill status={item.status || "Waiting for admin"} />
                </View>
              ))
            )}
            <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, lineHeight: 17 }}>
              For each course add the name, the institute, the year and a photo of the certificate. The admin checks it and marks it Verified.
            </Text>
          </View>

          {profileErr ? (
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
              {profileErr}
            </Text>
          ) : null}
          {profileMsg ? (
            <View style={{ backgroundColor: nurseTheme.colors.okBg, borderRadius: 10, padding: 12 }}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.okText }}>
                {profileMsg}
              </Text>
            </View>
          ) : null}

          <TouchableOpacity
            disabled={savingProfile}
            onPress={handleSaveProfile}
            style={{
              minHeight: 50,
              borderRadius: nurseTheme.radii.control,
              backgroundColor: nurseTheme.colors.primary,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: savingProfile ? 0.65 : 1,
            }}
          >
            {savingProfile ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
              Save changes
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Add Education / Certificate Modal */}
        <Modal
          visible={credModalKind !== null}
          transparent
          animationType="slide"
          onRequestClose={() => setCredModalKind(null)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(15, 23, 42, 0.45)",
              justifyContent: "flex-end",
            }}
          >
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 20,
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {credModalKind === "education" ? "Add education" : "Add course or certificate"}
              </Text>
              <TextInput
                value={credTitle}
                onChangeText={setCredTitle}
                placeholder={credModalKind === "education" ? "Degree or diploma name" : "Course or certificate name"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                }}
              />
              <TextInput
                value={credInstitute}
                onChangeText={setCredInstitute}
                placeholder="Institute or council"
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                }}
              />
              <TextInput
                value={credYear}
                onChangeText={setCredYear}
                placeholder="Year (e.g. 2024)"
                keyboardType="number-pad"
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                }}
              />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  onPress={async () => {
                    const uri = await pickImageAsDataUrl("camera");
                    if (uri) setCredPhoto(uri);
                  }}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: nurseTheme.colors.primary }}>
                    {credPhoto ? "Photo attached ✓" : "Take photo"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={async () => {
                    const uri = await pickImageAsDataUrl("gallery");
                    if (uri) setCredPhoto(uri);
                  }}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: nurseTheme.colors.primary }}>
                    Choose file
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                <TouchableOpacity
                  onPress={() => setCredModalKind(null)}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleAddCredential}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    backgroundColor: nurseTheme.colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  if (sub === "settings") {
    const previewFontSize = textSize === "xlarge" ? 20 : textSize === "large" ? 17 : 14.5;
    return (
      <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
        <NurseSubScreenHeader title="Settings" onBack={() => setSub("menu")} />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
        >
          {/* Language */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Language
            </Text>
            <View
              style={{
                flexDirection: "row",
                backgroundColor: nurseTheme.colors.lavender,
                borderRadius: nurseTheme.radii.control,
                padding: 4,
              }}
            >
              {(
                [
                  { code: "en", label: "English" },
                  { code: "mr", label: "मराठी" },
                  { code: "hi", label: "हिंदी" },
                ] as { code: AppLang; label: string }[]
              ).map((opt) => {
                const active = lang === opt.code;
                return (
                  <TouchableOpacity
                    key={opt.code}
                    onPress={() => onChangeLang(opt.code)}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 10,
                      backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: active ? "700" : "500",
                        color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Text size */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 12,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Text size
            </Text>
            <View
              style={{
                flexDirection: "row",
                backgroundColor: nurseTheme.colors.lavender,
                borderRadius: nurseTheme.radii.control,
                padding: 4,
              }}
            >
              {(
                [
                  { key: "default", label: "Default" },
                  { key: "large", label: "Large" },
                  { key: "xlarge", label: "Extra large" },
                ] as { key: TextSizeSetting; label: string }[]
              ).map((opt) => {
                const active = textSize === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => onChangeTextSize(opt.key)}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 10,
                      backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: active ? "700" : "500",
                        color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View
              style={{
                backgroundColor: nurseTheme.colors.background,
                borderRadius: 10,
                paddingHorizontal: 14,
                paddingVertical: 12,
              }}
            >
              <Text style={{ fontSize: previewFontSize, color: nurseTheme.colors.ink, fontWeight: "500" }}>
                Preview: Visit at 10:00 AM today
              </Text>
            </View>
          </View>

          {/* Security */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Security
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={{ fontSize: 15.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                  Unlock with fingerprint or face
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 2 }}>
                  Required after 1 minute in background
                  {!hasBiometrics ? " (device biometrics not enrolled)" : ""}
                </Text>
              </View>
              <Switch
                value={appLockEnabled}
                onValueChange={onToggleAppLock}
                trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>

          {/* Notifications */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              paddingHorizontal: 16,
              paddingTop: 16,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink, marginBottom: 4 }}>
              Notifications
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: nurseTheme.colors.line,
              }}
            >
              <Text style={{ flex: 1, fontSize: 15.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                Visit updates
              </Text>
              <Switch
                value={visitNotifs}
                onValueChange={setVisitNotifs}
                trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: nurseTheme.colors.line,
              }}
            >
              <Text style={{ flex: 1, fontSize: 15.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                Schedule reminders
              </Text>
              <Switch
                value={scheduleReminders}
                onValueChange={setScheduleReminders}
                trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
              }}
            >
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={{ fontSize: 15.5, fontWeight: "600", color: nurseTheme.colors.ink }}>
                  Urgent clinical alerts
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 2 }}>
                  Always on for patient safety
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: "#DCFCE7",
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#166534" }}>
                  Always on
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (sub === "privacy") {
    return (
      <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
        <NurseSubScreenHeader title="Help, privacy and security" onBack={() => setSub("menu")} />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        >
          {/* Contact the admin */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Contact the admin
            </Text>
            <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
              For problems with visits, reports, leave or your account.
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${ADMIN_SUPPORT_PHONE}`).catch(() => {})}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Phone size={16} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Call
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onOpenAdminChat?.("")}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: nurseTheme.colors.primary,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <MessageSquare size={16} color="#FFFFFF" />
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                  Message
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* In an emergency */}
          <View
            style={{
              backgroundColor: "#FEF2F2",
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: "#FECACA",
              padding: 16,
              flexDirection: "row",
              gap: 10,
            }}
          >
            <AlertTriangle size={18} color="#991B1B" style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 15, fontWeight: "800", color: "#991B1B" }}>
                In an emergency
              </Text>
              <Text style={{ fontSize: 13.5, color: "#7F1D1D", lineHeight: 19 }}>
                Contact the hospital or local emergency services immediately. This app is for non-urgent messages. VivoQuest does not diagnose conditions.
              </Text>
            </View>
          </View>

          {/* Privacy and your data */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 14,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Privacy and your data
            </Text>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <Shield size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Who sees patient data
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  Only the patient&apos;s assigned care team: doctor, nurse and admin. Family members see only what the patient shares.
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 10, borderTopWidth: 1, borderTopColor: nurseTheme.colors.line, paddingTop: 12 }}>
              <Calendar size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  When your access ends
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  A patient&apos;s reports leave your list 24 hours after all of the patient&apos;s visits are complete. A cover nurse&apos;s access ends 24 hours after the covered visit.
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 10, borderTopWidth: 1, borderTopColor: nurseTheme.colors.line, paddingTop: 12 }}>
              <Lock size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Your home address
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  Only you and the admin can see it.
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 10, borderTopWidth: 1, borderTopColor: nurseTheme.colors.line, paddingTop: 12 }}>
              <Phone size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Your work phone
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  Visible to nurses in your team, so they can call you about a cover request.
                </Text>
              </View>
            </View>
          </View>

          {/* Security */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 14,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Security
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Lock size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  App lock
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  Turn it on in Settings. Required after 1 minute in the background.
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 10, borderTopWidth: 1, borderTopColor: nurseTheme.colors.line, paddingTop: 12 }}>
              <Smartphone size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Lost your phone?
                </Text>
                <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, lineHeight: 18, marginTop: 2 }}>
                  Call the admin to sign you out on that phone.
                </Text>
              </View>
            </View>
          </View>

          {/* Report a problem */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              Report a problem
            </Text>
            <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
              Tell us what went wrong. You can add a screenshot.
            </Text>
            {problemStatus ? (
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.okText }}>
                {problemStatus}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={async () => {
                  const uri = await pickImageAsDataUrl("gallery");
                  if (uri) {
                    setProblemPhoto(uri);
                    setProblemModalOpen(true);
                  }
                }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Camera size={16} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Add photo
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setProblemModalOpen(true)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: nurseTheme.colors.lavender,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Write a note
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <Text style={{ textAlign: "center", fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 4 }}>
            VivoQuest Care Nurse app · {BUILD_LABEL}
          </Text>
        </ScrollView>

        <Modal
          visible={problemModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setProblemModalOpen(false)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(15, 23, 42, 0.45)",
              justifyContent: "flex-end",
            }}
          >
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 20,
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                Report a problem
              </Text>
              <TextInput
                value={problemNote}
                onChangeText={setProblemNote}
                placeholder="Describe what went wrong..."
                multiline
                style={{
                  minHeight: 100,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 12,
                  padding: 12,
                  textAlignVertical: "top",
                }}
              />
              {problemPhoto ? (
                <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.okText }}>
                  Screenshot attached ✓
                </Text>
              ) : null}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setProblemModalOpen(false)}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={sendingProblem}
                  onPress={handleSubmitProblem}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    backgroundColor: nurseTheme.colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>
                    {sendingProblem ? "Sending..." : "Send report"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // More Menu
  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifs}
        subtitle={getNurseStr(lang, "tabMore")}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      >
        <Text
          style={{
            fontSize: 26,
            fontFamily: getNurseFont(lang, "extrabold"),
            fontWeight: "800",
            color: nurseTheme.colors.ink,
            marginBottom: 14,
          }}
        >
          {getNurseStr(lang, "tabMore")}
        </Text>

        {/* Nurse Profile Card -> opens Profile */}
        <TouchableOpacity
          onPress={() => setSub("profile")}
          accessibilityLabel="Open Profile"
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 16,
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            marginBottom: 14,
            ...nurseTheme.shadow.card,
          }}
        >
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: nurseTheme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            {photoDataUrl ? (
              <Image source={{ uri: photoDataUrl }} style={{ width: 56, height: 56 }} />
            ) : (
              <Text style={{ fontSize: 18, fontWeight: "800", color: "#FFFFFF" }}>
                {getInitials(fullName || user.full_name)}
              </Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
              {fullName || user.full_name}
            </Text>
            <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
              {user.email}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
              <View
                style={{
                  backgroundColor: nurseTheme.colors.lavender,
                  paddingHorizontal: 10,
                  paddingVertical: 3,
                  borderRadius: 999,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  Care Nurse
                </Text>
              </View>
              {savedWorkPhone ? (
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.lavender,
                    paddingHorizontal: 10,
                    paddingVertical: 3,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.primary }}>
                    {savedWorkPhone}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <ChevronRight size={20} color={nurseTheme.colors.primary} />
        </TouchableOpacity>

        <IncomingCoverRequestsCard token={token} lang={lang} onOpenNurseChat={onOpenNurseChat} />

        {/* Menu rows: Settings, Leave and availability, Help, privacy and security */}
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            paddingHorizontal: 16,
            marginBottom: 14,
            ...nurseTheme.shadow.card,
          }}
        >
          <TouchableOpacity
            onPress={() => setSub("settings")}
            accessibilityLabel="Settings"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 14,
              minHeight: 60,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <SlidersHorizontal size={18} color={nurseTheme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                Settings
              </Text>
              <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 1 }}>
                Language, text size, app lock and notifications
              </Text>
            </View>
            <ChevronRight size={18} color={nurseTheme.colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setSub("leave")}
            accessibilityLabel={getNurseStr(lang, "leaveAndAvailability")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 14,
              minHeight: 60,
              borderTopWidth: 1,
              borderTopColor: nurseTheme.colors.line,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CalendarOff size={18} color={nurseTheme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                Leave and availability
              </Text>
              <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 1 }}>
                Plan leave and set your free times
              </Text>
            </View>
            <ChevronRight size={18} color={nurseTheme.colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setSub("privacy")}
            accessibilityLabel={getNurseStr(lang, "helpPrivacyMenu")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 14,
              minHeight: 60,
              borderTopWidth: 1,
              borderTopColor: nurseTheme.colors.line,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Shield size={18} color={nurseTheme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                Help, privacy and security
              </Text>
              <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 1 }}>
                Contact the admin, your data and safety
              </Text>
            </View>
            <ChevronRight size={18} color={nurseTheme.colors.primary} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={confirmSignOut}
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.control,
            borderWidth: 1.5,
            borderColor: "#FCA5A5",
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <LogOut size={18} color="#991B1B" />
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#991B1B" }}>
            {getNurseStr(lang, "signOut")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
