import React, { useEffect, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ApprovedPlanItem, fetchApprovedPlans } from "../../api";
import { styles } from "../../styles";

export default function PatientPlanScreen({
  token,
  patientId,
  onBack,
}: {
  token: string;
  patientId: number;
  onBack: () => void;
}) {
  const [planItem, setPlanItem] = useState<ApprovedPlanItem | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchApprovedPlans(token, patientId)
      .then((list) => setPlanItem(list[0] || null))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load plan"))
      .finally(() => setLoading(false));
  }, [token, patientId]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>My Plan</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading ? <Text style={styles.subtitle}>Loading care plan...</Text> : null}

      {!loading && !error && !planItem ? (
        <Text style={styles.subtitle}>No approved care plan yet.</Text>
      ) : null}

      {planItem && (
        <>
          <View style={[styles.card, { backgroundColor: "#ECFDF5", borderColor: "#065F46" }]}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: "#065F46" }}>
              Approved by {planItem.approved_by_name || "Doctor"} on{" "}
              {planItem.reviewed_at ? new Date(planItem.reviewed_at).toLocaleDateString() : "-"}
            </Text>
            <Text style={{ fontSize: 16, color: "#111827", marginTop: 8 }}>
              Follow your doctor&apos;s instructions. Contact the hospital if you feel worse.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Medicines</Text>
            {planItem.plan.medicines.map((m, i) => (
              <View
                key={i}
                style={{
                  paddingVertical: 8,
                  borderBottomWidth: i < planItem.plan.medicines.length - 1 ? 1 : 0,
                  borderBottomColor: "#E5E7EB",
                }}
              >
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}>{m.name}</Text>
                <Text style={{ fontSize: 16, color: "#374151", marginTop: 2 }}>
                  {m.dose} • {m.timing} • {m.duration}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Nutrition Advice</Text>
            {planItem.plan.nutrition_advice.map((n, i) => (
              <Text key={i} style={{ fontSize: 17, color: "#111827", marginBottom: 6 }}>
                • {n}
              </Text>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Follow-Up</Text>
            <Text style={{ fontSize: 17, color: "#111827" }}>
              Date: {planItem.plan.follow_up?.date || "-"}
            </Text>
            <Text style={{ fontSize: 17, color: "#111827", marginTop: 4 }}>
              Doctor: {planItem.plan.follow_up?.doctor || "-"}
            </Text>
          </View>
        </>
      )}
    </ScrollView>
  );
}
