import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Mail,
  MapPin,
  Phone,
  Shield,
  User,
} from "lucide-react-native";
import {
  AuthUser,
  fetchPatientProfile,
  PatientProfile,
  updatePatientProfile,
  verifyPatientContact,
} from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { AppLang, getStr } from "../../i18n";
import { theme, useTextScale } from "../../theme";

const COLORS = {
  heroStart: "#3F1FA8",
  heroEnd: "#6D42E8",
  btnStart: "#7A4FF0",
  btnEnd: "#5B33D6",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  confirmedText: "#14693A",
  confirmedBg: "#E6F6EC",
  cardBg: "#FFFFFF",
  divider: "#EFEAF8",
  border: "#D8D2EC",
};

const FONT_FAMILY = Platform.select({
  web: "'Plus Jakarta Sans', 'Google Sans Flex', 'Google Sans', 'Roboto Flex', 'Segoe UI', Arial, sans-serif",
  default: theme.typography.fontFamily,
});

const CARD_SHADOW = {
  shadowColor: "#3F1FA8",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;

function getInitials(name: string): string {
  return (
    (name || "VQ")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "VQ"
  );
}

export default function PatientProfileScreen({
  token,
  user,
  lang = "en",
  topInset = 0,
  onBack,
}: {
  token: string;
  user: AuthUser;
  lang?: AppLang;
  topInset?: number;
  onBack: () => void;
}) {
  const { s } = useTextScale();
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [editing, setEditing] = useState(false);

  const [fullName, setFullName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState("");
  const [addrLine, setAddrLine] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrState, setAddrState] = useState("");
  const [addrPincode, setAddrPincode] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<"male" | "female" | "other">("female");
  const [ecName, setEcName] = useState("");
  const [ecPhone, setEcPhone] = useState("");

  const [verifyNotice, setVerifyNotice] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState("");
  const [toastMsg, setToastMsg] = useState("");

  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const [btnSize, setBtnSize] = useState({ width: 0, height: 0 });

  const syncFormFromProfile = useCallback(
    (p: PatientProfile) => {
      setFullName(p.full_name || user.full_name);
      setEmail(p.email || user.email);
      setPhone(p.phone || "");
      setAddrLine(p.address?.line || "");
      setAddrCity(p.address?.city || "");
      setAddrState(p.address?.state || "");
      setAddrPincode(p.address?.pincode || "");
      setDob(p.date_of_birth || "");
      const g = (p.gender || "").toLowerCase();
      setGender(g === "male" || g === "other" ? g : "female");
      setEcName(p.emergency_contact_name || "");
      setEcPhone(p.emergency_contact_phone || "");
    },
    [user.email, user.full_name]
  );

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const prof = await fetchPatientProfile(token);
        setProfile(prof);
        syncFormFromProfile(prof);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load profile");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [syncFormFromProfile, token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 2500);
  }

  async function handleSaveProfile() {
    if (savingProfile) return;
    const fn = fullName.trim();
    const em = email.trim();
    const ph = phone.trim();
    if (!fn) {
      setError("Full name is required.");
      return;
    }
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (ph && ph.length < 8) {
      setError("Please enter a valid phone number.");
      return;
    }

    setSavingProfile(true);
    setError("");
    setVerifyNotice("");
    try {
      const updated = await updatePatientProfile(token, {
        full_name: fn,
        email: em,
        phone: ph || undefined,
        address: {
          line: addrLine.trim(),
          city: addrCity.trim(),
          state: addrState.trim(),
          pincode: addrPincode.trim(),
        },
        date_of_birth: dob.trim() || undefined,
        gender,
        emergency_contact_name: ecName.trim(),
        emergency_contact_phone: ecPhone.trim(),
      });
      setProfile(updated);
      syncFormFromProfile(updated);
      setEditing(false);
      if (updated.verification && (updated.verification.email || updated.verification.phone)) {
        setVerifyNotice("We sent a verification. Your current email/phone stays active until you confirm.");
      } else {
        showToast(getStr(lang, "savedToast"));
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not update profile");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleVerifyOtp(type: "email" | "phone") {
    if (!otpInput.trim() || verifyingOtp) return;
    setVerifyingOtp(true);
    setError("");
    try {
      const updated = await verifyPatientContact(token, type, otpInput.trim());
      setProfile(updated);
      syncFormFromProfile(updated);
      setOtpInput("");
      setVerifyNotice("");
      showToast("Contact verified and updated.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not verify code");
    } finally {
      setVerifyingOtp(false);
    }
  }

  const pendingKeys = Object.keys(profile?.pending_changes || {});
  const displayName = profile?.full_name || user.full_name;
  const roleLabel = (profile?.role || user.role).toUpperCase();
  const addressDisplay =
    [profile?.address?.line, profile?.address?.city, profile?.address?.state, profile?.address?.pincode]
      .filter(Boolean)
      .join(", ") || "Not set";
  const dobGenderDisplay = [profile?.date_of_birth || "—", profile?.gender || "—"].join(" · ");
  const emergencyDisplay =
    [profile?.emergency_contact_name, profile?.emergency_contact_phone].filter(Boolean).join(" · ") || "Not set";

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.pageBg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Purple Gradient Hero + Top Profile Summary Card */}
        <View
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== heroSize.width || height !== heroSize.height) {
              setHeroSize({ width, height });
            }
          }}
          style={{
            borderBottomLeftRadius: 36,
            borderBottomRightRadius: 36,
            overflow: "hidden",
            paddingTop: topInset + 12,
            paddingBottom: 22,
            paddingHorizontal: 16,
            backgroundColor: COLORS.heroStart,
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg width={heroSize.width} height={heroSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
              <Defs>
                <LinearGradient id="profileHeroGrad" x1="0.15" y1="0" x2="0.85" y2="1">
                  <Stop offset="0" stopColor={COLORS.heroStart} />
                  <Stop offset="1" stopColor={COLORS.heroEnd} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#profileHeroGrad)" />
            </Svg>
          ) : null}

          {/* Header Row */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
              <TouchableOpacity
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: "rgba(255,255,255,0.16)",
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.18)",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.2} />
              </TouchableOpacity>
              <Text
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 22,
                  fontWeight: "800",
                  color: "#FFFFFF",
                  letterSpacing: -0.3,
                }}
              >
                {getStr(lang, "profileSection")}
              </Text>
            </View>

            {!editing ? (
              <TouchableOpacity
                onPress={() => setEditing(true)}
                accessibilityRole="button"
                accessibilityLabel={getStr(lang, "edit")}
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 18,
                  paddingHorizontal: 16,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 14, fontWeight: "700", color: COLORS.btnEnd }}>
                  {getStr(lang, "edit")}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Top White Card: Avatar, Full Name, Role Tag */}
          <View
            style={{
              marginTop: 16,
              backgroundColor: COLORS.cardBg,
              borderRadius: 26,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              ...CARD_SHADOW,
            }}
          >
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: COLORS.heroEnd,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 19, fontWeight: "800", color: "#FFFFFF" }}>
                {getInitials(displayName)}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "800", color: COLORS.text }}>
                {displayName}
              </Text>
              <View
                style={{
                  alignSelf: "flex-start",
                  backgroundColor: COLORS.confirmedBg,
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 3,
                }}
              >
                <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11, fontWeight: "700", color: COLORS.confirmedText }}>
                  {roleLabel}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Body */}
        <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
          {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
          {toastMsg ? (
            <View
              style={{
                backgroundColor: COLORS.confirmedBg,
                borderRadius: 16,
                padding: 12,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.confirmedText }}>
                {toastMsg}
              </Text>
            </View>
          ) : null}

          {verifyNotice ? (
            <View
              style={{
                backgroundColor: theme.colors.warningBg,
                borderColor: theme.colors.warningBorder,
                borderWidth: 1,
                borderRadius: 18,
                padding: 12,
                gap: 8,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "600", color: theme.colors.warningText }}>
                {verifyNotice}
              </Text>
              {pendingKeys.length > 0 ? (
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <TextInput
                    accessibilityLabel="Verification code"
                    value={otpInput}
                    onChangeText={setOtpInput}
                    placeholder="Enter 6-digit code"
                    keyboardType="number-pad"
                    style={{
                      flex: 1,
                      minHeight: 48,
                      backgroundColor: "#FFFFFF",
                      borderWidth: 1,
                      borderColor: COLORS.border,
                      borderRadius: 14,
                      paddingHorizontal: 12,
                      fontSize: s(15),
                    }}
                  />
                  <TouchableOpacity
                    accessibilityLabel="Confirm verification code"
                    disabled={verifyingOtp}
                    onPress={() => handleVerifyOtp(pendingKeys[0] === "phone" ? "phone" : "email")}
                    style={{
                      minHeight: 48,
                      paddingHorizontal: 16,
                      borderRadius: 14,
                      backgroundColor: COLORS.heroEnd,
                      justifyContent: "center",
                    }}
                  >
                    {verifyingOtp ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "700", color: "#FFFFFF" }}>
                        Confirm
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : null}

          {loading ? (
            <LoadingState count={4} />
          ) : (
            <>
              {/* Details Card */}
              <View
                style={{
                  backgroundColor: COLORS.cardBg,
                  borderRadius: 26,
                  padding: 16,
                  gap: editing ? 12 : 0,
                  ...CARD_SHADOW,
                }}
              >
                {editing ? (
                  <>
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Full Name
                    </Text>
                    <TextInput
                      accessibilityLabel="Full Name"
                      value={fullName}
                      onChangeText={setFullName}
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Email
                    </Text>
                    <TextInput
                      accessibilityLabel="Email"
                      value={email}
                      onChangeText={setEmail}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Phone
                    </Text>
                    <TextInput
                      accessibilityLabel="Phone"
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Address Line
                    </Text>
                    <TextInput
                      accessibilityLabel="Address Line"
                      value={addrLine}
                      onChangeText={setAddrLine}
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TextInput
                        accessibilityLabel="City"
                        value={addrCity}
                        onChangeText={setAddrCity}
                        placeholder="City"
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: COLORS.border,
                          borderRadius: 14,
                          paddingHorizontal: 12,
                          fontSize: s(15),
                          backgroundColor: "#FFFFFF",
                        }}
                      />
                      <TextInput
                        accessibilityLabel="State"
                        value={addrState}
                        onChangeText={setAddrState}
                        placeholder="State"
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: COLORS.border,
                          borderRadius: 14,
                          paddingHorizontal: 12,
                          fontSize: s(15),
                          backgroundColor: "#FFFFFF",
                        }}
                      />
                    </View>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TextInput
                        accessibilityLabel="Pincode"
                        value={addrPincode}
                        onChangeText={setAddrPincode}
                        placeholder="Pincode"
                        keyboardType="number-pad"
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: COLORS.border,
                          borderRadius: 14,
                          paddingHorizontal: 12,
                          fontSize: s(15),
                          backgroundColor: "#FFFFFF",
                        }}
                      />
                      <TextInput
                        accessibilityLabel="Date of Birth"
                        value={dob}
                        onChangeText={setDob}
                        placeholder="YYYY-MM-DD"
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: COLORS.border,
                          borderRadius: 14,
                          paddingHorizontal: 12,
                          fontSize: s(15),
                          backgroundColor: "#FFFFFF",
                        }}
                      />
                    </View>
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Gender
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {(["female", "male", "other"] as const).map((g) => (
                        <TouchableOpacity
                          key={g}
                          accessibilityLabel={`Gender ${g}`}
                          onPress={() => setGender(g)}
                          style={{
                            flex: 1,
                            minHeight: 48,
                            borderRadius: 14,
                            borderWidth: 1,
                            borderColor: gender === g ? COLORS.heroEnd : COLORS.border,
                            backgroundColor: gender === g ? COLORS.lightPurple : "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: FONT_FAMILY,
                              fontSize: s(15),
                              fontWeight: "700",
                              color: gender === g ? COLORS.btnEnd : COLORS.text,
                              textTransform: "capitalize",
                            }}
                          >
                            {g}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Emergency Contact Name
                    </Text>
                    <TextInput
                      accessibilityLabel="Emergency Contact Name"
                      value={ecName}
                      onChangeText={setEcName}
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />
                    <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(14), fontWeight: "700", color: COLORS.text }}>
                      Emergency Contact Phone
                    </Text>
                    <TextInput
                      accessibilityLabel="Emergency Contact Phone"
                      value={ecPhone}
                      onChangeText={setEcPhone}
                      keyboardType="phone-pad"
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        fontSize: s(15),
                        backgroundColor: "#FFFFFF",
                      }}
                    />

                    <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={getStr(lang, "cancel")}
                        disabled={savingProfile}
                        onPress={() => {
                          if (profile) syncFormFromProfile(profile);
                          setEditing(false);
                        }}
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderRadius: 24,
                          borderWidth: 1,
                          borderColor: COLORS.border,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "700", color: COLORS.text }}>
                          {getStr(lang, "cancel")}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={getStr(lang, "save")}
                        disabled={savingProfile}
                        onPress={handleSaveProfile}
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderRadius: 24,
                          backgroundColor: COLORS.heroEnd,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 8,
                          opacity: savingProfile ? 0.65 : 1,
                        }}
                      >
                        {savingProfile ? <ActivityIndicator color="#FFFFFF" /> : null}
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: s(15), fontWeight: "700", color: "#FFFFFF" }}>
                          {getStr(lang, "save")}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <>
                    {[
                      {
                        key: "name",
                        label: "Full Name",
                        value: displayName,
                        icon: <User size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                      {
                        key: "email",
                        label: "Email",
                        value: profile?.email || user.email,
                        pending: Boolean(profile?.pending_changes?.email),
                        icon: <Mail size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                      {
                        key: "phone",
                        label: "Phone",
                        value: profile?.phone || "Not set",
                        pending: Boolean(profile?.pending_changes?.phone),
                        icon: <Phone size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                      {
                        key: "address",
                        label: "Address",
                        value: addressDisplay,
                        icon: <MapPin size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                      {
                        key: "dob",
                        label: "Date of Birth & Gender",
                        value: dobGenderDisplay,
                        icon: <Calendar size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                      {
                        key: "ec",
                        label: "Emergency Contact",
                        value: emergencyDisplay,
                        icon: <AlertTriangle size={19} color={COLORS.btnEnd} strokeWidth={2} />,
                      },
                    ].map((row, idx) => (
                      <View
                        key={row.key}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                          paddingVertical: 12,
                          paddingTop: idx === 0 ? 4 : 12,
                          borderBottomWidth: 1,
                          borderBottomColor: COLORS.divider,
                        }}
                      >
                        <View
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 12,
                            backgroundColor: COLORS.lightPurple,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {row.icon}
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary }}>
                              {row.label}
                            </Text>
                            {row.pending ? (
                              <StatusBadge status="PENDING" labelOverride="Pending verification" lang={lang} />
                            ) : null}
                          </View>
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15, fontWeight: "700", color: COLORS.text, marginTop: 2 }}>
                            {row.value}
                          </Text>
                        </View>
                      </View>
                    ))}

                    {/* Role Row */}
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingTop: 12,
                        paddingBottom: 4,
                      }}
                    >
                      <View
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 12,
                          backgroundColor: COLORS.lightPurple,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Shield size={19} color={COLORS.btnEnd} strokeWidth={2} />
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary }}>
                          Role
                        </Text>
                        <View
                          style={{
                            alignSelf: "flex-start",
                            backgroundColor: COLORS.confirmedBg,
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 3,
                          }}
                        >
                          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11, fontWeight: "700", color: COLORS.confirmedText }}>
                            {roleLabel}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </>
                )}
              </View>

              {!editing ? (
                <TouchableOpacity
                  onLayout={(e) => {
                    const { width, height } = e.nativeEvent.layout;
                    if (width !== btnSize.width || height !== btnSize.height) {
                      setBtnSize({ width, height });
                    }
                  }}
                  onPress={() => setEditing(true)}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel="Edit profile"
                  style={{
                    minHeight: 50,
                    borderRadius: 25,
                    overflow: "hidden",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: COLORS.btnEnd,
                    ...CARD_SHADOW,
                  }}
                >
                  {btnSize.width > 0 && btnSize.height > 0 ? (
                    <Svg width={btnSize.width} height={btnSize.height} style={{ position: "absolute", top: 0, left: 0 }}>
                      <Defs>
                        <LinearGradient id="editProfileBtnGrad" x1="0" y1="0" x2="1" y2="1">
                          <Stop offset="0" stopColor={COLORS.btnStart} />
                          <Stop offset="1" stopColor={COLORS.btnEnd} />
                        </LinearGradient>
                      </Defs>
                      <Rect x={0} y={0} width={btnSize.width} height={btnSize.height} fill="url(#editProfileBtnGrad)" />
                    </Svg>
                  ) : null}
                  <Text style={{ fontFamily: FONT_FAMILY, fontSize: 15.5, fontWeight: "700", color: "#FFFFFF" }}>
                    Edit profile
                  </Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
