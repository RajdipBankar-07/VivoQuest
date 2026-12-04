import React, { useEffect, useState } from "react";
import { Platform, SafeAreaView, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthUser, clearSession, fetchNotifications, fetchPatientMe, loadSession, setUnauthorizedHandler, Visit } from "./src/api";
import { BottomNavigation, PatientTabKey } from "./src/components/BottomNavigation";
import { API_BASE_URL } from "./src/config";
import LoginScreen from "./src/screens/LoginScreen";
import NotificationsScreen from "./src/screens/NotificationsScreen";
import ReportDetailScreen from "./src/screens/ReportDetailScreen";
import ReportsListScreen from "./src/screens/ReportsListScreen";
import TodayScreen from "./src/screens/TodayScreen";
import VisitDetailScreen from "./src/screens/VisitDetailScreen";
import VisitFormScreen from "./src/screens/VisitFormScreen";
import FamilyVisitsScreen from "./src/screens/family/FamilyVisitsScreen";
import PatientAlertsScreen from "./src/screens/patient/PatientAlertsScreen";
import PatientFamilyScreen from "./src/screens/patient/PatientFamilyScreen";
import PatientMessagesScreen from "./src/screens/patient/PatientMessagesScreen";
import PatientMoreScreen, { MoreDestination } from "./src/screens/patient/PatientMoreScreen";
import PatientPlanScreen from "./src/screens/patient/PatientPlanScreen";
import PatientScheduleScreen from "./src/screens/patient/PatientScheduleScreen";
import PatientSettingsScreen from "./src/screens/patient/PatientSettingsScreen";
import PatientStoreScreen from "./src/screens/patient/PatientStoreScreen";
import PatientTodayScreen from "./src/screens/patient/PatientTodayScreen";
import PatientVisitDetailScreen from "./src/screens/patient/PatientVisitDetailScreen";
import PatientVisitsScreen from "./src/screens/patient/PatientVisitsScreen";
import { AppLang } from "./src/i18n";
import { styles } from "./src/styles";

type Screen =
  | "home"
  | "detail"
  | "form"
  | "notifications"
  | "patient_visits"
  | "patient_family"
  | "plan"
  | "reports"
  | "report_detail";

type PatientSubScreen = null | "report_detail" | "visit_detail" | MoreDestination;

