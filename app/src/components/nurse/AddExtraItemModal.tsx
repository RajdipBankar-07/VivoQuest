import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Check, X } from "lucide-react-native";
import {
  addVisitExtraItem,
  fetchSupplyCatalog,
  SupplyCatalogItem,
  VisitExtraItemRecord,
} from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { nurseTheme } from "../../theme";

export function AddExtraItemModal({
  visible,
  token,
  visitId,
  lang = "en",
  onClose,
  onSaved,
}: {
  visible: boolean;
  token: string;
  visitId: number;
  lang?: AppLang;
  onClose: () => void;
  onSaved: (item: VisitExtraItemRecord) => void;
}) {
  const [catalog, setCatalog] = useState<SupplyCatalogItem[]>([]);
  const [selectedCat, setSelectedCat] = useState<SupplyCatalogItem | null>(null);
  const [isCustom, setIsCustom] = useState(false);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [patientAck, setPatientAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    fetchSupplyCatalog(token).then(setCatalog).catch(() => {});
    setSelectedCat(null);
    setIsCustom(false);
    setName("");
    setQuantity("1");
    setAmount("");
    setReason("");
    setReceiptRef("");
    setPatientAck(false);
    setError("");
  }, [visible, token]);

  async function handleSave() {
    if (busy) return;
    setError("");
    if (!selectedCat && !isCustom) {
      setError("Please select a supply item or choose Custom item.");
      return;
    }
    if (!patientAck) {
      setError(getNurseStr(lang, "patientAgreedCost"));
      return;
    }
    const qty = Math.max(1, Number(quantity) || 1);
    const payload: Record<string, unknown> = selectedCat
      ? {
          catalog_id: selectedCat.id,
          quantity: qty,
          reason: reason.trim(),
          patient_ack: true,
        }
      : {
          name: name.trim(),
          quantity: qty,
          unit_price: Math.max(0, Number(amount) || 0),
          reason: reason.trim(),
          receipt_photo: receiptRef.trim() || null,
          patient_ack: true,
        };

    setBusy(true);
    try {
      const saved = await addVisitExtraItem(token, visitId, payload);
      onSaved(saved);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save extra item");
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
            maxHeight: "88%",
            padding: 20,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: nurseTheme.colors.ink }}>
              {getNurseStr(lang, "addExtraItems")}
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
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {catalog.map((c) => {
                const active = selectedCat?.id === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => {
                      setSelectedCat(c);
                      setIsCustom(false);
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
                      {c.name} · ₹{c.price}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => {
                  setSelectedCat(null);
                  setIsCustom(true);
                }}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: isCustom ? nurseTheme.colors.primary : nurseTheme.colors.line,
                  backgroundColor: isCustom ? nurseTheme.colors.lavender : "#FFFFFF",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: isCustom ? "700" : "600", color: nurseTheme.colors.ink }}>
                  Custom item
                </Text>
              </TouchableOpacity>
            </View>

            {isCustom ? (
              <>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Item name"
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
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="numeric"
                  placeholder="Unit price (₹)"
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
                <TextInput
                  value={receiptRef}
                  onChangeText={setReceiptRef}
                  placeholder="Receipt photo ID (required above limit)"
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
              </>
            ) : null}

            <TextInput
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="numeric"
              placeholder="Quantity"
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

            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Reason"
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

            <TouchableOpacity
              accessibilityLabel={getNurseStr(lang, "patientAgreedCost")}
              onPress={() => setPatientAck((v) => !v)}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 6,
              }}
            >
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 8,
                  borderWidth: 2,
                  borderColor: patientAck ? nurseTheme.colors.primary : nurseTheme.colors.line,
                  backgroundColor: patientAck ? nurseTheme.colors.primary : "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {patientAck ? <Check size={15} color="#FFFFFF" /> : null}
              </View>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: nurseTheme.colors.ink }}>
                {getNurseStr(lang, "patientAgreedCost")}
              </Text>
            </TouchableOpacity>

            {error ? (
              <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.badText }}>
                {error}
              </Text>
            ) : null}

            <TouchableOpacity
              accessibilityLabel="Save extra item"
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
