import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { X } from "lucide-react-native";
import {
  addPatientExtraTest,
  addVisitExtraTest,
  ExtraTestCatalogItem,
  ExtraTestItem,
  fetchExtraTestCatalog,
  updateVisitExtraTest,
} from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { nurseTheme } from "../../theme";

export function AddExtraTestModal({
  visible,
  token,
  visitId,
  patientId,
  existingTest = null,
  lang = "en",
  onClose,
  onSaved,
}: {
  visible: boolean;
  token: string;
  visitId?: number | null;
  patientId: number;
  existingTest?: ExtraTestItem | null;
  lang?: AppLang;
  onClose: () => void;
  onSaved: (item: ExtraTestItem) => void;
}) {
  const [catalog, setCatalog] = useState<ExtraTestCatalogItem[]>([]);
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState<ExtraTestCatalogItem | null>(null);
  const [isOther, setIsOther] = useState(false);
  const [customName, setCustomName] = useState("");
  const [unit, setUnit] = useState("");
  const [resultValue, setResultValue] = useState("");
  const [resultText, setResultText] = useState("");
  const [status, setStatus] = useState<"RESULT_READY" | "AWAITING_RESULT">("RESULT_READY");
  const [source, setSource] = useState<"DOCTOR_ADVISED" | "FAMILY_REQUESTED" | "NURSE_JUDGEMENT">("NURSE_JUDGEMENT");
  const [advisedBy, setAdvisedBy] = useState("");
  const [note, setNote] = useState("");
  const [editReason, setEditReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    fetchExtraTestCatalog(token).then(setCatalog).catch(() => {});
    if (existingTest) {
      setIsOther(!existingTest.catalog_id);
      setCustomName(existingTest.test_name);
      setUnit(existingTest.unit || "");
      setResultValue(existingTest.result_value !== null ? String(existingTest.result_value) : "");
      setResultText(existingTest.result_text || "");
      setStatus("RESULT_READY");
      setSource(existingTest.source);
      setAdvisedBy(existingTest.advised_by_name || "");
      setNote(existingTest.note || "");
    } else {
      setSelectedCat(null);
      setIsOther(false);
      setCustomName("");
      setUnit("");
      setResultValue("");
      setResultText("");
      setStatus("RESULT_READY");
      setSource("NURSE_JUDGEMENT");
      setAdvisedBy("");
      setNote("");
      setEditReason("");
    }
    setError("");
  }, [visible, token, existingTest]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((c) => c.name.toLowerCase().includes(q));
  }, [catalog, search]);

  const rangePreviewFlag = useMemo(() => {
    if (!selectedCat || status !== "RESULT_READY") return null;
    if (selectedCat.normal_low === null && selectedCat.normal_high === null) return null;
    const num = Number(resultValue);
    if (!resultValue.trim() || Number.isNaN(num)) return null;
    if (
      (selectedCat.normal_low !== null && num < selectedCat.normal_low) ||
      (selectedCat.normal_high !== null && num > selectedCat.normal_high)
    ) {
      return getNurseStr(lang, "outsideThresholds");
    }
    return null;
  }, [selectedCat, status, resultValue, lang]);

  async function handleSave() {
    if (busy) return;
    setError("");
    if (!existingTest && !selectedCat && !isOther) {
      setError("Please select a test or choose Other.");
      return;
    }
    if ((isOther || existingTest) && !customName.trim() && !selectedCat) {
      setError("Please enter the test name.");
      return;
    }
    if (source === "DOCTOR_ADVISED" && !advisedBy.trim() && !existingTest) {
      setError("Please enter the doctor's name.");
      return;
    }

    const numVal = resultValue.trim() ? Number(resultValue) : null;
    const payload: Record<string, unknown> = {
      catalog_id: selectedCat ? selectedCat.id : existingTest?.catalog_id ?? null,
      test_name: selectedCat ? selectedCat.name : customName.trim(),
      result_value: numVal !== null && !Number.isNaN(numVal) ? numVal : null,
      unit: unit.trim() || selectedCat?.unit || "",
      result_text: resultText.trim(),
      status,
      source,
      advised_by_name: advisedBy.trim(),
      note: note.trim(),
      edit_reason: editReason.trim(),
    };

    setBusy(true);
    try {
      const saved =
        existingTest && visitId
          ? await updateVisitExtraTest(token, visitId, existingTest.id, payload)
          : visitId
          ? await addVisitExtraTest(token, visitId, payload)
          : await addPatientExtraTest(token, patientId, payload);
      onSaved(saved);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save extra test");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", justifyContent: "flex-end" }}>
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: "90%",
            padding: 20,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {existingTest ? getNurseStr(lang, "addResultBtn") : getNurseStr(lang, "addExtraTest")}
            </Text>
            <TouchableOpacity
              accessibilityLabel="Close"
              disabled={busy}
              onPress={onClose}
              style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
            >
              <X size={22} color={nurseTheme.colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
            {!existingTest ? (
              <>
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search test catalog"
                  style={{
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    fontSize: 16,
                    color: nurseTheme.colors.ink,
                  }}
                />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {filteredCatalog.map((c) => {
                    const active = selectedCat?.id === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        onPress={() => {
                          setSelectedCat(c);
                          setIsOther(false);
                          setUnit(c.unit || "");
                        }}
                        style={{
                          minHeight: 48,
                          paddingHorizontal: 14,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                          backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 15, fontWeight: active ? "700" : "600", color: nurseTheme.colors.ink }}>
                          {c.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedCat(null);
                      setIsOther(true);
                    }}
                    style={{
                      minHeight: 48,
                      paddingHorizontal: 14,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: isOther ? nurseTheme.colors.primary : nurseTheme.colors.line,
                      backgroundColor: isOther ? nurseTheme.colors.lavender : "#FFFFFF",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: isOther ? "700" : "600", color: nurseTheme.colors.ink }}>
                      Other
                    </Text>
                  </TouchableOpacity>
                </View>

                {isOther ? (
                  <>
                    <TextInput
                      value={customName}
                      onChangeText={setCustomName}
                      placeholder="Enter test name"
                      style={{
                        minHeight: 48,
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: 12,
                        paddingHorizontal: 14,
                        fontSize: 16,
                        color: nurseTheme.colors.ink,
                      }}
                    />
                    <Text style={{ fontSize: 14, fontWeight: "600", color: nurseTheme.colors.muted }}>
                      {getNurseStr(lang, "recordedNotInterpreted")}
                    </Text>
                  </>
                ) : null}
              </>
            ) : (
              <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {existingTest.test_name}
              </Text>
            )}

            {/* Status chips */}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(
                [
                  { key: "RESULT_READY", label: getNurseStr(lang, "resultReady") },
                  { key: "AWAITING_RESULT", label: getNurseStr(lang, "awaitingResult") },
                ] as const
              ).map((opt) => {
                const active = status === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => setStatus(opt.key)}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                      backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink }}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {status === "RESULT_READY" ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={resultValue}
                  onChangeText={setResultValue}
                  keyboardType="numeric"
                  placeholder="Numeric result"
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    fontSize: 16,
                    color: nurseTheme.colors.ink,
                  }}
                />
                <TextInput
                  value={unit}
                  onChangeText={setUnit}
                  placeholder="Unit"
                  style={{
                    width: 100,
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    fontSize: 16,
                    color: nurseTheme.colors.ink,
                  }}
                />
              </View>
            ) : null}

            {rangePreviewFlag ? (
              <View style={{ backgroundColor: nurseTheme.colors.warnBg, borderRadius: 12, padding: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                  {rangePreviewFlag}
                </Text>
              </View>
            ) : null}

            {/* Source chips */}
            {!existingTest ? (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {(
                    [
                      { key: "DOCTOR_ADVISED", label: "Doctor advised (by phone)" },
                      { key: "FAMILY_REQUESTED", label: "Family asked" },
                      { key: "NURSE_JUDGEMENT", label: "My judgement" },
                    ] as const
                  ).map((s) => {
                    const active = source === s.key;
                    return (
                      <TouchableOpacity
                        key={s.key}
                        onPress={() => setSource(s.key)}
                        style={{
                          minHeight: 48,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                          backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 14, fontWeight: active ? "700" : "600", color: nurseTheme.colors.ink }}>
                          {s.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {source === "DOCTOR_ADVISED" ? (
                  <TextInput
                    value={advisedBy}
                    onChangeText={setAdvisedBy}
                    placeholder="Doctor's name"
                    style={{
                      minHeight: 48,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      borderRadius: 12,
                      paddingHorizontal: 14,
                      fontSize: 16,
                      color: nurseTheme.colors.ink,
                    }}
                  />
                ) : null}
              </>
            ) : null}

            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={getNurseStr(lang, "noteOptional")}
              multiline
              style={{
                minHeight: 68,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 10,
                fontSize: 16,
                color: nurseTheme.colors.ink,
                textAlignVertical: "top",
              }}
            />

            <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "disclaimerNoDiagnose")}
            </Text>

            {error ? (
              <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.badText }}>
                {error}
              </Text>
            ) : null}

            <TouchableOpacity
              accessibilityLabel="Save extra test"
              disabled={busy}
              onPress={handleSave}
              style={{
                minHeight: 48,
                borderRadius: nurseTheme.radii.control,
                backgroundColor: nurseTheme.colors.primary,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: busy ? 0.65 : 1,
              }}
            >
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                Save
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
