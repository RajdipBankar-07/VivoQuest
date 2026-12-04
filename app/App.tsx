import React, { useEffect, useState } from "react";
import { Platform, SafeAreaView, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthUser, clearSession, fetchPatientMe, loadSession, setUnauthorizedHandler, Visit } from "./src/api";
import { API_BASE_URL } from "./src/config";
import LoginScreen from "./src/screens/LoginScreen";
import NotificationsScreen from "./src/screens/NotificationsScreen";
import ReportDetailScreen from "./src/screens/ReportDetailScreen";
import ReportsListScreen from "./src/screens/ReportsListScreen";
import TodayScreen from "./src/screens/TodayScreen";
import VisitDetailScreen from "./src/screens/VisitDetailScreen";
import VisitFormScreen from "./src/screens/VisitFormScreen";
import FamilyVisitsScreen from "./src/screens/family/FamilyVisitsScreen";
import PatientFamilyScreen from "./src/screens/patient/PatientFamilyScreen";
import PatientPlanScreen from "./src/screens/patient/PatientPlanScreen";
import PatientTodayScreen from "./src/screens/patient/PatientTodayScreen";
import PatientVisitsScreen from "./src/screens/patient/PatientVisitsScreen";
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

export default function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);
  const [planPatientId, setPlanPatientId] = useState<number | null>(null);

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
    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        {screen === "home" && (
          <PatientTodayScreen
            token={token}
            onOpenVisits={() => setScreen("patient_visits")}
            onOpenReports={() => setScreen("reports")}
            onOpenPlan={async () => {
              const me = await fetchPatientMe(token);
              setPlanPatientId(me.id);
              setScreen("plan");
            }}
            onOpenFamily={() => setScreen("patient_family")}
            onOpenNotifications={() => setScreen("notifications")}
            onLogout={handleLogout}
          />
        )}
        {screen === "plan" && planPatientId && (
          <PatientPlanScreen token={token} patientId={planPatientId} onBack={() => setScreen("home")} />
        )}
        {screen === "patient_visits" && (
          <PatientVisitsScreen token={token} onBack={() => setScreen("home")} />
        )}
        {screen === "patient_family" && (
          <PatientFamilyScreen token={token} onBack={() => setScreen("home")} />
        )}
        {screen === "notifications" && (
          <NotificationsScreen token={token} onBack={() => setScreen("home")} />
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

  if (user.role === "family") {
    return (
      <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
        <StatusBar style="dark" />
        {screen === "home" && (
          <FamilyVisitsScreen
            token={token}
            onOpenReports={() => setScreen("reports")}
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
