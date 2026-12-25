import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import {
  acceptFamilyInvite,
  AuthUser,
  completePatientActivationOtp,
  login,
  requestFamilyAccess,
  requestPatientActivationOtp,
} from "../api";
import { VivoQuestLogo } from "../components/VivoQuestLogo";
import { styles } from "../styles";
import { nurseTheme, theme } from "../theme";

export default function LoginScreen({
  pendingInviteToken,
  onClearInviteToken,
  revokedInfo,
  onClearRevokedInfo,
  onSuccess,
}: {
  pendingInviteToken?: string | null;
  onClearInviteToken?: () => void;
  revokedInfo?: { email?: string; token?: string; message?: string } | null;
  onClearRevokedInfo?: () => void;
  onSuccess: (token: string, user: AuthUser) => void;
}) {
  const [mode, setMode] = useState<"login" | "invite" | "revoked" | "activate">(
    revokedInfo ? "revoked" : pendingInviteToken ? "invite" : "login"
  );
  const [actIdentifier, setActIdentifier] = useState("");
  const [actOtpSent, setActOtpSent] = useState(false);
  const [actInfo, setActInfo] = useState("");
  const [email, setEmail] = useState("nurse@vivoquest.com");
  const [password, setPassword] = useState("");
  const [inviteToken, setInviteToken] = useState(pendingInviteToken || "");
  const [inviteContact, setInviteContact] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokedEmail, setRevokedEmail] = useState(revokedInfo?.email || "");
  const [revokedToken, setRevokedToken] = useState(revokedInfo?.token || "");
  const [supportNote, setSupportNote] = useState("");
  const [supportSentMsg, setSupportSentMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (pendingInviteToken) {
      setInviteToken(pendingInviteToken);
      setMode("invite");
      setError("");
    }
  }, [pendingInviteToken]);

  useEffect(() => {
    if (revokedInfo) {
      setRevokedEmail(revokedInfo.email || "");
      setRevokedToken(revokedInfo.token || "");
      setSupportSentMsg("");
      setMode("revoked");
      setError("");
    }
  }, [revokedInfo]);

  async function handleLogin() {
    setError("");
    setLoading(true);
    try {
      const data = await login(email.trim(), password);
      onSuccess(data.access_token, data.user);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Could not sign in";
      if (msg.toLowerCase().includes("access was ended by the patient")) {
        setRevokedEmail(email.trim());
        setRevokedToken("");
        setSupportSentMsg("");
        setMode("revoked");
        return;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleAcceptInvite() {
    setError("");
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    const tok = inviteToken.trim();
    const contact = inviteContact.trim();
    const otp = otpCode.trim();
    if (!tok && (!contact || !otp)) {
      setError("Enter your invite link token, or your email/phone and 6-digit code");
      return;
    }
    setLoading(true);
    try {
      const isEmail = contact.includes("@");
      const data = await acceptFamilyInvite({
        ...(tok ? { invite_token: tok } : isEmail ? { email: contact, otp_code: otp } : { phone: contact, otp_code: otp }),
        new_password: newPassword,
      });
      onClearInviteToken?.();
      onSuccess(data.access_token, data.user);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept invite");
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestAccess() {
    setError("");
    setLoading(true);
    try {
      const res = await requestFamilyAccess({
        email: revokedEmail.trim() || undefined,
        token: revokedToken || undefined,
        note: supportNote.trim(),
      });
      setSupportSentMsg(res.message || "Your request has been sent to VivoQuest support.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send access request");
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: nurseTheme.colors.background }]}
      contentContainerStyle={[styles.container, { paddingTop: 64, paddingBottom: 40 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ marginBottom: 14 }}>
        <VivoQuestLogo size={42} showWordmark showTagline />
      </View>

      {mode === "revoked" ? (
        <View style={styles.card}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: theme.colors.dangerText, marginBottom: 8 }}>
            Your access was ended by the patient
          </Text>
          <Text style={[styles.subtitle, { marginBottom: 14 }]}>
            You no longer have access to visits, readings, or care chat messages. If you believe this was a mistake, you can contact VivoQuest admin support.
          </Text>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          {supportSentMsg ? (
            <View
              style={{
                backgroundColor: theme.colors.successBg,
                borderColor: theme.colors.successBorder,
                borderWidth: 1,
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <Text style={{ color: theme.colors.successText, fontWeight: "700" }}>{supportSentMsg}</Text>
            </View>
          ) : (
            <>
              {!revokedToken && !revokedEmail ? (
                <>
                  <Text style={styles.label}>Your Email</Text>
                  <TextInput
                    style={styles.input}
                    value={revokedEmail}
                    onChangeText={setRevokedEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="you@example.com"
                  />
                </>
              ) : null}
              <Text style={styles.label}>Message to support (optional)</Text>
              <TextInput
                style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
                value={supportNote}
                onChangeText={setSupportNote}
                multiline
                placeholder="Reason for requesting access..."
              />
              <TouchableOpacity
                style={[styles.button, { minHeight: 48, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 8 }]}
                onPress={handleRequestAccess}
                disabled={loading}
              >
                {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={styles.buttonText}>
                  {loading ? "Sending..." : "Request access / Contact support"}
                </Text>
              </TouchableOpacity>
            </>
          )}
          <TouchableOpacity
            onPress={() => {
              onClearRevokedInfo?.();
              setMode("login");
              setError("");
            }}
            style={{ marginTop: 14, alignItems: "center", paddingVertical: 8 }}
          >
            <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>Back to Sign In</Text>
          </TouchableOpacity>
        </View>
      ) : mode === "invite" ? (
        <>
          <Text style={[styles.subtitle, { marginBottom: 20 }]}>
            Set your password to join the Care Circle
          </Text>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          <View style={styles.card}>
            <Text style={styles.label}>Invite Token (from your email link)</Text>
            <TextInput
              style={styles.input}
              value={inviteToken}
              onChangeText={setInviteToken}
              autoCapitalize="none"
              placeholder="Paste invite token"
            />
            {!inviteToken.trim() ? (
              <>
                <Text style={styles.label}>Or Email / Phone & 6-Digit Code</Text>
                <TextInput
                  style={styles.input}
                  value={inviteContact}
                  onChangeText={setInviteContact}
                  autoCapitalize="none"
                  placeholder="Email or phone"
                />
                <TextInput
                  style={styles.input}
                  value={otpCode}
                  onChangeText={setOtpCode}
                  keyboardType="number-pad"
                  placeholder="6-digit code"
                />
              </>
            ) : null}
            <Text style={styles.label}>New Password (min 8 characters)</Text>
            <TextInput
              style={styles.input}
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="Create a password"
            />
            <Text style={styles.label}>Confirm Password</Text>
            <TextInput
              style={styles.input}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              placeholder="Re-enter password"
            />
            <TouchableOpacity
              style={[styles.button, { minHeight: 48, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 8 }]}
              onPress={handleAcceptInvite}
              disabled={loading}
            >
              {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={styles.buttonText}>{loading ? "Activating..." : "Set Password & Sign In"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                onClearInviteToken?.();
                setMode("login");
                setError("");
              }}
              style={{ marginTop: 14, alignItems: "center", paddingVertical: 8 }}
            >
              <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>Already have a password? Sign In</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : mode === "activate" ? (
        <View style={[styles.card, { marginTop: 12 }]}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary, marginBottom: 6 }}>
            Activate your patient account
          </Text>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginBottom: 12 }}>
            Enter your phone number or email, verify with an OTP, and create your own password.
          </Text>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          {actInfo ? (
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText, marginBottom: 10 }}>
              {actInfo}
            </Text>
          ) : null}
          <Text style={styles.label}>Phone number or Email</Text>
          <TextInput
            style={styles.input}
            value={actIdentifier}
            onChangeText={setActIdentifier}
            autoCapitalize="none"
            placeholder="10-digit mobile or email"
          />
          {!actOtpSent ? (
            <TouchableOpacity
              style={[styles.button, { minHeight: 46, justifyContent: "center" }]}
              disabled={loading}
              onPress={async () => {
                if (!actIdentifier.trim()) {
                  setError("Enter your phone number or email");
                  return;
                }
                setLoading(true);
                setError("");
                try {
                  const res = await requestPatientActivationOtp(actIdentifier.trim());
                  setActOtpSent(true);
                  setActInfo(res.message);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not send OTP");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <Text style={styles.buttonText}>{loading ? "Sending..." : "Send OTP"}</Text>
            </TouchableOpacity>
          ) : (
            <>
              <Text style={styles.label}>6-digit OTP</Text>
              <TextInput
                style={styles.input}
                value={otpCode}
                onChangeText={setOtpCode}
                keyboardType="number-pad"
                placeholder="6-digit OTP"
              />
              <Text style={styles.label}>Create your password (min 8 characters)</Text>
              <TextInput
                style={styles.input}
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                placeholder="Minimum 8 characters"
              />
              <TouchableOpacity
                style={[styles.button, { minHeight: 46, justifyContent: "center" }]}
                disabled={loading}
                onPress={async () => {
                  if (!otpCode.trim() || newPassword.length < 8) {
                    setError("Enter the 6-digit OTP and a password of at least 8 characters.");
                    return;
                  }
                  setLoading(true);
                  setError("");
                  try {
                    const res = await completePatientActivationOtp({
                      identifier: actIdentifier.trim(),
                      otp_code: otpCode.trim(),
                      new_password: newPassword,
                    });
                    onSuccess(res.access_token, {
                      id: res.user_id,
                      email: actIdentifier.includes("@") ? actIdentifier.trim() : "",
                      full_name: res.full_name,
                      role: res.role,
                    });
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Activation failed");
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                <Text style={styles.buttonText}>{loading ? "Activating..." : "Set password & sign in"}</Text>
              </TouchableOpacity>
            </>
          )}
          <TouchableOpacity
            onPress={() => {
              setMode("login");
              setActOtpSent(false);
              setError("");
            }}
            style={{ marginTop: 12, alignItems: "center", paddingVertical: 6 }}
          >
            <Text style={{ color: theme.colors.textSecondary, fontWeight: "700" }}>Back to Sign In</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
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
            <TouchableOpacity
              onPress={() => {
                setMode("activate");
                setError("");
                setActInfo("");
              }}
              style={{ marginTop: 10, alignItems: "center", paddingVertical: 8 }}
            >
              <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>
                First time here? Sign in with OTP
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode("invite");
                setError("");
              }}
              style={{ marginTop: 4, alignItems: "center", paddingVertical: 8 }}
            >
              <Text style={{ color: theme.colors.textSecondary, fontWeight: "600" }}>
                Have a family invite? Set Password
              </Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </ScrollView>
  );
}
