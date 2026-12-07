import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { LogOut, Phone } from "lucide-react-native";
import { confirmNursePhoneConsent, patchNurseProfile } from "../../api";
import { VivoQuestLogo } from "../../components/VivoQuestLogo";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";

export function isValidIndianMobile(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || /[^0-9+\-\s()]/.test(cleaned)) return false;
  let digits = cleaned.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits);
}

export default function NurseWorkPhoneGateScreen({
  token,
  nurseName,
  lang = "en",
  onCompleted,
  onLogout,
}: {
  token: string;
  nurseName: string;
  lang?: AppLang;
  onCompleted: (savedPhone: string) => void;
  onLogout: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSave() {
    if (saving) return;
    if (!isValidIndianMobile(phone)) {
      setError(getNurseStr(lang, "workPhoneRequiredError"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await patchNurseProfile(token, { work_phone: phone.trim() });
      await confirmNursePhoneConsent(token);
      onCompleted(updated.work_phone || phone.trim());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : getNurseStr(lang, "workPhoneRequiredError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View style={{ alignItems: "center", marginBottom: 20 }}>
          <VivoQuestLogo size={40} showWordmark />
        </View>

        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 20,
            gap: 14,
            ...nurseTheme.shadow.card,
          }}
        >
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Phone size={24} color={nurseTheme.colors.primary} />
          </View>

          <Text
            style={{
              fontSize: 22,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
            }}
          >
            {getNurseStr(lang, "addWorkPhoneGateTitle")}
          </Text>

          <Text style={{ fontSize: 15, color: nurseTheme.colors.muted, lineHeight: 21 }}>
            {nurseName ? `${nurseName} · ` : ""}
            {getNurseStr(lang, "addWorkPhoneGateDesc")}
          </Text>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "workPhoneLabel")}{" "}
              <Text style={{ color: nurseTheme.colors.badText }}>*</Text>
            </Text>
            <TextInput
              value={phone}
              onChangeText={(v) => {
                setPhone(v);
                setError("");
              }}
              editable={!saving}
              keyboardType="phone-pad"
              placeholder={getNurseStr(lang, "workPhonePlaceholder")}
              placeholderTextColor={nurseTheme.colors.muted}
              accessibilityLabel={`${getNurseStr(lang, "workPhoneLabel")} required`}
              style={{
                minHeight: 50,
                borderWidth: 1.5,
                borderColor: error ? nurseTheme.colors.badText : nurseTheme.colors.line,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 14,
                fontSize: 16,
                color: nurseTheme.colors.ink,
                backgroundColor: nurseTheme.colors.background,
              }}
            />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "phoneTeamVisibilityNotice")}
            </Text>
          </View>

          {error ? (
            <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.badText }}>
              {error}
            </Text>
          ) : null}

          <TouchableOpacity
            disabled={saving}
            onPress={handleSave}
            accessibilityLabel={getNurseStr(lang, "saveAndContinueBtn")}
            style={{
              minHeight: 52,
              borderRadius: nurseTheme.radii.control,
              backgroundColor: nurseTheme.colors.primary,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: saving ? 0.65 : 1,
            }}
          >
            {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
              {getNurseStr(lang, "saveAndContinueBtn")}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          disabled={saving}
          onPress={onLogout}
          accessibilityLabel={getNurseStr(lang, "signOut")}
          style={{
            marginTop: 18,
            minHeight: 48,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <LogOut size={18} color={nurseTheme.colors.badText} />
          <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
            {getNurseStr(lang, "signOut")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
