import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, SafeAreaView, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from "@expo-google-fonts/manrope";
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_600SemiBold,
  NotoSansDevanagari_700Bold,
} from "@expo-google-fonts/noto-sans-devanagari";
import { useFonts } from "expo-font";
import * as LocalAuthentication from "expo-local-authentication";
import { StatusBar } from "expo-status-bar";
import { AuthUser, clearSession, createOrGetNurseThread, fetchFamilyMe, fetchHealthAlerts, fetchMessages, fetchNotifications, fetchNurseMe, fetchNurseThreads, fetchNurseVisits, fetchNurseWipeLocal, fetchPatientMe, fetchSupportThreads, fetchVisits, getPatientCareCase, loadSession, NursePatient, NurseVisit, PatientCareCaseState, setFamilyRevokedHandler, setUnauthorizedHandler, Visit } from "./src/api";
import { BottomNavigation, PatientTabKey } from "./src/components/BottomNavigation";
import { FamilyBottomNavigation, FamilyTabKey } from "./src/components/FamilyBottomNavigation";
import { NurseBottomNavigation, NurseTabKey } from "./src/components/NurseBottomNavigation";
import { StaffBottomNavigation, StaffTabKey } from "./src/components/StaffBottomNavigation";
import { API_BASE_URL } from "./src/config";
import {
  registerForStaffPushToken,
  subscribeToStaffPushNotifications,
  unregisterStaffPushToken,
} from "./src/notifications";
import LoginScreen from "./src/screens/LoginScreen";
import NotificationsScreen from "./src/screens/NotificationsScreen";
import ReportDetailScreen from "./src/screens/ReportDetailScreen";
import ReportsListScreen from "./src/screens/ReportsListScreen";
import TodayScreen from "./src/screens/TodayScreen";
import VisitDetailScreen from "./src/screens/VisitDetailScreen";
import VisitFormScreen from "./src/screens/VisitFormScreen";
import NurseMessagesScreen, { NurseChatLaunchTarget } from "./src/screens/nurse/NurseMessagesScreen";
import AskCoverNurseScreen from "./src/screens/nurse/AskCoverNurseScreen";
import NurseMoreScreen from "./src/screens/nurse/NurseMoreScreen";
import NursePatientOverviewScreen from "./src/screens/nurse/NursePatientOverviewScreen";
import NursePatientsScreen from "./src/screens/nurse/NursePatientsScreen";
import NurseReportsScreen from "./src/screens/nurse/NurseReportsScreen";
import NurseWorkPhoneGateScreen from "./src/screens/nurse/NurseWorkPhoneGateScreen";
import TodaysVisitsScreen from "./src/screens/nurse/TodaysVisitsScreen";
import StaffMyVisitsScreen from "./src/screens/staff/StaffMyVisitsScreen";
import StaffProfileScreen from "./src/screens/staff/StaffProfileScreen";
import StaffRequestsScreen from "./src/screens/staff/StaffRequestsScreen";
import { ErrorState, LoadingState } from "./src/components/States";
import { getNurseStr } from "./src/i18n";
import { getActiveNursePatientIds, wipeInactivePatientCaches } from "./src/utils/nurseAccess";
import FamilyChatScreen from "./src/screens/family/FamilyChatScreen";
import FamilyHomeScreen from "./src/screens/family/FamilyHomeScreen";
import FamilyMoreScreen from "./src/screens/family/FamilyMoreScreen";
import FamilyVisitsScreen from "./src/screens/family/FamilyVisitsScreen";
import PatientAlertsScreen from "./src/screens/patient/PatientAlertsScreen";
import PatientChargesScreen from "./src/screens/patient/PatientChargesScreen";
import PatientExtraCareScreen from "./src/screens/patient/PatientExtraCareScreen";
import PatientInsuranceAddPolicyScreen from "./src/screens/patient/PatientInsuranceAddPolicyScreen";
import PatientInsuranceClaimDetailScreen from "./src/screens/patient/PatientInsuranceClaimDetailScreen";
import PatientInsuranceClaimsScreen from "./src/screens/patient/PatientInsuranceClaimsScreen";
import PatientInsuranceCreateClaimScreen from "./src/screens/patient/PatientInsuranceCreateClaimScreen";
import PatientInsuranceDashboardScreen, { InsuranceRoute } from "./src/screens/patient/PatientInsuranceDashboardScreen";
import PatientInsuranceDocumentsScreen from "./src/screens/patient/PatientInsuranceDocumentsScreen";
import PatientInsurancePaymentsRefundsScreen from "./src/screens/patient/PatientInsurancePaymentsRefundsScreen";
import PatientInsurancePoliciesScreen from "./src/screens/patient/PatientInsurancePoliciesScreen";
import { cleanupInsuranceTempFiles } from "./src/screens/patient/insuranceShared";
import PatientFamilyScreen from "./src/screens/patient/PatientFamilyScreen";
import PatientFeelingScreen from "./src/screens/patient/PatientFeelingScreen";
import PatientLastVisitScreen from "./src/screens/patient/PatientLastVisitScreen";
import PatientMedicinesWeekScreen from "./src/screens/patient/PatientMedicinesWeekScreen";
import PatientMessagesScreen from "./src/screens/patient/PatientMessagesScreen";
import PatientMoreScreen, { MoreDestination } from "./src/screens/patient/PatientMoreScreen";
import PatientPlanScreen from "./src/screens/patient/PatientPlanScreen";
import PatientProfileScreen from "./src/screens/patient/PatientProfileScreen";
import PatientScheduleScreen from "./src/screens/patient/PatientScheduleScreen";
import PatientSettingsScreen from "./src/screens/patient/PatientSettingsScreen";
import PatientStoreScreen from "./src/screens/patient/PatientStoreScreen";
import PatientSupportScreen, { ChargeQuestionContext } from "./src/screens/patient/PatientSupportScreen";
import PatientTodayScreen from "./src/screens/patient/PatientTodayScreen";
import PatientVisitDetailScreen from "./src/screens/patient/PatientVisitDetailScreen";
import PatientVisitsScreen from "./src/screens/patient/PatientVisitsScreen";
import { AppLang } from "./src/i18n";
import {
  getStoredAppLock,
  getStoredLang,
  getStoredTextSize,
  saveStoredAppLock,
  saveStoredLang,
  saveStoredTextSize,
  TextSizeSetting,
} from "./src/storage/localState";
import { styles } from "./src/styles";
import { nurseTheme, theme, TextScaleContext } from "./src/theme";
import { BUILD_LABEL, logError, logInfo } from "./src/utils/logger";

type Screen =
  | "home"
  | "detail"
  | "form"
  | "notifications"
  | "patient_visits"
  | "patient_family"
  | "plan"
  | "reports"
  | "report_detail"
  | "support"
  | "store";

