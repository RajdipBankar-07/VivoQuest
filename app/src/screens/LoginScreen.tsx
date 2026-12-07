import React, { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { AuthUser, login } from "../api";
import { VivoQuestLogo } from "../components/VivoQuestLogo";
import { styles } from "../styles";
import { nurseTheme } from "../theme";

export default function LoginScreen({
  onSuccess,
}: {
  onSuccess: (token: string, user: AuthUser) => void;
}) {
  const [email, setEmail] = useState("nurse@vivoquest.com");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin() {
    setError("");
    setLoading(true);
    try {
      const data = await login(email.trim(), password);
      onSuccess(data.access_token, data.user);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not sign in");
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: nurseTheme.colors.background }]}
      contentContainerStyle={[styles.container, { paddingTop: 64 }]}
    >
      <View style={{ marginBottom: 14 }}>
        <VivoQuestLogo size={42} showWordmark showTagline />
      </View>
      <Text style={[styles.subtitle, { marginBottom: 20 }]}>Sign in with your VivoQuest account</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Text style={styles.label}>Password</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />
        <TouchableOpacity
          style={[styles.button, { minHeight: 48, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 8 }]}
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
          <Text style={styles.buttonText}>{loading ? "Signing in..." : "Sign In"}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}
