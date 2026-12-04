import React, { useEffect, useState } from "react";
import { Image, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchVisitReport, VisitReportData } from "../api";
import { API_BASE_URL } from "../config";
import { styles } from "../styles";

export default function ReportDetailScreen({
  token,
  visitId,
  onBack,
}: {
  token: string;
  visitId: number;
  onBack: () => void;
}) {
  const [report, setReport] = useState<VisitReportData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchVisitReport(token, visitId)
      .then(setReport)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load report"));
  }, [token, visitId]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back to Reports</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Visit #{visitId} Report</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {!report && !error ? <Text style={styles.subtitle}>Loading report from CARE...</Text> : null}

      {report && (
        <>
          <View style={styles.card}>
            <Text style={{ fontSize: 17, color: "#374151" }}>
              Date: {report.visit_date} at {report.visit_time}
            </Text>
            <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
              Nurse: {report.nurse_name || "-"}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Vitals</Text>
            {report.vitals.map((v, idx) => (
              <View
                key={idx}
                style={{
                  paddingVertical: 8,
                  borderBottomWidth: idx < report.vitals.length - 1 ? 1 : 0,
                  borderBottomColor: "#E5E7EB",
                }}
              >
                <Text style={{ fontSize: 16, color: "#374151" }}>{v.name}</Text>
                <Text
                  style={{
                    fontSize: 20,
                    fontWeight: "700",
                    color: v.highlight ? "#B91C1C" : "#111827",
                  }}
                >
                  {v.value} {v.unit}
                </Text>
              </View>
            ))}
          </View>

          {report.answers && report.answers.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Care Checks</Text>
              {report.answers.map((a, idx) => (
                <View
                  key={a.key || idx}
                  style={{
                    paddingVertical: 8,
                    borderBottomWidth: idx < report.answers!.length - 1 ? 1 : 0,
                    borderBottomColor: "#E5E7EB",
                  }}
                >
                  <Text style={{ fontSize: 16, color: "#374151" }}>{a.label}</Text>
                  <Text
                    style={{
                      fontSize: 20,
                      fontWeight: "700",
                      color: a.highlight ? "#B91C1C" : "#111827",
                    }}
                  >
                    {a.value}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Nurse Notes</Text>
            <Text style={{ fontSize: 17, color: "#111827", marginTop: 4 }}>
              {report.notes || "No notes."}
            </Text>
          </View>

          {report.photo_urls.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Photos ({report.photo_urls.length})</Text>
              <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
                {report.photo_urls.map((path) => (
                  <Image
                    key={path}
                    source={{
                      uri: `${API_BASE_URL}${path}`,
                      headers: { Authorization: `Bearer ${token}` },
                    }}
                    style={{ width: 140, height: 140, borderRadius: 8, backgroundColor: "#E5E7EB" }}
                  />
                ))}
              </View>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}