type PatientSubScreen =
  | null
  | "report_detail"
  | "visit_detail"
  | "last_visit"
  | "feeling"
  | "medicines_week"
  | "extra_care"
  | MoreDestination;

export default function App() {
  useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_600SemiBold,
    NotoSansDevanagari_700Bold,
  });

  const [ready, setReady] = useState(false);

  useEffect(() => {
    logInfo("App", "Started");
    const globalAny = globalThis as unknown as {
      ErrorUtils?: {
        getGlobalHandler?: () => (err: unknown, isFatal?: boolean) => void;
        setGlobalHandler?: (fn: (err: unknown, isFatal?: boolean) => void) => void;
      };
    };
    const prevHandler = globalAny.ErrorUtils?.getGlobalHandler?.();
    if (globalAny.ErrorUtils?.setGlobalHandler) {
      globalAny.ErrorUtils.setGlobalHandler((err: unknown, isFatal?: boolean) => {
        logError("Uncaught", isFatal ? "FATAL" : "NON_FATAL", err);
        prevHandler?.(err, isFatal);
      });
    }
  }, []);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [nurseTab, setNurseTab] = useState<NurseTabKey>("today");
  const [staffTab, setStaffTab] = useState<StaffTabKey>("requests");
  const [staffType, setStaffType] = useState<"nursing" | "non_nursing">("nursing");
  const [nurseSubScreen, setNurseSubScreen] = useState<null | "todays_visits" | "patient_overview" | "ask_cover" | "staff_requests">(null);
  const [askCoverVisit, setAskCoverVisit] = useState<NurseVisit | null>(null);
  const [pendingAdminChatPrefill, setPendingAdminChatPrefill] = useState<string | null>(null);
  const [selectedNursePatientId, setSelectedNursePatientId] = useState<number | null>(null);
  const [selectedNursePatient, setSelectedNursePatient] = useState<NursePatient | null>(null);
  const [nurseEditMode, setNurseEditMode] = useState(false);
  const [nurseSuppliesChecked, setNurseSuppliesChecked] = useState<string[]>([]);
  const [extraCareTab, setExtraCareTab] = useState<"request" | "requests">("request");
  const [insuranceRoute, setInsuranceRoute] = useState<InsuranceRoute>("dashboard");
  const [insuranceClaimId, setInsuranceClaimId] = useState<number | null>(null);
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);
  const [planPatientId, setPlanPatientId] = useState<number | null>(null);
  const [patientTab, setPatientTab] = useState<PatientTabKey>("home");
  const [familyTab, setFamilyTab] = useState<FamilyTabKey>("home");
  const [familyRefreshTick, setFamilyRefreshTick] = useState(0);
  const [familyMeta, setFamilyMeta] = useState<{
    patientId: number | null;
    patientName: string;
    canViewReports: boolean;
    canViewCarePlan: boolean;
  }>({ patientId: null, patientName: "", canViewReports: false, canViewCarePlan: false });
  const [patientSub, setPatientSub] = useState<PatientSubScreen>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [unreadPatientMsgs, setUnreadPatientMsgs] = useState(0);
  const [unreadPatientAlerts, setUnreadPatientAlerts] = useState(0);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [chargesVisitId, setChargesVisitId] = useState<number | null>(null);
  const [supportChargeCtx, setSupportChargeCtx] = useState<ChargeQuestionContext | null>(null);
  const [visitsRefreshTrigger, setVisitsRefreshTrigger] = useState(0);
  const [unreadNurseMsgs, setUnreadNurseMsgs] = useState(0);
  const [pendingNurseChatTarget, setPendingNurseChatTarget] = useState<NurseChatLaunchTarget | null>(null);
  const [pendingNursePatientChat, setPendingNursePatientChat] = useState<NursePatient | null>(null);
  const [nurseProfileComplete, setNurseProfileComplete] = useState<boolean | null>(null);
  const [nurseGateChecking, setNurseGateChecking] = useState(false);
  const [nurseGateError, setNurseGateError] = useState("");
  const [lang, setLang] = useState<AppLang>("en");
  const [textSize, setTextSize] = useState<TextSizeSetting>("default");
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [patientCareCase, setPatientCareCase] = useState<PatientCareCaseState | null>(null);
  const [revokedInfo, setRevokedInfo] = useState<{ email?: string; token?: string; message?: string } | null>(null);
  const backgroundAtRef = useRef<number | null>(null);

  useEffect(() => {
    getStoredLang().then((l) => {
      if (l) setLang(l);
    });
    getStoredTextSize().then(setTextSize);
    getStoredAppLock().then(setAppLockEnabled);
  }, []);

  useEffect(() => {
    if (!token || user?.role !== "patient") {
      setPatientCareCase(null);
      return;
    }
    getPatientCareCase(token).then(setPatientCareCase).catch(() => {});
  }, [token, user?.role]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background" || next === "inactive") {
        if (backgroundAtRef.current === null) backgroundAtRef.current = Date.now();
      } else if (next === "active") {
        const bgAt = backgroundAtRef.current;
        backgroundAtRef.current = null;
        if (appLockEnabled && bgAt && Date.now() - bgAt >= 60_000) {
          setLocked(true);
          LocalAuthentication.authenticateAsync({ promptMessage: "Unlock VivoQuest" })
            .then((res) => {
              if (res.success) setLocked(false);
            })
            .catch(() => setLocked(false));
        }
      }
    });
    return () => sub.remove();
  }, [appLockEnabled]);

  useEffect(() => {
    if (token && user?.role === "patient") {
      fetchPatientMe(token)
        .then((me) => setPlanPatientId(me.id))
        .catch(() => {});
    } else if (token && user?.role === "family") {
      fetchFamilyMe(token)
        .then((me) =>
          setFamilyMeta({
            patientId: me.patient_id,
            patientName: me.patient_name,
            canViewReports: Boolean(me.can_view_reports),
            canViewCarePlan: Boolean(me.can_view_care_plan ?? me.can_view_plan),
          })
        )
        .catch(() => {});
    }
  }, [token, user?.role, familyTab]);

  const checkNurseProfileGate = useCallback(async () => {
    if (!token || user?.role !== "nurse") {
      setNurseProfileComplete(null);
      setNurseGateError("");
      return;
    }
    const cacheKey = `vq_nurse_profile_complete_${user.id}`;
    const staffTypeCacheKey = `vq_staff_type_${user.id}`;
    setNurseGateChecking(true);
    setNurseGateError("");
    try {
      const me = await fetchNurseMe(token);
      const st = me.staff_type === "non_nursing" ? "non_nursing" : "nursing";
      setStaffType(st);
      setNurseProfileComplete(st === "non_nursing" ? true : Boolean(me.profile_complete));
      await AsyncStorage.setItem(cacheKey, me.profile_complete ? "1" : "0").catch(() => {});
      await AsyncStorage.setItem(staffTypeCacheKey, st).catch(() => {});
    } catch {
      const cachedSt = await AsyncStorage.getItem(staffTypeCacheKey).catch(() => null);
      if (cachedSt === "non_nursing") {
        setStaffType("non_nursing");
        setNurseProfileComplete(true);
      } else {
        const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
        if (cached === "1") {
          setNurseProfileComplete(true);
        } else {
          setNurseProfileComplete(null);
          setNurseGateError(getNurseStr(lang, "offlineGateNotice"));
        }
      }
    } finally {
      setNurseGateChecking(false);
    }
  }, [token, user?.role, user?.id, lang]);

  useEffect(() => {
    if (token && user?.role === "nurse") {
      checkNurseProfileGate();
      registerForStaffPushToken(token).catch(() => {});
    } else {
      setNurseProfileComplete(null);
      setNurseGateError("");
      setStaffType("nursing");
      if (token && (user?.role === "patient" || user?.role === "family")) {
        registerForStaffPushToken(token).catch(() => {});
      }
    }
  }, [token, user?.role, checkNurseProfileGate]);

  useEffect(() => {
    if (token && user?.role === "patient" && patientSub === null) {
      fetchNotifications(token)
        .then((list) => {
          const unread = list.filter((n) => !n.is_read).length;
          setUnreadNotifs(unread);
          if (list.some((n) => !n.is_read && (n.text || "").toLowerCase().includes("report"))) {
            setVisitsRefreshTrigger((c) => c + 1);
          }
        })
        .catch(() => {});
      fetchMessages(token)
        .then((res) => {
          const msgs = res.messages || [];
          setUnreadPatientMsgs(msgs.filter((m) => !m.is_mine && !m.is_read).length);
        })
        .catch(() => {});
      fetchHealthAlerts(token)
        .then((list) => setUnreadPatientAlerts(list.length))
        .catch(() => {});
      fetchSupportThreads(token)
        .then((list) => setUnreadSupportCount(list.reduce((acc, t) => acc + (t.unread_count || 0), 0)))
        .catch(() => {});
    }
    if (token && user?.role === "nurse") {
      fetchNotifications(token)
        .then((list) => setUnreadNotifs(list.filter((n) => !n.is_read).length))
        .catch(() => {});
      fetchNurseThreads(token)
        .then((list) => setUnreadNurseMsgs(list.reduce((acc, t) => acc + (t.unread_count || 0), 0)))
        .catch(() => {});
    }
    if (token && user?.role === "family") {
      fetchNotifications(token)
        .then((list) => setUnreadNotifs(list.filter((n) => !n.is_read).length))
        .catch(() => {});
    }
  }, [token, user?.role, patientSub, patientTab, nurseTab, familyTab, screen, familyRefreshTick]);

  useEffect(() => {
    if (!token || user?.role !== "family") return;
    return subscribeToStaffPushNotifications(() => {
      setFamilyRefreshTick((n) => n + 1);
    });
  }, [token, user?.role]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
      setSelectedVisit(null);
      setScreen("home");
    });

    setFamilyRevokedHandler((message) => {
      setUser((prevUser) => {
        setToken((prevToken) => {
          setRevokedInfo({
            email: prevUser?.email,
            token: prevToken || undefined,
            message,
          });
          return null;
        });
        return null;
      });
      clearSession().catch(() => {});
      setSelectedVisit(null);
      setScreen("home");
    });

    const extractInviteToken = (url: string | null | undefined) => {
      if (!url) return;
      const match = url.match(/[?&]token=([^&]+)/);
      if (match && match[1]) {
        const decoded = decodeURIComponent(match[1]);
        setPendingInviteToken(decoded);
        clearSession().catch(() => {});
        setToken(null);
        setUser(null);
      }
    };
    Linking.getInitialURL().then(extractInviteToken).catch(() => {});
    const linkSub = Linking.addEventListener("url", (ev) => extractInviteToken(ev.url));

    (async () => {
      try {
        const sess = await loadSession();
        if (sess) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            const res = await fetch(`${API_BASE_URL}/auth/me`, {
              headers: { Authorization: `Bearer ${sess.token}` },
              signal: controller.signal,
            });
            if (res.ok) {
              setToken(sess.token);
              setUser(sess.user);
            } else {
              if (res.status === 403 && sess.user?.role === "family") {
                setRevokedInfo({ email: sess.user.email, token: sess.token });
              }
              await clearSession();
            }
          } finally {
            clearTimeout(timer);
          }
        }
      } catch {
        // Network error or invalid token: fall back to login
      } finally {
        setReady(true);
      }
    })();

    return () => {
      linkSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!token || user?.role !== "nurse") return;
    Promise.all([
      fetchNurseVisits(token),
      fetchNurseWipeLocal(token).catch(() => ({ wipe_local: [] as number[] })),
    ])
      .then(([visits, wipeRes]) =>
        wipeInactivePatientCaches(getActiveNursePatientIds(visits), wipeRes.wipe_local)
      )
      .catch(() => {});
  }, [token, user?.role]);

  async function handleLogout() {
    if (token && (user?.role === "nurse" || user?.role === "patient" || user?.role === "family")) {
      await unregisterStaffPushToken(token).catch(() => {});
    }
    cleanupInsuranceTempFiles();
    await clearSession();
    setToken(null);
    setUser(null);
    setSelectedVisit(null);
    setNurseTab("today");
    setStaffTab("requests");
    setStaffType("nursing");
    setNurseSubScreen(null);
    setSelectedNursePatientId(null);
    setSelectedNursePatient(null);
    setScreen("home");
  }

  const safeTop = Platform.OS === "android" ? (RNStatusBar.currentHeight || 24) : 0;

  if (!ready) {
    return (
      <SafeAreaView style={[styles.screen, { justifyContent: "center", alignItems: "center", paddingTop: safeTop }]}>
        <Text style={styles.subtitle}>Loading...</Text>
      </SafeAreaView>
    );
  }

  if (!token || !user) {
    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        <LoginScreen
          pendingInviteToken={pendingInviteToken}
          onClearInviteToken={() => setPendingInviteToken(null)}
          revokedInfo={revokedInfo}
          onClearRevokedInfo={() => setRevokedInfo(null)}
          onSuccess={(t, u) => {
            setRevokedInfo(null);
            setPendingInviteToken(null);
            setToken(t);
            setUser(u);
            setNurseTab("today");
            setScreen("home");
          }}
        />
      </SafeAreaView>
    );
  }

  if (user.role === "admin" || user.role === "doctor") {
    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        <View style={[styles.container, { paddingTop: 60 }]}>
          <Text style={styles.title}>Please use the website</Text>
          <Text style={styles.subtitle}>
            The {user.role} dashboard is available on the VivoQuest website.
          </Text>
          <TouchableOpacity style={styles.buttonSecondary} onPress={handleLogout}>
            <Text style={styles.buttonSecondaryText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (user.role === "patient") {
    if (patientCareCase?.locked) {
      const payHref = patientCareCase.payment_url
        ? `${API_BASE_URL.replace(/\/$/, "")}${patientCareCase.payment_url}`
        : "";
      return (
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
          <StatusBar style="dark" />
            <View style={{ flex: 1, padding: 24, justifyContent: "center", alignItems: "center" }}>
              <Text style={{ fontSize: 22, fontWeight: "800", color: theme.colors.textPrimary, marginBottom: 18 }}>
                Welcome, {patientCareCase.patient_first_name || user.full_name.split(" ")[0]}
              </Text>
              <View
                style={{
                  width: "100%",
                  backgroundColor: "#FFFFFF",
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 24,
                  alignItems: "center",
                  marginBottom: 18,
                }}
              >
                <View
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 28,
                    backgroundColor: "#FFF4E0",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 14,
                  }}
                >
                  <Text style={{ fontSize: 24 }}>🔒</Text>
                </View>
                <Text style={{ fontSize: 18, fontWeight: "800", color: theme.colors.textPrimary, textAlign: "center" }}>
                  Your plan is waiting for payment
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, textAlign: "center", marginTop: 8, lineHeight: 19 }}>
                  Your visits and care plan appear here once payment is done and VivoQuest confirms it.
                </Text>
              </View>
              {payHref ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(payHref).catch(() => {})}
                  style={{
                    width: "100%",
                    backgroundColor: theme.colors.primary,
                    borderRadius: 14,
                    paddingVertical: 14,
                    alignItems: "center",
                    marginBottom: 10,
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 15 }}>Open payment link</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:+91${patientCareCase.support_phone || "9240299624"}`).catch(() => {})}
                style={{
                  width: "100%",
                  backgroundColor: "#FFFFFF",
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  paddingVertical: 14,
                  alignItems: "center",
                  marginBottom: 14,
                }}
              >
                <Text style={{ color: theme.colors.primary, fontWeight: "800", fontSize: 15 }}>Call VivoQuest</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: "row", gap: 20 }}>
                <TouchableOpacity onPress={() => getPatientCareCase(token).then(setPatientCareCase).catch(() => {})}>
                  <Text style={{ color: theme.colors.primary, fontWeight: "700", fontSize: 13 }}>Refresh</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleLogout}>
                  <Text style={{ color: theme.colors.textSecondary, fontWeight: "700", fontSize: 13 }}>Sign out</Text>
                </TouchableOpacity>
              </View>
            </View>
          </SafeAreaView>
      );
    }

    const selectPatientTab = (tab: PatientTabKey) => {
      setPatientSub(null);
      setPatientTab(tab);
    };

    const openReportFromPatient = (v: Visit) => {
      setSelectedVisit(v);
      setPatientSub("report_detail");
    };

    if (locked) {
      return (
        <SafeAreaView style={[styles.screen, { justifyContent: "center", alignItems: "center", padding: 24, paddingTop: safeTop }]}>
          <Text style={[styles.title, { marginBottom: 12 }]}>VivoQuest Locked</Text>
          <TouchableOpacity
            accessibilityLabel="Unlock VivoQuest"
            onPress={() => {
              LocalAuthentication.authenticateAsync({ promptMessage: "Unlock VivoQuest" })
                .then((res) => {
                  if (res.success) setLocked(false);
                })
                .catch(() => setLocked(false));
            }}
            style={{
              minHeight: 48,
              paddingHorizontal: 24,
              borderRadius: 12,
              backgroundColor: theme.colors.primary,
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700" }}>Unlock</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }

    return (
      <TextScaleContext.Provider value={textSize}>
      <SafeAreaView
        style={[
          styles.screen,
          {
            paddingTop: 0,
            backgroundColor: "#3F1FA8",
          },
        ]}
      >
        <StatusBar style="light" />
        <View style={{ flex: 1 }}>
          {patientSub === "report_detail" && selectedVisit ? (
            <ReportDetailScreen
              token={token}
              visitId={selectedVisit.id}
              patientName={user.full_name}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "visit_detail" && selectedVisit ? (
            <PatientVisitDetailScreen
              token={token}
              visit={selectedVisit}
              patientName={user.full_name}
              lang={lang}
              onBack={() => setPatientSub(null)}
              onUpdated={(v) => setSelectedVisit(v)}
              onOpenMessages={() => setPatientSub("messages")}
              onOpenVisitsReschedule={() => {
                setPatientSub(null);
                selectPatientTab("visits");
              }}
              onOpenVisitCharges={(vid) => {
                setChargesVisitId(vid);
                setPatientSub("charges");
              }}
              onViewReport={(v) => {
                setSelectedVisit(v);
                setPatientSub("report_detail");
              }}
            />
          ) : patientSub === "messages" ? (
            <PatientMessagesScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "alerts" ? (
            <PatientAlertsScreen
              token={token}
              patientName={user.full_name}
              onBack={() => setPatientSub(null)}
              onOpenPlan={() => {
                setPatientSub(null);
                selectPatientTab("plan");
              }}
              onOpenReport={(vid) => {
                setSelectedVisit({ id: vid } as Visit);
                setPatientSub("report_detail");
              }}
            />
          ) : patientSub === "notifications" ? (
            <NotificationsScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              onBack={() => setPatientSub(null)}
              onNavigateTab={(tab, visitId, visitDate) => {
                if (tab === "insurance") {
                  const navTarget = visitDate || "insurance_dashboard";
                  if (navTarget.startsWith("insurance_policies")) {
                    setInsuranceRoute("policies");
                  } else if (navTarget.startsWith("insurance_documents")) {
                    setInsuranceRoute("documents");
                  } else if (navTarget.startsWith("insurance_payments_refunds")) {
                    setInsuranceRoute("payments_refunds");
                  } else if (navTarget.startsWith("insurance_claim_detail") && visitId) {
                    setInsuranceClaimId(visitId);
                    setInsuranceRoute("claim_detail");
                  } else {
                    setInsuranceRoute("dashboard");
                  }
                  setPatientSub("insurance");
                } else if (tab === "extra_care") {
                  setExtraCareTab("requests");
                  setPatientSub("extra_care");
                } else if (tab === "reports") {
                  setPatientSub("reports");
                } else if (tab === "charges") {
                  if (visitId) {
                    setChargesVisitId(visitId);
                    setPatientSub("charges");
                  } else if (visitDate) {
                    fetchVisits(token)
                      .then((vs) => {
                        const match = vs.find((v) => v.visit_date === visitDate);
                        setChargesVisitId(match ? match.id : null);
                        setPatientSub("charges");
                      })
                      .catch(() => {
                        setChargesVisitId(null);
                        setPatientSub("charges");
                      });
                  } else {
                    setChargesVisitId(null);
                    setPatientSub("charges");
                  }
                } else if (tab === "visits" && visitId) {
                  setPatientSub(null);
                  fetchVisits(token)
                    .then((vs) => {
                      const match = vs.find((v) => v.id === visitId);
                      if (match) {
                        setSelectedVisit(match);
                        setPatientSub("visit_detail");
                      } else {
                        selectPatientTab("visits");
                      }
                    })
                    .catch(() => selectPatientTab("visits"));
                } else {
                  setPatientSub(null);
                  selectPatientTab(tab);
                }
              }}
            />
          ) : patientSub === "reports" ? (
            <ReportsListScreen
              token={token}
              patientName={user.full_name}
              isPatient
              lang={lang}
              onBack={() => setPatientSub(null)}
              onSelectVisit={openReportFromPatient}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          ) : patientSub === "charges" ? (
            <PatientChargesScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              visitId={chargesVisitId}
              onBack={() => {
                setChargesVisitId(null);
                setPatientSub(null);
              }}
              onAskAboutCharge={(ctx) => {
                setSupportChargeCtx(ctx);
                setPatientSub("support");
              }}
              onOpenNotifications={() => setPatientSub("notifications")}
            />
          ) : patientSub === "support" ? (
            <PatientSupportScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              initialChargeContext={supportChargeCtx}
              onClearChargeContext={() => setSupportChargeCtx(null)}
              onUnreadChange={setUnreadSupportCount}
              onBack={() => setPatientSub(null)}
              onOpenNotifications={() => setPatientSub("notifications")}
            />
          ) : patientSub === "schedule" ? (
            <PatientScheduleScreen
              token={token}
              patientName={user.full_name}
              onBack={() => setPatientSub(null)}
              onSelectReport={openReportFromPatient}
            />
          ) : patientSub === "family" ? (
            <PatientFamilyScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              onOpenNotifications={() => setPatientSub("notifications")}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "store" ? (
            <PatientStoreScreen
              token={token}
              patientName={user.full_name}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "profile" ? (
            <PatientProfileScreen
              token={token}
              user={user}
              lang={lang}
              topInset={safeTop}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "settings" ? (
            <PatientSettingsScreen
              token={token}
              user={user}
              lang={lang}
              topInset={safeTop}
              onChangeLang={(l) => {
                setLang(l);
                saveStoredLang(l);
              }}
              textSize={textSize}
              onChangeTextSize={(sz) => {
                setTextSize(sz);
                saveStoredTextSize(sz);
              }}
              appLockEnabled={appLockEnabled}
              onChangeAppLock={(enabled) => {
                setAppLockEnabled(enabled);
                saveStoredAppLock(enabled);
              }}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "last_visit" ? (
            <PatientLastVisitScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              onBack={() => setPatientSub(null)}
              onViewFullReport={openReportFromPatient}
            />
          ) : patientSub === "feeling" ? (
            <PatientFeelingScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              onBack={() => setPatientSub(null)}
              onOpenMessages={() => setPatientSub("messages")}
            />
          ) : patientSub === "medicines_week" ? (
            <PatientMedicinesWeekScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "extra_care" ? (
            <PatientExtraCareScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              initialTab={extraCareTab}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "insurance" ? (
            insuranceRoute === "policies" ? (
              <PatientInsurancePoliciesScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
                onAddPolicy={() => setInsuranceRoute("add_policy")}
              />
            ) : insuranceRoute === "add_policy" ? (
              <PatientInsuranceAddPolicyScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
                onCompleted={() => setInsuranceRoute("policies")}
              />
            ) : insuranceRoute === "documents" ? (
              <PatientInsuranceDocumentsScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
              />
            ) : insuranceRoute === "claims" ? (
              <PatientInsuranceClaimsScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
                onSelectClaim={(cid) => {
                  setInsuranceClaimId(cid);
                  setInsuranceRoute("claim_detail");
                }}
                onCreateClaim={() => setInsuranceRoute("create_claim")}
              />
            ) : insuranceRoute === "create_claim" ? (
              <PatientInsuranceCreateClaimScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
                onCreated={(cid) => {
                  setInsuranceClaimId(cid);
                  setInsuranceRoute("claim_detail");
                }}
              />
            ) : insuranceRoute === "claim_detail" && insuranceClaimId ? (
              <PatientInsuranceClaimDetailScreen
                token={token}
                claimId={insuranceClaimId}
                lang={lang}
                onBack={() => setInsuranceRoute("claims")}
              />
            ) : insuranceRoute === "payments_refunds" ? (
              <PatientInsurancePaymentsRefundsScreen
                token={token}
                lang={lang}
                onBack={() => setInsuranceRoute("dashboard")}
              />
            ) : (
              <PatientInsuranceDashboardScreen
                token={token}
                lang={lang}
                onBack={() => setPatientSub(null)}
                onNavigate={(route, cid) => {
                  if (cid) setInsuranceClaimId(cid);
                  setInsuranceRoute(route);
                }}
                onOpenSupport={() => setPatientSub("support")}
              />
            )
          ) : patientTab === "home" ? (
            <PatientTodayScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              careCase={patientCareCase}
              onOpenVisits={() => selectPatientTab("visits")}
              onSelectVisit={(v) => {
                setSelectedVisit(v);
                setPatientSub("visit_detail");
              }}
              onOpenReports={() => setPatientSub("reports")}
              onSelectReport={openReportFromPatient}
              onOpenPlan={() => selectPatientTab("plan")}
              onOpenAlerts={() => setPatientSub("alerts")}
              onOpenMessages={() => setPatientSub("messages")}
              onOpenFamily={() => setPatientSub("family")}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
              onOpenStore={() => setPatientSub("store")}
              onOpenSupport={() => setPatientSub("support")}
              onOpenLastVisit={() => setPatientSub("last_visit")}
              onOpenFeeling={() => setPatientSub("feeling")}
              onOpenWeekMeds={() => setPatientSub("medicines_week")}
              onOpenExtraCare={() => {
                setExtraCareTab("request");
                setPatientSub("extra_care");
              }}
              onOpenInsuranceAssist={() => {
                setInsuranceRoute("dashboard");
                setPatientSub("insurance");
              }}
              unreadMessagesCount={unreadPatientMsgs}
              unreadAlertsCount={unreadPatientAlerts}
              unreadSupportCount={unreadSupportCount}
            />
          ) : patientTab === "visits" ? (
            <PatientVisitsScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              topInset={safeTop}
              refreshTrigger={visitsRefreshTrigger}
              unreadCount={unreadNotifs}
              unreadMessagesCount={unreadPatientMsgs}
              unreadAlertsCount={unreadPatientAlerts}
              unreadSupportCount={unreadSupportCount}
              onSelectVisit={(v) => {
                setSelectedVisit(v);
                setPatientSub("visit_detail");
              }}
              onSelectReport={openReportFromPatient}
              onOpenVisitCharges={(vid) => {
                setChargesVisitId(vid);
                setPatientSub("charges");
              }}
              onOpenReports={() => setPatientSub("reports")}
              onOpenStore={() => setPatientSub("store")}
              onOpenMessages={() => setPatientSub("messages")}
              onOpenAlerts={() => setPatientSub("alerts")}
              onOpenSupport={() => setPatientSub("support")}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          ) : patientTab === "plan" ? (
            planPatientId ? (
              <PatientPlanScreen
                token={token}
                patientId={planPatientId}
                patientName={user.full_name}
                lang={lang}
                topInset={safeTop}
                onOpenNotifications={() => setPatientSub("notifications")}
                onOpenSettings={() => setPatientSub("settings")}
                onSelectReport={openReportFromPatient}
                onOpenAlerts={() => setPatientSub("alerts")}
              />
            ) : (
              <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
                <Text style={styles.subtitle}>Loading your care plan...</Text>
              </View>
            )
          ) : (
            <PatientMoreScreen
              token={token}
              patientName={user.full_name}
              patientPhone={user.phone}
              lang={lang}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              unreadMessagesCount={unreadPatientMsgs}
              unreadAlertsCount={unreadPatientAlerts}
              unreadSupportCount={unreadSupportCount}
              onNavigate={(dest) => {
                if (dest === "charges") setChargesVisitId(null);
                if (dest === "insurance") setInsuranceRoute("dashboard");
                setPatientSub(dest);
              }}
              onOpenStore={() => setPatientSub("store")}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
              onLogout={handleLogout}
            />
          )}
        </View>
        <BottomNavigation activeTab={patientTab} onSelectTab={selectPatientTab} />
      </SafeAreaView>
      </TextScaleContext.Provider>
    );
  }

  if (user.role === "family") {
    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="light" />
        <View style={{ flex: 1 }}>
          {screen === "notifications" ? (
            <NotificationsScreen
              token={token}
              patientName={familyMeta.patientName || "Family"}
              onBack={() => {
                setScreen("home");
                setFamilyRefreshTick((n) => n + 1);
              }}
              onNavigateTab={(tab, visitId) => {
                if (tab === "reports") {
                  if (visitId) {
                    setSelectedVisit({ id: visitId } as Visit);
                    setScreen("report_detail");
                  } else {
                    setScreen("reports");
                  }
                } else if (tab === "visits") {
                  setScreen("home");
                  setFamilyTab("visits");
                } else if (tab === "plan" && familyMeta.patientId) {
                  setPlanPatientId(familyMeta.patientId);
                  setScreen("plan");
                } else {
                  setScreen("home");
                }
              }}
            />
          ) : screen === "store" ? (
            <PatientStoreScreen
              token={token}
              patientName={familyMeta.patientName || "Family"}
              onBack={() => setScreen("home")}
            />
          ) : screen === "support" ? (
            <PatientSupportScreen
              token={token}
              patientName={familyMeta.patientName || "Family"}
              lang={lang}
              onBack={() => setScreen("home")}
              onOpenNotifications={() => setScreen("notifications")}
            />
          ) : screen === "plan" && planPatientId ? (
            <PatientPlanScreen
              token={token}
              patientId={planPatientId}
              patientName={familyMeta.patientName}
              topInset={safeTop}
              readOnlyChecklist
              onBack={() => setScreen("home")}
            />
          ) : screen === "reports" ? (
            <ReportsListScreen
              token={token}
              onSelectVisit={(v) => {
                setSelectedVisit(v);
                setScreen("report_detail");
              }}
              onBack={() => setScreen("home")}
            />
          ) : screen === "report_detail" && selectedVisit ? (
            <ReportDetailScreen
              token={token}
              visitId={selectedVisit.id}
              onBack={() => setScreen(familyTab === "visits" ? "home" : "home")}
            />
          ) : familyTab === "home" ? (
            <FamilyHomeScreen
              token={token}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              refreshTick={familyRefreshTick}
              onUnreadCountChange={setUnreadNotifs}
              onOpenVisits={() => setFamilyTab("visits")}
              onOpenChat={() => setFamilyTab("chat")}
              onOpenNotifications={() => setScreen("notifications")}
              onOpenStore={() => setScreen("store")}
              onOpenAdminChat={() => setScreen("support")}
              onSelectReport={(visitId) => {
                setSelectedVisit({ id: visitId } as Visit);
                setScreen("report_detail");
              }}
              onLogout={handleLogout}
            />
          ) : familyTab === "visits" ? (
            <FamilyVisitsScreen
              token={token}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onOpenStore={() => setScreen("store")}
              onOpenAdminChat={() => setScreen("support")}
              onLogout={handleLogout}
              onSelectReport={(v) => {
                setSelectedVisit(v);
                setScreen("report_detail");
              }}
            />
          ) : familyTab === "chat" ? (
            <FamilyChatScreen
              token={token}
              myUserId={user.id}
              patientName={familyMeta.patientName}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onOpenStore={() => setScreen("store")}
              onOpenAdminChat={() => setScreen("support")}
              onLogout={handleLogout}
            />
          ) : (
            <FamilyMoreScreen
              token={token}
              myName={user.full_name}
              patientId={familyMeta.patientId}
              patientName={familyMeta.patientName}
              canViewReports={familyMeta.canViewReports}
              canViewCarePlan={familyMeta.canViewCarePlan}
              topInset={safeTop}
              unreadCount={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onOpenStore={() => setScreen("store")}
              onOpenAdminChat={() => setScreen("support")}
              onOpenReports={() => setScreen("reports")}
              onOpenPlan={(pid) => {
                setPlanPatientId(pid);
                setScreen("plan");
              }}
              onLogout={handleLogout}
            />
          )}
        </View>
        {screen === "home" ? (
          <FamilyBottomNavigation
            activeTab={familyTab}
            onSelectTab={(tab) => {
              setScreen("home");
              setFamilyTab(tab);
            }}
          />
        ) : null}
      </SafeAreaView>
    );
  }

  async function handleOpenNurseChat(
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) {
    if (!token) return;
    const th = await createOrGetNurseThread(token, {
      other_nurse_id: otherNurseId,
      cover_request_id: coverRequestId ?? null,
      visit_id: visitId ?? null,
    });
    setPendingNurseChatTarget({
      threadId: th.id,
      otherNurseName: otherNurseName ?? null,
      visitDate: visitDate ?? null,
    });
    setNurseTab("msgs");
    setNurseSubScreen(null);
    setScreen("home");
  }

  // Nurse role
  if (nurseGateChecking && nurseProfileComplete === null) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: nurseTheme.colors.background, paddingTop: safeTop, padding: 20 }]}>
        <StatusBar style="dark" />
        <LoadingState count={3} />
      </SafeAreaView>
    );
  }

  if (nurseGateError && nurseProfileComplete === null) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: nurseTheme.colors.background, paddingTop: safeTop, padding: 20, justifyContent: "center" }]}>
        <StatusBar style="dark" />
        <ErrorState message={nurseGateError} onRetry={checkNurseProfileGate} />
        <TouchableOpacity
          onPress={handleLogout}
          accessibilityLabel={getNurseStr(lang, "signOut")}
          style={{
            marginTop: 16,
            minHeight: 48,
            borderRadius: nurseTheme.radii.control,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            backgroundColor: nurseTheme.colors.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
            {getNurseStr(lang, "signOut")}
          </Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (nurseProfileComplete === false) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: nurseTheme.colors.background, paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        <NurseWorkPhoneGateScreen
          token={token}
          nurseName={user.full_name}
          lang={lang}
          onCompleted={() => {
            setNurseProfileComplete(true);
            AsyncStorage.setItem(`vq_nurse_profile_complete_${user.id}`, "1").catch(() => {});
          }}
          onLogout={handleLogout}
        />
      </SafeAreaView>
    );
  }

  if (staffType === "non_nursing") {
    return (
      <SafeAreaView
        style={[
          styles.screen,
          {
            backgroundColor: screen === "home" ? "#3F1FA8" : nurseTheme.colors.background,
            paddingTop: screen === "home" ? 0 : safeTop,
          },
        ]}
      >
        <StatusBar style={screen === "home" ? "light" : "dark"} />
        <View style={{ flex: 1 }}>
          {screen === "notifications" && (
            <NotificationsScreen
              token={token}
              isNurse
              lang={lang}
              onBack={() => setScreen("home")}
            />
          )}
          {screen === "home" && staffTab === "requests" && (
            <StaffRequestsScreen
              token={token}
              lang={lang}
              isFocused={screen === "home" && staffTab === "requests"}
              unreadNotifications={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onAccepted={() => {
                setStaffTab("visits");
              }}
            />
          )}
          {screen === "home" && staffTab === "visits" && (
            <StaffMyVisitsScreen
              token={token}
              lang={lang}
              unreadNotifications={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onMessagePatient={(pid, pname) => {
                setPendingNursePatientChat({ id: pid, name: pname } as NursePatient);
                setStaffTab("msgs");
              }}
            />
          )}
          {screen === "home" && staffTab === "msgs" && (
            <NurseMessagesScreen
              token={token}
              lang={lang}
              initialPatient={pendingNursePatientChat}
              onClearInitialPatient={() => setPendingNursePatientChat(null)}
              unreadNotifs={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
              onUnreadNurseCountChange={setUnreadNurseMsgs}
            />
          )}
          {screen === "home" && staffTab === "profile" && (
            <StaffProfileScreen
              token={token}
              user={user}
              lang={lang}
              onChangeLang={(l) => {
                setLang(l);
                saveStoredLang(l).catch(() => {});
              }}
              onLogout={handleLogout}
              unreadNotifications={unreadNotifs}
              onOpenNotifications={() => setScreen("notifications")}
            />
          )}
        </View>
        {screen === "home" ? (
          <StaffBottomNavigation
            activeTab={staffTab}
            onSelectTab={(tab) => {
              setStaffTab(tab);
              setScreen("home");
            }}
            lang={lang}
            badges={unreadNurseMsgs > 0 ? { msgs: unreadNurseMsgs } : undefined}
          />
        ) : null}
      </SafeAreaView>
    );
  }

  const showNurseBottomNav = screen === "home";
  const isNurseTab =
    screen === "home" &&
    (nurseSubScreen === null || nurseSubScreen === "patient_overview" || nurseSubScreen === "ask_cover");

  function openNursePatientOverview(patientId: number, patientObj?: NursePatient | null) {
    setSelectedNursePatientId(patientId);
    setSelectedNursePatient(patientObj || null);
    setNurseSubScreen("patient_overview");
    setScreen("home");
  }

  return (
    <SafeAreaView
      style={[
        styles.screen,
        {
          backgroundColor: isNurseTab ? "#3F1FA8" : nurseTheme.colors.background,
          paddingTop: isNurseTab ? 0 : safeTop,
        },
      ]}
    >
      <StatusBar style={isNurseTab ? "light" : "dark"} />
      <View style={{ flex: 1 }}>
        {screen === "home" && nurseSubScreen === "staff_requests" && (
          <StaffRequestsScreen
            token={token}
            lang={lang}
            isFocused={screen === "home" && nurseSubScreen === "staff_requests"}
            unreadNotifications={unreadNotifs}
            onOpenNotifications={() => setScreen("notifications")}
            onBack={() => setNurseSubScreen(null)}
            onAccepted={() => {
              setNurseSubScreen(null);
              setNurseTab("today");
            }}
          />
        )}
        {screen === "home" && nurseSubScreen === "ask_cover" && (
          <AskCoverNurseScreen
            token={token}
            lang={lang}
            initialVisit={askCoverVisit}
            onBack={() => {
              setNurseSubScreen(null);
              setAskCoverVisit(null);
            }}
            onSent={() => {
              setNurseSubScreen(null);
              setAskCoverVisit(null);
              setNurseTab("msgs");
            }}
            onOpenNurseChat={handleOpenNurseChat}
            onOpenAdminChat={(prefill) => {
              setPendingAdminChatPrefill(prefill);
              setNurseSubScreen(null);
              setAskCoverVisit(null);
              setNurseTab("msgs");
              setScreen("home");
            }}
          />
        )}
        {screen === "home" && nurseSubScreen === "todays_visits" && (
          <TodaysVisitsScreen
            token={token}
            lang={lang}
            onBack={() => setNurseSubScreen(null)}
            onSelectVisit={(v) => {
              setSelectedVisit(v);
              setScreen("detail");
            }}
            onOpenPatientOverview={(pid) => openNursePatientOverview(pid)}
          />
        )}
        {screen === "home" && nurseSubScreen === "patient_overview" && selectedNursePatientId !== null && (
          <NursePatientOverviewScreen
            token={token}
            patientId={selectedNursePatientId}
            initialPatient={selectedNursePatient}
            lang={lang}
            onBack={() => {
              setNurseSubScreen(null);
              setSelectedNursePatient(null);
            }}
            onSelectVisit={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(false);
              setScreen("detail");
            }}
            onStartVisit={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(false);
              setScreen("detail");
            }}
            onViewReport={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
          />
        )}
        {screen === "home" && nurseSubScreen === null && nurseTab === "today" && (
          <TodayScreen
            token={token}
            nurseName={user.full_name}
            lang={lang}
            unreadNotifs={unreadNotifs}
            onSelectVisit={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(false);
              setScreen("detail");
            }}
            onStartReport={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(false);
              setNurseSuppliesChecked([]);
              setScreen("form");
            }}
            onOpenPatientOverview={(pid) => openNursePatientOverview(pid)}
            onSeeAllVisits={() => setNurseSubScreen("todays_visits")}
            onOpenReports={() => setNurseTab("reports")}
            onOpenRequests={() => setNurseSubScreen("staff_requests")}
            onOpenNotifications={() => setScreen("notifications")}
            onOpenNurseChat={handleOpenNurseChat}
            onOpenPatientChat={(job) => {
              if (job.patient_id) {
                setPendingNursePatientChat({
                  id: job.patient_id,
                  name: job.patient_name || `Patient #${job.patient_id}`,
                  address: job.patient_address || job.area,
                  phone: job.patient_phone || "",
                  age: null,
                  sex: "",
                  templates: [],
                } as unknown as NursePatient);
              }
              setNurseTab("msgs");
            }}
          />
        )}
        {screen === "home" && nurseSubScreen === null && nurseTab === "patients" && (
          <NursePatientsScreen
            token={token}
            lang={lang}
            unreadNotifs={unreadNotifs}
            onSelectPatient={(p) => openNursePatientOverview(p.id, p)}
            onMessagePatient={(p) => {
              setPendingNursePatientChat(p);
              setNurseTab("msgs");
              setNurseSubScreen(null);
              setScreen("home");
            }}
            onViewReport={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
            onOpenNotifications={() => setScreen("notifications")}
          />
        )}
        {screen === "home" && nurseSubScreen === null && nurseTab === "reports" && (
          <NurseReportsScreen
            token={token}
            lang={lang}
            unreadNotifs={unreadNotifs}
            onOpenForm={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(false);
              setNurseSuppliesChecked([]);
              setScreen("form");
            }}
            onViewReport={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
            onEditReport={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(true);
              setScreen("form");
            }}
            onOpenNotifications={() => setScreen("notifications")}
          />
        )}
        {screen === "home" && nurseSubScreen === null && nurseTab === "msgs" && (
          <NurseMessagesScreen
            token={token}
            lang={lang}
            unreadNotifs={unreadNotifs}
            currentUserId={user.id}
            initialPatient={pendingNursePatientChat}
            onClearInitialPatient={() => setPendingNursePatientChat(null)}
            initialNurseThread={pendingNurseChatTarget}
            onClearInitialNurseThread={() => setPendingNurseChatTarget(null)}
            initialAdminChatPrefill={pendingAdminChatPrefill}
            onClearInitialAdminChatPrefill={() => setPendingAdminChatPrefill(null)}
            onUnreadNurseCountChange={setUnreadNurseMsgs}
            onOpenNotifications={() => setScreen("notifications")}
            onFindCoverNurse={() => {
              setAskCoverVisit(null);
              setNurseSubScreen("ask_cover");
              setScreen("home");
            }}
          />
        )}
        {screen === "home" && nurseSubScreen === null && nurseTab === "more" && (
          <NurseMoreScreen
            token={token}
            user={user}
            lang={lang}
            unreadNotifs={unreadNotifs}
            textSize={textSize}
            appLockEnabled={appLockEnabled}
            onChangeLang={(l) => {
              setLang(l);
              saveStoredLang(l).catch(() => {});
            }}
            onChangeTextSize={(s) => {
              setTextSize(s);
              saveStoredTextSize(s).catch(() => {});
            }}
            onToggleAppLock={(enabled) => {
              setAppLockEnabled(enabled);
              saveStoredAppLock(enabled).catch(() => {});
            }}
            onOpenPatientsTab={() => {
              setNurseTab("patients");
              setNurseSubScreen(null);
            }}
            onOpenNurseChat={handleOpenNurseChat}
            onOpenAdminChat={(prefill) => {
              setPendingAdminChatPrefill(prefill ?? "");
              setNurseSubScreen(null);
              setNurseTab("msgs");
              setScreen("home");
            }}
            onProfileUpdated={() => {
              setNurseProfileComplete(true);
              AsyncStorage.setItem(`vq_nurse_profile_complete_${user.id}`, "1").catch(() => {});
            }}
            onOpenNotifications={() => setScreen("notifications")}
            onLogout={handleLogout}
          />
        )}
        {screen === "notifications" && (
          <NotificationsScreen
            token={token}
            isNurse
            lang={lang}
            onBack={() => {
              setScreen("home");
              fetchNotifications(token)
                .then((list) => setUnreadNotifs(list.filter((n) => !n.is_read).length))
                .catch(() => {});
            }}
          />
        )}
        {screen === "detail" && selectedVisit && (
          <VisitDetailScreen
            token={token}
            visit={selectedVisit}
            lang={lang}
            onUpdated={(v) => setSelectedVisit(v)}
            onStartForm={(supplies) => {
              setNurseEditMode(false);
              setNurseSuppliesChecked(supplies || []);
              setScreen("form");
            }}
            onViewReport={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
            onEditReport={(v) => {
              setSelectedVisit(v);
              setNurseEditMode(true);
              setScreen("form");
            }}
            onTransferredAway={() => {
              fetchNurseVisits(token)
                .then((visits) => wipeInactivePatientCaches(getActiveNursePatientIds(visits)))
                .catch(() => {});
              setSelectedVisit(null);
              setScreen("home");
            }}
            onOpenNurseChat={handleOpenNurseChat}
            onFindAnotherNurse={(v) => {
              setAskCoverVisit(v);
              setNurseSubScreen("ask_cover");
              setScreen("home");
            }}
            onBack={() => setScreen("home")}
          />
        )}
        {screen === "report_detail" && selectedVisit && (
          <ReportDetailScreen
            token={token}
            visitId={selectedVisit.id}
            patientName={selectedVisit.patient_name}
            onBack={() => setScreen("detail")}
          />
        )}
        {screen === "form" && selectedVisit && (
          <VisitFormScreen
            token={token}
            visit={selectedVisit}
            lang={lang}
            initialSuppliesChecked={nurseSuppliesChecked}
            editMode={nurseEditMode}
            onSubmitted={() => {
              fetchNurseVisits(token)
                .then((visits) => wipeInactivePatientCaches(getActiveNursePatientIds(visits)))
                .catch(() => {});
              setNurseEditMode(false);
              setNurseSubScreen(null);
              setScreen("home");
            }}
            onBack={() => {
              setNurseEditMode(false);
              setScreen("detail");
            }}
          />
        )}
      </View>
      {showNurseBottomNav ? (
        <NurseBottomNavigation
          activeTab={nurseTab}
          onSelectTab={(tab) => {
            setNurseTab(tab);
            setNurseSubScreen(null);
            setScreen("home");
          }}
          lang={lang}
          badges={
            unreadNurseMsgs > 0 ? { msgs: unreadNurseMsgs } : undefined
          }
        />
      ) : null}
    </SafeAreaView>
  );
}
