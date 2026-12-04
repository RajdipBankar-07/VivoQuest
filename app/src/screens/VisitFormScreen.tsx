import React, { useEffect, useState } from "react";
import { Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { CareTemplateField, fetchVisitForm, submitVisitReport, Visit } from "../api";
import { styles } from "../styles";

interface PhotoItem {
  uri: string;
  file_name: string;
  content_type: string;
  data_base64: string;
}

export default function VisitFormScreen({
  token,
  visit,
  onSubmitted,
  onBack,
}: {
  token: string;
  visit: Visit;
  onSubmitted: () => void;
  onBack: () => void;
}) {
  const [fields, setFields] = useState<CareTemplateField[]>([]);
  const [templateNames, setTemplateNames] = useState<string[]>([]);
  const [loadingForm, setLoadingForm] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [values, setValues] = useState<Record<string, string>>({});
  const [tempUnit, setTempUnit] = useState<"F" | "C">("F");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadForm() {
    setLoadingForm(true);
    setLoadError("");
    try {
      const cfg = await fetchVisitForm(token, visit.patient_id);
      setFields(cfg.fields || []);
      setTemplateNames((cfg.templates || []).map((t) => t.name));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load visit form.");
    } finally {
      setLoadingForm(false);
    }
  }

  useEffect(() => {
    loadForm();
  }, [visit.patient_id]);

  function setFieldValue(key: string, val: string) {
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  async function compressAndAdd(assetUri: string) {
    if (photos.length >= 3) {
      setError("Maximum 3 photos allowed.");
      return;
    }
    const result = await ImageManipulator.manipulateAsync(
      assetUri,
      [{ resize: { width: 1600 } }],
      { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    if (!result.base64) {
      setError("Could not read photo data. Please try another photo.");
      return;
    }
    // Base64 is ~4/3 of raw bytes; 5 MB raw ≈ 6.8 MB base64
    if (result.base64.length > 7_000_000) {
      setError("Photo exceeds 5 MB limit even after compression.");
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        uri: result.uri,
        file_name: `visit_${visit.id}_${prev.length + 1}.jpg`,
        content_type: "image/jpeg",
        data_base64: result.base64!,
      },
    ]);
  }

  async function handleTakePhoto() {
    setError("");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setError("Camera permission is required.");
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (!res.canceled && res.assets[0]) {
      await compressAndAdd(res.assets[0].uri);
    }
  }

  async function handlePickPhoto() {
    setError("");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Gallery permission is required.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.8 });
    if (!res.canceled && res.assets[0]) {
      await compressAndAdd(res.assets[0].uri);
    }
  }

  function validateAndBuildAnswers(): Record<string, string | number> | null {
    const built: Record<string, string | number> = {};
    for (const f of fields) {
      const raw = (values[f.key] ?? "").trim();
      if (f.required && !raw) {
        setError(`Please fill in: ${f.label}`);
        return null;
      }
      if (!raw) continue;
      if (f.type === "number" || f.type === "scale") {
        const num = Number(raw);
        if (Number.isNaN(num)) {
          setError(`${f.label} must be a valid number.`);
          return null;
        }
        if (f.key !== "temperature") {
          if (f.min !== undefined && num < f.min) {
            setError(`${f.label} must be at least ${f.min}.`);
            return null;
          }
          if (f.max !== undefined && num > f.max) {
            setError(`${f.label} must be at most ${f.max}.`);
            return null;
          }
        }
        built[f.key] = num;
      } else {
        built[f.key] = raw;
      }
    }
    return built;
  }

  function confirmSubmit() {
    if (busy) return;
    setError("");
    const built = validateAndBuildAnswers();
    if (!built) return;
    Alert.alert("Submit Report?", "Once submitted, the visit will be marked COMPLETED.", [
      { text: "Cancel", style: "cancel" },
      { text: "Submit", onPress: () => doSubmit(built) },
    ]);
  }

  async function doSubmit(answers: Record<string, string | number>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await submitVisitReport(token, visit.id, {
        answers,
        temperature_unit: tempUnit,
        notes: notes.trim(),
        photos: photos.map((p) => ({
          file_name: p.file_name,
          content_type: p.content_type,
          data_base64: p.data_base64,
        })),
      });
      onSubmitted();
    } catch (e) {
      setError(
        e instanceof Error
          ? `${e.message} Your entries are still saved — tap Submit Report to retry.`
          : "Submit failed. Your entries are still saved — tap Submit Report to retry."
      );
    } finally {
      setBusy(false);
    }
  }

  function renderField(f: CareTemplateField) {
    const val = values[f.key] ?? "";

    if (f.type === "yes_no") {
      return (
        <View key={f.key} style={{ marginBottom: 14 }}>
          <Text style={styles.label}>
            {f.label}
            {f.required ? " *" : ""}
          </Text>
          <View style={styles.row}>
            {(["yes", "no"] as const).map((opt) => {
              const selected = val === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[
                    styles.buttonSecondary,
                    {
                      flex: 1,
                      backgroundColor: selected ? "#0F766E" : "#FFFFFF",
                      borderColor: selected ? "#0F766E" : "#D1D5DB",
                    },
                  ]}
                  onPress={() => setFieldValue(f.key, opt)}
                >
                  <Text
                    style={[
                      styles.buttonSecondaryText,
                      { color: selected ? "#FFFFFF" : "#111827" },
                    ]}
                  >
                    {opt === "yes" ? "Yes" : "No"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (f.type === "choice") {
      const choices = f.choices || [];
      return (
        <View key={f.key} style={{ marginBottom: 14 }}>
          <Text style={styles.label}>
            {f.label}
            {f.required ? " *" : ""}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {choices.map((opt) => {
              const selected = val === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[
                    styles.buttonSecondary,
                    {
                      paddingHorizontal: 14,
                      backgroundColor: selected ? "#0F766E" : "#FFFFFF",
                      borderColor: selected ? "#0F766E" : "#D1D5DB",
                    },
                  ]}
                  onPress={() => setFieldValue(f.key, opt)}
                >
                  <Text
                    style={[
                      styles.buttonSecondaryText,
                      { color: selected ? "#FFFFFF" : "#111827", textTransform: "capitalize" },
                    ]}
                  >
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (f.type === "scale") {
      const min = f.min ?? 0;
      const max = f.max ?? 10;
      const nums: number[] = [];
      for (let i = min; i <= max; i++) nums.push(i);
      return (
        <View key={f.key} style={{ marginBottom: 14 }}>
          <Text style={styles.label}>
            {f.label} ({min}–{max})
            {f.required ? " *" : ""}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {nums.map((n) => {
              const selected = val === String(n);
              return (
                <TouchableOpacity
                  key={n}
                  style={{
                    minWidth: 42,
                    minHeight: 42,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: selected ? "#0F766E" : "#D1D5DB",
                    backgroundColor: selected ? "#0F766E" : "#FFFFFF",
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 8,
                  }}
                  onPress={() => setFieldValue(f.key, String(n))}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: selected ? "#FFFFFF" : "#111827",
                    }}
                  >
                    {n}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (f.key === "temperature") {
      return (
        <View key={f.key} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <Text style={[styles.label, { marginBottom: 0 }]}>
              {f.label} (°{tempUnit})
              {f.required ? " *" : ""}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["F", "C"] as const).map((u) => (
                <TouchableOpacity
                  key={u}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                    borderRadius: 8,
                    backgroundColor: tempUnit === u ? "#0F766E" : "#E5E7EB",
                  }}
                  onPress={() => setTempUnit(u)}
                >
                  <Text style={{ fontWeight: "700", color: tempUnit === u ? "#FFF" : "#111827" }}>
                    °{u}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <TextInput
            style={[styles.input, { marginBottom: 0 }]}
            keyboardType="decimal-pad"
            value={val}
            onChangeText={(t) => setFieldValue(f.key, t)}
            placeholder={tempUnit === "F" ? "98.6" : "37.0"}
          />
        </View>
      );
    }

    if (f.type === "number") {
      return (
        <View key={f.key} style={{ marginBottom: 14 }}>
          <Text style={styles.label}>
            {f.label}
            {f.unit ? ` (${f.unit})` : ""}
            {f.required ? " *" : ""}
          </Text>
          <TextInput
            style={[styles.input, { marginBottom: 0 }]}
            keyboardType="decimal-pad"
            value={val}
            onChangeText={(t) => setFieldValue(f.key, t)}
            placeholder={f.unit ? `Enter ${f.unit}` : "Enter value"}
          />
        </View>
      );
    }

    // Default: text
    return (
      <View key={f.key} style={{ marginBottom: 14 }}>
        <Text style={styles.label}>
          {f.label}
          {f.required ? " *" : ""}
        </Text>
        <TextInput
          style={[styles.input, { marginBottom: 0 }]}
          value={val}
          onChangeText={(t) => setFieldValue(f.key, t)}
          placeholder="Enter details..."
        />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
      <TouchableOpacity onPress={onBack} style={{ marginBottom: 12 }}>
        <Text style={{ fontSize: 18, color: "#0F766E", fontWeight: "700" }}>← Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Visit Report</Text>
      <Text style={styles.subtitle}>
        {visit.patient_name || `Patient #${visit.patient_id}`} • {visit.visit_date}
      </Text>
      {templateNames.length > 0 && (
        <Text style={{ fontSize: 15, color: "#0F766E", fontWeight: "600", marginBottom: 12 }}>
          Care template{templateNames.length > 1 ? "s" : ""}: {templateNames.join(", ")}
        </Text>
      )}

      {loadingForm ? (
        <View style={styles.card}>
          <Text style={styles.subtitle}>Loading visit form...</Text>
        </View>
      ) : loadError ? (
        <View style={styles.card}>
          <Text style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity style={styles.buttonSecondary} onPress={loadForm}>
            <Text style={styles.buttonSecondaryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.card}>
          {fields.map(renderField)}

          <Text style={styles.label}>Notes (optional)</Text>
          <TextInput
            style={[styles.input, { minHeight: 90, textAlignVertical: "top" }]}
            multiline
            value={notes}
            onChangeText={setNotes}
            placeholder="Patient observations..."
          />

          <Text style={styles.label}>Photos ({photos.length}/3)</Text>
          <View style={styles.row}>
            <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={handleTakePhoto}>
              <Text style={styles.buttonSecondaryText}>Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={handlePickPhoto}>
              <Text style={styles.buttonSecondaryText}>Gallery</Text>
            </TouchableOpacity>
          </View>

          {photos.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 }}>
              {photos.map((p, idx) => (
                <View key={p.uri} style={{ alignItems: "center" }}>
                  <Image source={{ uri: p.uri }} style={{ width: 88, height: 88, borderRadius: 8 }} />
                  <TouchableOpacity
                    onPress={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    style={{ marginTop: 4 }}
                  >
                    <Text style={{ color: "#B91C1C", fontWeight: "700" }}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <TouchableOpacity
        style={[styles.button, (busy || loadingForm || !!loadError) && { opacity: 0.6 }]}
        onPress={confirmSubmit}
        disabled={busy || loadingForm || !!loadError}
      >
        <Text style={styles.buttonText}>{busy ? "Please wait..." : "Submit Report"}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
