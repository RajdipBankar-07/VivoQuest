import React, { useEffect, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { CalendarOff, Globe, LogOut, ShieldCheck } from "lucide-react-native";
import { AuthUser, fetchNurseMe, NurseMeResponse } from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { AppLang, getNurseStr } from "../../i18n";
import { nurseTheme } from "../../theme";
import NurseLeaveScreen from "../nurse/NurseLeaveScreen";

export default function StaffProfileScreen({
  token,
  user,
  lang,
  onChangeLang,
  onLogout,
  onOpenNotifications,
  unreadNotifications = 0,
}: {
  token: string;
  user: AuthUser;
  lang: AppLang;
  onChangeLang: (l: AppLang) => void;
  onLogout: () => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
}) {
  const [me, setMe] = useState<NurseMeResponse | null>(null);
  const [showLeave, setShowLeave] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    fetchNurseMe(token)
      .then(setMe)
      .catch(() => {});
  }, [token]);

  if (showLeave) {
    return (
      <NurseLeaveScreen
        token={token}
        userId={user.id}
        lang={lang}
        onBack={() => setShowLeave(false)}
      />
    );
  }

  const idSt = (me?.id_verification_status || "UNVERIFIED").toUpperCase();
  const idLabel =
    idSt === "VERIFIED"
      ? getNurseStr(lang, "idStatusVerified")
      : idSt === "PENDING"
      ? getNurseStr(lang, "idStatusPending")
      : idSt === "REJECTED"
      ? getNurseStr(lang, "idStatusRejected")
      : getNurseStr(lang, "idStatusUnverified");
  const idBg =
    idSt === "VERIFIED"
      ? nurseTheme.colors.okBg
      : idSt === "REJECTED"
      ? nurseTheme.colors.badBg
      : nurseTheme.colors.warnBg;
  const idColor =
    idSt === "VERIFIED"
      ? nurseTheme.colors.okText
      : idSt === "REJECTED"
      ? nurseTheme.colors.badText
      : nurseTheme.colors.warnText;

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifications}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 30, gap: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: "800", color: nurseTheme.colors.ink }}>
          {getNurseStr(lang, "staffProfileTitle")}
        </Text>

        <View
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 22,
            padding: 16,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            gap: 8,
            ...nurseTheme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
            {user.full_name}
          </Text>
          <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>{user.email}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
            <View
              style={{
                backgroundColor: nurseTheme.colors.lavender,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "800", color: nurseTheme.colors.primary }}>
                {getNurseStr(lang, "staffTypeNonNursing")}
              </Text>
            </View>
            <View
              style={{
                backgroundColor: idBg,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
              }}
            >
              <ShieldCheck size={14} color={idColor} />
              <Text style={{ fontSize: 12, fontWeight: "800", color: idColor }}>
                {getNurseStr(lang, "idVerificationLabel")}: {idLabel}
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          onPress={() => setShowLeave(true)}
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 22,
            padding: 16,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            ...nurseTheme.shadow.card,
          }}
        >
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: nurseTheme.colors.lavender,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CalendarOff size={20} color={nurseTheme.colors.primary} />
          </View>
          <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink, flex: 1 }}>
            {getNurseStr(lang, "availabilityAndLeave")}
          </Text>
        </TouchableOpacity>

        <View
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 22,
            padding: 16,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            gap: 10,
            ...nurseTheme.shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Globe size={18} color={nurseTheme.colors.primary} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "languageLabel")}
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(
              [
                { code: "en", label: "English" },
                { code: "mr", label: "मराठी" },
                { code: "hi", label: "हिन्दी" },
              ] as const
            ).map((opt) => {
              const active = lang === opt.code;
              return (
                <TouchableOpacity
                  key={opt.code}
                  onPress={() => onChangeLang(opt.code)}
                  style={{
                    flex: 1,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: active ? nurseTheme.colors.primary : nurseTheme.colors.lavender,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "700",
                      color: active ? "#FFFFFF" : nurseTheme.colors.primary,
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <TouchableOpacity
          onPress={() => setConfirmLogout(true)}
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 18,
            minHeight: 52,
            borderWidth: 1.5,
            borderColor: nurseTheme.colors.badText,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            marginTop: 6,
          }}
        >
          <LogOut size={18} color={nurseTheme.colors.badText} />
          <Text style={{ fontSize: 15, fontWeight: "800", color: nurseTheme.colors.badText }}>
            {getNurseStr(lang, "signOutBtn")}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      <ConfirmDialog
        visible={confirmLogout}
        title={getNurseStr(lang, "signOutBtn")}
        message="Are you sure you want to sign out?"
        confirmLabel={getNurseStr(lang, "signOutBtn")}
        danger
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
      />
    </View>
  );
}
