import React, { useState } from "react";
import { Alert, Image, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { submitVisitReport, Visit } from "../api";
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
  const [bpSys, setBpSys] = useState("");
  const [bpDia, setBpDia] = useState("");
  const [pulse, setPulse] = useState("");
  const [weight, setWeight] = useState("");
  const [sugar, setSugar] = useState("");
  const [spo2, setSpo2] = useState("");
  const [temp, setTemp] = useState("");
  const [tempUnit, setTempUnit] = useState<"F" | "C">("F");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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

  function confirmSubmit() {
    if (busy) return;
    if (!bpSys || !bpDia || !pulse || !weight || !sugar || !spo2 || !temp) {
      setError("Please fill in all vital signs.");
      return;
    }
    Alert.alert("Submit Visit Report", "Save vitals, notes, and photos to CARE EMR?", [
      { text: "Cancel", style: "cancel" },
      { text: "Submit", onPress: doSubmit },
    ]);
  }

  async function doSubmit() {
    setError("");
    setBusy(true);
    try {
      await submitVisitReport(token, visit.id, {
        bp_systolic: bpSys.trim(),
        bp_diastolic: bpDia.trim(),
        pulse: pulse.trim(),
        weight: weight.trim(),
        blood_sugar: sugar.trim(),
        spo2: spo2.trim(),
        temperature: temp.trim(),
        temperature_unit: tempUnit,
        notes: notes.trim(),
        photos: photos.map(({ file_name, content_type, data_base64 }) => ({
          file_name,
          content_type,
          data_base64,
        })),
      });
      Alert.alert("Saved", "Visit report saved to CARE EMR and marked COMPLETED.", [
        { text: "OK", onPress: onSubmitted },
      ]);
    } catch (e: unknown) {
      setError(
        (e instanceof Error ? e.message : "Could not submit report") +
          " — your vitals are still here so you can retry."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack} disabled={busy}>
        <Text style={styles.buttonSecondaryText}>&larr; Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Visit Report</Text>
      <Text style={styles.subtitle}>{visit.patient_name} ({visit.visit_date})</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>BP Systolic</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={bpSys} onChangeText={setBpSys} placeholder="120" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>BP Diastolic</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={bpDia} onChangeText={setBpDia} placeholder="80" />
          </View>
        </View>

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Pulse (bpm)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={pulse} onChangeText={setPulse} placeholder="76" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Weight (kg)</Text>
            <TextInput style={styles.input} keyboardType="decimal-pad" value={weight} onChangeText={setWeight} placeholder="64.5" />
          </View>
        </View>

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Blood Sugar (mg/dL)</Text>
            <TextInput style={styles.input} keyboardType="decimal-pad" value={sugar} onChangeText={setSugar} placeholder="112" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>SpO2 (%)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={spo2} onChangeText={setSpo2} placeholder="98" />
          </View>
        </View>

        <Text style={styles.label}>Body Temperature (°{tempUnit})</Text>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            keyboardType="decimal-pad"
            value={temp}
            onChangeText={setTemp}
            placeholder={tempUnit === "F" ? "98.5" : "37.0"}
          />
          <TouchableOpacity
            style={[tempUnit === "F" ? styles.button : styles.buttonSecondary, { paddingHorizontal: 16 }]}
            onPress={() => setTempUnit("F")}
          >
            <Text style={tempUnit === "F" ? styles.buttonText : styles.buttonSecondaryText}>°F</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[tempUnit === "C" ? styles.button : styles.buttonSecondary, { paddingHorizontal: 16 }]}
            onPress={() => setTempUnit("C")}
          >
            <Text style={tempUnit === "C" ? styles.buttonText : styles.buttonSecondaryText}>°C</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, { minHeight: 90, textAlignVertical: "top" }]}
          multiline
          value={notes}
          onChangeText={setNotes}
          placeholder="How is the patient feeling?"
        />

        <Text style={styles.label}>Photos ({photos.length}/3)</Text>
        <View style={styles.row}>
          <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={handleTakePhoto} disabled={busy || photos.length >= 3}>
            <Text style={styles.buttonSecondaryText}>Take Photo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={handlePickPhoto} disabled={busy || photos.length >= 3}>
            <Text style={styles.buttonSecondaryText}>Gallery</Text>
          </TouchableOpacity>
        </View>

        <View style={{ flexDirection: "row", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
          {photos.map((p, idx) => (
            <TouchableOpacity
              key={`${p.file_name}-${idx}`}
              onPress={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
              disabled={busy}
            >
              <Image source={{ uri: p.uri }} style={{ width: 84, height: 84, borderRadius: 8 }} />
              <Text style={{ fontSize: 12, color: "#B91C1C", textAlign: "center" }}>Remove</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity style={styles.button} onPress={confirmSubmit} disabled={busy}>
          <Text style={styles.buttonText}>{busy ? "Please wait..." : "Submit Visit Report"}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}