export default function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);
  const [planPatientId, setPlanPatientId] = useState<number | null>(null);
  const [patientTab, setPatientTab] = useState<PatientTabKey>("home");
  const [patientSub, setPatientSub] = useState<PatientSubScreen>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [lang, setLang] = useState<AppLang>("en");

  useEffect(() => {
    if (token && user?.role === "patient") {
      fetchPatientMe(token)
        .then((me) => setPlanPatientId(me.id))
        .catch(() => {});
    }
  }, [token, user?.role]);

  useEffect(() => {
    if (token && user?.role === "patient" && patientSub === null) {
      fetchNotifications(token)
        .then((list) => setUnreadNotifs(list.filter((n) => !n.is_read).length))
        .catch(() => {});
    }
  }, [token, user?.role, patientSub, patientTab]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
      setSelectedVisit(null);
      setScreen("home");
    });

    (async () => {
      try {
        const sess = await loadSession();
        if (sess) {
          const res = await fetch(`${API_BASE_URL}/auth/me`, {
            headers: { Authorization: `Bearer ${sess.token}` },
          });
          if (res.ok) {
            setToken(sess.token);
            setUser(sess.user);
          } else {
            await clearSession();
          }
        }
      } catch {
        // Network error or invalid token: fall back to login
      } finally {
        setReady(true);
      }
    })();
  }, []);

  async function handleLogout() {
    await clearSession();
    setToken(null);
    setUser(null);
    setSelectedVisit(null);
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
          onSuccess={(t, u) => {
            setToken(t);
            setUser(u);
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
    const selectPatientTab = (tab: PatientTabKey) => {
      setPatientSub(null);
      setPatientTab(tab);
    };

    const openReportFromPatient = (v: Visit) => {
      setSelectedVisit(v);
      setPatientSub("report_detail");
    };

    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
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
              onBack={() => setPatientSub(null)}
              onUpdated={(v) => setSelectedVisit(v)}
              onOpenMessages={() => setPatientSub("messages")}
              onOpenVisitsReschedule={() => {
                setPatientSub(null);
                selectPatientTab("visits");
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
              onBack={() => setPatientSub(null)}
              onNavigateTab={(tab) => {
                setPatientSub(null);
                selectPatientTab(tab);
              }}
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
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "store" ? (
            <PatientStoreScreen
              token={token}
              patientName={user.full_name}
              onBack={() => setPatientSub(null)}
            />
          ) : patientSub === "settings" ? (
            <PatientSettingsScreen
              user={user}
              onBack={() => setPatientSub(null)}
              onLogout={handleLogout}
            />
          ) : patientTab === "home" ? (
            <PatientTodayScreen
              token={token}
              patientName={user.full_name}
              lang={lang}
              onToggleLang={() => setLang((l) => (l === "en" ? "mr" : "en"))}
              onOpenVisits={() => selectPatientTab("visits")}
              onSelectVisit={(v) => {
                setSelectedVisit(v);
                setPatientSub("visit_detail");
              }}
              onOpenReports={() => selectPatientTab("reports")}
              onSelectReport={openReportFromPatient}
              onOpenPlan={() => selectPatientTab("plan")}
              onOpenAlerts={() => setPatientSub("alerts")}
              onOpenMessages={() => setPatientSub("messages")}
              onOpenFamily={() => setPatientSub("family")}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          ) : patientTab === "visits" ? (
            <PatientVisitsScreen
              token={token}
              patientName={user.full_name}
              onSelectVisit={(v) => {
                setSelectedVisit(v);
                setPatientSub("visit_detail");
              }}
              onSelectReport={openReportFromPatient}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          ) : patientTab === "reports" ? (
            <ReportsListScreen
              token={token}
              patientName={user.full_name}
              onSelectVisit={openReportFromPatient}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          ) : patientTab === "plan" ? (
            planPatientId ? (
              <PatientPlanScreen
                token={token}
                patientId={planPatientId}
                patientName={user.full_name}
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
              patientName={user.full_name}
              unreadCount={unreadNotifs}
              onNavigate={(dest) => setPatientSub(dest)}
              onOpenNotifications={() => setPatientSub("notifications")}
              onOpenSettings={() => setPatientSub("settings")}
            />
          )}
        </View>
        <BottomNavigation activeTab={patientTab} onSelectTab={selectPatientTab} />
      </SafeAreaView>
    );
  }

  if (user.role === "family") {
    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        {screen === "home" && (
          <FamilyVisitsScreen
            token={token}
            onOpenReports={() => setScreen("reports")}
            onSelectReport={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
            onOpenPlan={(pid) => {
              setPlanPatientId(pid);
              setScreen("plan");
            }}
            onLogout={handleLogout}
          />
        )}
        {screen === "plan" && planPatientId && (
          <PatientPlanScreen token={token} patientId={planPatientId} onBack={() => setScreen("home")} />
        )}
        {screen === "reports" && (
          <ReportsListScreen
            token={token}
            onSelectVisit={(v) => {
              setSelectedVisit(v);
              setScreen("report_detail");
            }}
            onBack={() => setScreen("home")}
          />
        )}
        {screen === "report_detail" && selectedVisit && (
          <ReportDetailScreen
            token={token}
            visitId={selectedVisit.id}
            onBack={() => setScreen("reports")}
          />
        )}
      </SafeAreaView>
    );
  }

  // Nurse role
  return (
    <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
      <StatusBar style="dark" />
      {screen === "home" && (
        <TodayScreen
          token={token}
          onSelectVisit={(v) => {
            setSelectedVisit(v);
            setScreen("detail");
          }}
          onOpenNotifications={() => setScreen("notifications")}
          onLogout={handleLogout}
        />
      )}
      {screen === "notifications" && (
        <NotificationsScreen token={token} onBack={() => setScreen("home")} />
      )}
      {screen === "detail" && selectedVisit && (
        <VisitDetailScreen
          token={token}
          visit={selectedVisit}
          onUpdated={(v) => setSelectedVisit(v)}
          onStartForm={() => setScreen("form")}
          onBack={() => setScreen("home")}
        />
      )}
      {screen === "form" && selectedVisit && (
        <VisitFormScreen
          token={token}
          visit={selectedVisit}
          onSubmitted={() => setScreen("home")}
          onBack={() => setScreen("detail")}
        />
      )}
    </SafeAreaView>
  );
}
