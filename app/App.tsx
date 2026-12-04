import React, { useEffect, useState } from "react";
import { Platform, SafeAreaView, StatusBar as RNStatusBar, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthUser, clearSession, loadSession, Visit } from "./src/api";
import LoginScreen from "./src/screens/LoginScreen";
import NotificationsScreen from "./src/screens/NotificationsScreen";
import TodayScreen from "./src/screens/TodayScreen";
import VisitDetailScreen from "./src/screens/VisitDetailScreen";
import VisitFormScreen from "./src/screens/VisitFormScreen";
import { styles } from "./src/styles";

type Screen = "today" | "detail" | "form" | "notifications";

export default function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<Screen>("today");
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);

  useEffect(() => {
    loadSession().then((sess) => {
      if (sess) {
        setToken(sess.token);
        setUser(sess.user);
      }
      setReady(true);
    });
  }, []);

  async function handleLogout() {
    await clearSession();
    setToken(null);
    setUser(null);
    setScreen("today");
  }

  if (!ready) {
    return (
      <SafeAreaView style={[styles.screen, { justifyContent: "center", alignItems: "center" }]}>
        <Text style={styles.subtitle}>Loading...</Text>
      </SafeAreaView>
    );
  }

  if (!token || !user) {
    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="dark" />
        <LoginScreen
          onSuccess={(t, u) => {
            setToken(t);
            setUser(u);
            setScreen("today");
          }}
        />
      </SafeAreaView>
    );
  }

  if (user.role !== "nurse") {
    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="dark" />
        <View style={[styles.container, { paddingTop: 60 }]}>
          <Text style={styles.title}>Coming soon</Text>
          <Text style={styles.subtitle}>
            Mobile screens for role "{user.role}" are not built yet.
          </Text>
          <TouchableOpacity style={styles.buttonSecondary} onPress={handleLogout}>
            <Text style={styles.buttonSecondaryText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const safeTop = Platform.OS === "android" ? (RNStatusBar.currentHeight || 24) : 0;

  return (
    <SafeAreaView style={[styles.screen, { paddingTop: safeTop }]}>
      <StatusBar style="dark" />
      {screen === "today" && (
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
        <NotificationsScreen token={token} onBack={() => setScreen("today")} />
      )}
      {screen === "detail" && selectedVisit && (
        <VisitDetailScreen
          token={token}
          visit={selectedVisit}
          onUpdated={(v) => setSelectedVisit(v)}
          onStartForm={() => setScreen("form")}
          onBack={() => setScreen("today")}
        />
      )}
      {screen === "form" && selectedVisit && (
        <VisitFormScreen
          token={token}
          visit={selectedVisit}
          onSubmitted={() => setScreen("today")}
          onBack={() => setScreen("detail")}
        />
      )}
    </SafeAreaView>
  );
}
