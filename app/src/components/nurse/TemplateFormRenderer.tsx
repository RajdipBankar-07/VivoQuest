import React from "react";
import { Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { AlertTriangle, Camera, Check } from "lucide-react-native";
import { CareTemplateField, ClinicalThreshold } from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";

export type FormValuesMap = Record<string, string | string[]>;

export function isFieldVisible(field: CareTemplateField, values: FormValuesMap): boolean {
  const cond = field.show_if;
  if (!cond) return true;
  const targetVal = values[cond.key];
  const strVal = Array.isArray(targetVal) ? targetVal.join(",") : String(targetVal ?? "");
  const op = cond.op || "eq";
  if (op === "eq") {
    return strVal.trim().toLowerCase() === String(cond.value ?? "").trim().toLowerCase();
  }
  return true;
}

export function getRangeError(
  field: CareTemplateField,
  rawVal: string | string[] | undefined,
  tempUnit: "F" | "C"
): string | null {
  if (rawVal === undefined || Array.isArray(rawVal) || !rawVal.trim()) return null;
  if (field.type !== "number" && field.type !== "scale") return null;

  const num = Number(rawVal);
  if (Number.isNaN(num)) return `${field.label} must be a number`;

  if (field.key === "temperature") {
    if (tempUnit === "F" && (num < 85 || num > 112)) {
      return "Body temperature must be between 85 and 112 °F";
    }
    if (tempUnit === "C" && (num < 30 || num > 45)) {
      return "Body temperature must be between 30 and 45 °C";
    }
    return null;
  }

  if (field.min !== undefined && num < field.min) {
    return `${field.label} must be at least ${field.min}`;
  }
  if (field.max !== undefined && num > field.max) {
    return `${field.label} must be at most ${field.max}`;
  }
  return null;
}

export function isOutsideThreshold(
  field: CareTemplateField,
  rawVal: string | string[] | undefined,
  thresholds: ClinicalThreshold[],
  tempUnit: "F" | "C"
): boolean {
  if (rawVal === undefined || Array.isArray(rawVal) || !rawVal.trim()) return false;
  const num = Number(rawVal);

  // Check doctor-configured /clinical-thresholds first for numeric vitals
  if (!Number.isNaN(num) && thresholds.length > 0) {
    const keyMap: Record<string, string> = {
      bp_systolic: "bp_systolic",
      bp_diastolic: "bp_diastolic",
      pulse: "pulse",
      spo2: "spo2",
      blood_sugar: "blood_sugar",
      temperature: "temperature",
    };
    const tKey = keyMap[field.key];
    const cfg = tKey ? thresholds.find((t) => t.vital_key === tKey) : undefined;
    if (cfg) {
      let checkNum = num;
      if (field.key === "temperature" && tempUnit === "C") {
        checkNum = (num * 9) / 5 + 32;
      }
      if (cfg.low_threshold !== null && checkNum < cfg.low_threshold) return true;
      if (cfg.high_threshold !== null && checkNum > cfg.high_threshold) return true;
      return false;
    }
  }

  // Fallback to field's highlight_rule
  const rule = field.highlight_rule;
  if (!rule) return false;
  if (rule.op === "eq") {
    return rawVal.trim().toLowerCase() === String(rule.value).trim().toLowerCase();
  }
  if (Number.isNaN(num)) return false;
  const target = Number(rule.value);
  if (rule.op === "gte") return num >= target;
  if (rule.op === "lte") return num <= target;
  return false;
}

export function validateFieldsGroup(
  fields: CareTemplateField[],
  values: FormValuesMap,
  tempUnit: "F" | "C"
): string | null {
  for (const f of fields) {
    if (!isFieldVisible(f, values)) continue;
    if (f.type === "photo") continue;
    const raw = values[f.key];
    const empty =
      raw === undefined ||
      (Array.isArray(raw) ? raw.length === 0 : raw.trim() === "");
    if (f.required && empty) {
      return `${f.label} is required.`;
    }
    const rangeErr = getRangeError(f, raw, tempUnit);
    if (rangeErr) return rangeErr;
  }

  if (values.bp_systolic && values.bp_diastolic) {
    const sys = Number(values.bp_systolic);
    const dia = Number(values.bp_diastolic);
    if (!Number.isNaN(sys) && !Number.isNaN(dia) && dia >= sys) {
      return "BP diastolic must be lower than BP systolic.";
    }
  }
  return null;
}

const KNOWN_TYPES = new Set([
  "number",
  "scale",
  "yes_no",
  "choice",
  "single_select",
  "multi_select",
  "checklist",
  "short_text",
  "long_text",
  "text",
  "photo",
]);

export function TemplateFormRenderer({
  fields,
  values,
  onChangeValue,
  tempUnit,
  onChangeTempUnit,
  thresholds = [],
  lang = "en",
  photoCount = 0,
  onPickPhoto,
}: {
  fields: CareTemplateField[];
  values: FormValuesMap;
  onChangeValue: (key: string, val: string | string[]) => void;
  tempUnit: "F" | "C";
  onChangeTempUnit?: (unit: "F" | "C") => void;
  thresholds?: ClinicalThreshold[];
  lang?: AppLang;
  photoCount?: number;
  onPickPhoto?: () => void;
}) {
  return (
    <View>
      {fields.map((field) => {
        if (!isFieldVisible(field, values)) return null;
        const val = values[field.key];
        const strVal = Array.isArray(val) ? "" : String(val ?? "");
        const rangeErr = getRangeError(field, val, tempUnit);
        const outside = !rangeErr && isOutsideThreshold(field, val, thresholds, tempUnit);

        if (!KNOWN_TYPES.has(field.type)) {
          console.warn(`Unknown template field type: ${field.type} (key=${field.key})`);
        }

        // Checklist row
        if (field.type === "checklist") {
          const checked = strVal === "yes";
          return (
            <TouchableOpacity
              key={field.key}
              onPress={() => onChangeValue(field.key, checked ? "no" : "yes")}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 14,
                minHeight: 56,
                borderBottomWidth: 1,
                borderBottomColor: nurseTheme.colors.line,
              }}
            >
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  borderWidth: 2,
                  borderColor: checked ? nurseTheme.colors.primary : nurseTheme.colors.line,
                  backgroundColor: checked ? nurseTheme.colors.primary : "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {checked ? <Check size={16} color="#FFFFFF" strokeWidth={2.6} /> : null}
              </View>
              <Text
                style={{
                  flex: 1,
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "semibold"),
                  fontWeight: "600",
                  color: nurseTheme.colors.ink,
                }}
              >
                {field.label}
              </Text>
              {field.required ? (
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.lavender,
                    borderRadius: nurseTheme.radii.pill,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: nurseTheme.colors.primary,
                    }}
                  >
                    Required
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        }

        // Yes / No toggle row
        if (field.type === "yes_no") {
          const isYes = strVal === "yes";
          return (
            <View
              key={field.key}
              style={{
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: nurseTheme.colors.line,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  minHeight: 48,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 16,
                      fontFamily: getNurseFont(lang, "semibold"),
                      fontWeight: "600",
                      color: nurseTheme.colors.ink,
                    }}
                  >
                    {field.label}
                    {field.required ? " *" : ""}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13.5,
                      color: nurseTheme.colors.muted,
                      marginTop: 2,
                    }}
                  >
                    {strVal === "yes" ? "Yes" : strVal === "no" ? "No" : "Not selected"}
                  </Text>
                </View>
                <Switch
                  value={isYes}
                  onValueChange={(next) => onChangeValue(field.key, next ? "yes" : "no")}
                  trackColor={{ false: nurseTheme.colors.line, true: nurseTheme.colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
              {outside ? (
                <Text style={{ fontSize: 13, color: nurseTheme.colors.warnText, fontWeight: "600", marginTop: 4 }}>
                  {getNurseStr(lang, "outsideThresholds")}
                </Text>
              ) : null}
            </View>
          );
        }

        // Scale 0-10
        if (field.type === "scale") {
          const min = field.min ?? 0;
          const max = field.max ?? 10;
          const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
          return (
            <View key={field.key} style={{ marginBottom: 16 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  marginBottom: 8,
                }}
              >
                {field.label}
                {field.required ? " *" : ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {nums.map((n) => {
                  const active = strVal === String(n);
                  return (
                    <TouchableOpacity
                      key={n}
                      onPress={() => onChangeValue(field.key, String(n))}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 12,
                        backgroundColor: active ? nurseTheme.colors.primary : nurseTheme.colors.surface,
                        borderWidth: 1,
                        borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                        }}
                      >
                        {n}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {outside ? (
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.warnText, fontWeight: "600", marginTop: 6 }}>
                  {getNurseStr(lang, "outsideThresholds")}
                </Text>
              ) : null}
            </View>
          );
        }

        // Single select / choice
        if (field.type === "choice" || field.type === "single_select") {
          const choices = field.choices || [];
          return (
            <View key={field.key} style={{ marginBottom: 16 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  marginBottom: 8,
                }}
              >
                {field.label}
                {field.required ? " *" : ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {choices.map((c) => {
                  const active = strVal === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      onPress={() => onChangeValue(field.key, c)}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 14,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: active ? nurseTheme.colors.primary : nurseTheme.colors.background,
                        borderWidth: 1,
                        borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, "semibold"),
                          fontWeight: "600",
                          color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                        }}
                      >
                        {c.replace(/_/g, " ")}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {outside ? (
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.warnText, fontWeight: "600", marginTop: 6 }}>
                  {getNurseStr(lang, "outsideThresholds")}
                </Text>
              ) : null}
            </View>
          );
        }

        // Multi select
        if (field.type === "multi_select") {
          const selected = Array.isArray(val) ? val : [];
          const choices = field.choices || [];
          return (
            <View key={field.key} style={{ marginBottom: 16 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  marginBottom: 8,
                }}
              >
                {field.label}
                {field.required ? " *" : ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {choices.map((c) => {
                  const active = selected.includes(c);
                  return (
                    <TouchableOpacity
                      key={c}
                      onPress={() => {
                        const next = active
                          ? selected.filter((x) => x !== c)
                          : [...selected, c];
                        onChangeValue(field.key, next);
                      }}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 14,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: active ? nurseTheme.colors.lavender : nurseTheme.colors.background,
                        borderWidth: 1,
                        borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, active ? "bold" : "medium"),
                          fontWeight: active ? "700" : "500",
                          color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                        }}
                      >
                        {c.replace(/_/g, " ")}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          );
        }

        // Photo trigger field
        if (field.type === "photo") {
          const maxPhotos = field.max_photos ?? 3;
          return (
            <View key={field.key} style={{ marginBottom: 16 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  marginBottom: 8,
                }}
              >
                {field.label} ({photoCount}/{maxPhotos})
              </Text>
              {onPickPhoto ? (
                <TouchableOpacity
                  onPress={onPickPhoto}
                  style={{
                    minHeight: 48,
                    borderRadius: nurseTheme.radii.control,
                    backgroundColor: nurseTheme.colors.lavender,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  <Camera size={18} color={nurseTheme.colors.primary} />
                  <Text
                    style={{
                      fontSize: 15,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: nurseTheme.colors.primary,
                    }}
                  >
                    Add photo
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }

        // Number or Text (including short_text, long_text, unknown fallback)
        const isNum = field.type === "number";
        const isLong = field.type === "long_text";
        const unitLabel =
          field.key === "temperature" ? `°${tempUnit}` : field.unit ? field.unit : "";

        return (
          <View key={field.key} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  flex: 1,
                }}
              >
                {field.label}
                {unitLabel ? ` (${unitLabel})` : ""}
                {field.required ? " *" : ""}
              </Text>
              {field.key === "temperature" && onChangeTempUnit ? (
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {(["F", "C"] as const).map((u) => (
                    <TouchableOpacity
                      key={u}
                      onPress={() => onChangeTempUnit(u)}
                      style={{
                        minWidth: 40,
                        minHeight: 36,
                        borderRadius: 10,
                        backgroundColor: tempUnit === u ? nurseTheme.colors.primary : nurseTheme.colors.lavender,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: "700",
                          color: tempUnit === u ? "#FFFFFF" : nurseTheme.colors.primary,
                        }}
                      >
                        °{u}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>

            <TextInput
              value={strVal}
              onChangeText={(txt) => onChangeValue(field.key, txt)}
              keyboardType={isNum ? "decimal-pad" : "default"}
              multiline={isLong}
              numberOfLines={isLong ? 4 : 1}
              placeholder={
                isNum && field.min !== undefined && field.max !== undefined
                  ? `${field.min} – ${field.max}`
                  : "Enter value"
              }
              placeholderTextColor={nurseTheme.colors.muted}
              style={{
                backgroundColor: nurseTheme.colors.background,
                borderWidth: 1,
                borderColor: rangeErr
                  ? nurseTheme.colors.badText
                  : outside
                  ? nurseTheme.colors.warnText
                  : nurseTheme.colors.line,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontSize: 16,
                minHeight: isLong ? 100 : 48,
                textAlignVertical: isLong ? "top" : "center",
                color: nurseTheme.colors.ink,
              }}
            />

            {rangeErr ? (
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.badText, fontWeight: "600", marginTop: 4 }}>
                {rangeErr}
              </Text>
            ) : outside ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                <AlertTriangle size={14} color={nurseTheme.colors.warnText} />
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.warnText, fontWeight: "600", flex: 1 }}>
                  {getNurseStr(lang, "outsideThresholds")}
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
