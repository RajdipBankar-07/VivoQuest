import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { ChevronLeft, MessageSquare, Phone, Users } from "lucide-react-native";
import {
  CoverCandidate,
  fetchCoverCandidates,
  fetchNurseVisits,
  NurseVisit,
  Visit,
} from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { NurseSubScreenHeader } from "../../components/nurse/NurseSubScreenHeader";
import { getInitials } from "../../components/nurse/NurseSyncPill";
import { ProposeTimeSheet } from "../../components/nurse/ProposeTimeSheet";
import { AppLang } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

function parseTimeMinutes(timeStr: string): number | null {
  const m = String(timeStr || "")
    .trim()
    .toUpperCase()
    .match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
  if (!m) return null;
  let hr = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3];
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  return hr * 60 + min;
}

function computeEndTime(startTime: string, durationMin = 60): string {
  const startMin = parseTimeMinutes(startTime);
  if (startMin === null) return startTime;
  const endTotal = startMin + durationMin;
  const eH24 = Math.floor((endTotal % 1440) / 60);
  const eM = endTotal % 60;
  const eAp = eH24 >= 12 ? "PM" : "AM";
  const eH12 = eH24 % 12 || 12;
  return `${eH12}:${String(eM).padStart(2, "0")} ${eAp}`;
}

function isVisitUpcoming(v: NurseVisit): boolean {
  if (v.status === "COMPLETED" || v.status === "CANCELLED") return false;
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
  const vDate = (v.visit_date || "").slice(0, 10);
  if (!vDate || vDate < todayIso) return false;
  if (vDate === todayIso) {
    const startMin = parseTimeMinutes(v.visit_time);
    if (startMin !== null) {
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const endMin = startMin + (v.duration_minutes || 60);
      if (nowMin >= endMin) return false;
    }
  }
  return true;
}

export default function AskCoverNurseScreen({
  token,
  lang = "en",
  initialVisit = null,
  onBack,
  onOpenNurseChat,
  onOpenAdminChat,
  onVisitMoved,
}: {
  token: string;
  lang?: AppLang;
  initialVisit?: NurseVisit | null;
  onBack: () => void;
  onSent?: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onOpenAdminChat?: (prefillText: string) => void;
  onVisitMoved?: (updated: Visit) => void;
}) {
  const [upcomingVisits, setUpcomingVisits] = useState<NurseVisit[]>(
    initialVisit ? [initialVisit] : []
  );
  const [selectedVisit, setSelectedVisit] = useState<NurseVisit | null>(initialVisit);
  const [candidates, setCandidates] = useState<CoverCandidate[]>([]);
  const [filterNearby, setFilterNearby] = useState(true);
  const [filterFree1Hr, setFilterFree1Hr] = useState(true);
  const [filterLang, setFilterLang] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showMoveModal, setShowMoveModal] = useState(false);

  useEffect(() => {
    if (initialVisit) {
      setUpcomingVisits([initialVisit]);
      setSelectedVisit(initialVisit);
      return;
    }
    setLoading(true);
    fetchNurseVisits(token)
      .then((all) => {
        const active = all
          .filter(isVisitUpcoming)
          .sort((a, b) => a.visit_date.localeCompare(b.visit_date));
        setUpcomingVisits(active);
        if (active.length > 0) {
          setSelectedVisit(active[0]);
        } else {
          setSelectedVisit(null);
          setLoading(false);
        }
      })
      .catch(() => {
        setError("We could not load nurses right now. Please try again.");
        setLoading(false);
      });
  }, [token, initialVisit]);

  const loadCandidates = useCallback(async () => {
    if (!selectedVisit) {
      setCandidates([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const list = await fetchCoverCandidates(token, selectedVisit.id);
      setCandidates(list);
    } catch {
      setError("We could not load nurses right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [token, selectedVisit]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  const availableLangs = useMemo(() => {
    const s = new Set<string>();
    for (const c of candidates) {
      for (const l of c.languages || []) {
        if (l) s.add(l);
      }
    }
    return Array.from(s).slice(0, 3);
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    let list = [...candidates];
    if (filterFree1Hr) {
      list = list.filter((c) => (c.free_minutes ?? 120) >= 60);
    }
    if (filterLang) {
      list = list.filter((c) =>
        (c.languages || []).some((l) => l.toLowerCase() === filterLang.toLowerCase())
      );
    }
    if (filterNearby) {
      list.sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999));
    }
    return list;
  }, [candidates, filterFree1Hr, filterLang, filterNearby]);

  function handleMessageAdmin() {
    if (!selectedVisit) {
      onOpenAdminChat?.("Hi Admin, no cover nurse is free for my upcoming visit.");
      return;
    }
    const friendlyD = formatFriendlyDate(selectedVisit.visit_date, lang);
    const endT = computeEndTime(selectedVisit.visit_time, selectedVisit.duration_minutes || 60);
    const prefill = `Hi Admin, no cover nurse is free for my visit on ${friendlyD} (${selectedVisit.visit_time} – ${endT}).`;
    onOpenAdminChat?.(prefill);
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#F5F3FF" }}>
      {/* Fixed Header */}
      <NurseSubScreenHeader title="Ask a cover nurse" onBack={onBack} />

      <ScrollView
        style={{ flex: 1, backgroundColor: "#F5F3FF" }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
      >
        {/* Upcoming Visit Chip(s) */}
        {upcomingVisits.length >= 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {upcomingVisits.map((v) => {
              const active = selectedVisit?.id === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  onPress={() => setSelectedVisit(v)}
                  style={{
                    minHeight: 38,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    backgroundColor: active ? "#FFFFFF" : "#F5F3FF",
                    borderWidth: 1.5,
                    borderColor: active ? "#5B33D6" : nurseTheme.colors.line,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: "700",
                      color: active ? "#5B33D6" : nurseTheme.colors.ink,
                    }}
                  >
                    {formatFriendlyDate(v.visit_date, lang)} · {v.visit_time}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Visit That Needs Cover Card */}
        {selectedVisit ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              padding: 16,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "800", color: "#5B33D6", letterSpacing: 0.8 }}>
              VISIT THAT NEEDS COVER
            </Text>
            <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink, marginTop: 4 }}>
              {formatFriendlyDate(selectedVisit.visit_date, lang)} · {selectedVisit.visit_time} –{" "}
              {computeEndTime(selectedVisit.visit_time, selectedVisit.duration_minutes || 60)}
            </Text>
            <Text style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 4 }}>
              {(selectedVisit.patient_address || "Service area").split(",")[0]} ·{" "}
              {(selectedVisit.template_names || []).join(" · ") || "General · Care visit"}
            </Text>
          </View>
        ) : !loading ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              borderWidth: 1.5,
              borderStyle: "dashed",
              borderColor: "#D6CEF0",
              padding: 24,
              alignItems: "center",
            }}
          >
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: "#EDE7FF",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 10,
              }}
            >
              <Users size={22} color="#5B33D6" />
            </View>
            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink, textAlign: "center" }}>
              No upcoming visits
            </Text>
            <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, textAlign: "center", marginTop: 6 }}>
              You have no upcoming visits that need cover right now.
            </Text>
          </View>
        ) : null}

        {selectedVisit ? (
          <>
            {error ? <ErrorState message={error} onRetry={loadCandidates} /> : null}

            {loading ? (
              <LoadingState count={2} />
            ) : filteredCandidates.length === 0 ? (
              <>
                <View
                  style={{
                    backgroundColor: "#FFFFFF",
                    borderRadius: 22,
                    borderWidth: 1.5,
                    borderStyle: "dashed",
                    borderColor: "#D6CEF0",
                    padding: 24,
                    alignItems: "center",
                  }}
                >
                  <View
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 26,
                      backgroundColor: "#EDE7FF",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: 12,
                    }}
                  >
                    <Users size={24} color="#5B33D6" />
                  </View>
                  <Text
                    style={{
                      fontSize: 17,
                      fontWeight: "800",
                      color: nurseTheme.colors.ink,
                      textAlign: "center",
                    }}
                  >
                    No nurse is free at this time
                  </Text>
                  <Text
                    style={{
                      fontSize: 13.5,
                      color: nurseTheme.colors.muted,
                      textAlign: "center",
                      marginTop: 6,
                      lineHeight: 19,
                    }}
                  >
                    No nurse in this area is free on {formatFriendlyDate(selectedVisit.visit_date, lang)} between{" "}
                    {selectedVisit.visit_time} and{" "}
                    {computeEndTime(selectedVisit.visit_time, selectedVisit.duration_minutes || 60)}. Tell the admin,
                    and move the visit to another day.
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleMessageAdmin}
                  style={{
                    minHeight: 50,
                    borderRadius: 25,
                    backgroundColor: "#5B33D6",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15.5, fontWeight: "700", color: "#FFFFFF" }}>
                    Message the admin
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowMoveModal(true)}
                  style={{
                    minHeight: 50,
                    borderRadius: 25,
                    backgroundColor: "#FFFFFF",
                    borderWidth: 1.5,
                    borderColor: "#D6CEF0",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15.5, fontWeight: "700", color: "#5B33D6" }}>
                    Move visit to another day
                  </Text>
                </TouchableOpacity>

                <View
                  style={{
                    backgroundColor: "#EDE7FF",
                    borderRadius: 16,
                    padding: 14,
                  }}
                >
                  <Text style={{ fontSize: 12.5, color: "#4520B8", lineHeight: 18 }}>
                    The admin is told when you move a visit. The patient is asked to confirm the new day.
                  </Text>
                </View>
              </>
            ) : (
              <>
                <Text style={{ fontSize: 11.5, fontWeight: "800", color: nurseTheme.colors.muted, letterSpacing: 0.8 }}>
                  NURSES WHO ARE FREE AT THAT TIME
                </Text>

                {/* Filter Chips */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => setFilterNearby((v) => !v)}
                    style={{
                      minHeight: 36,
                      paddingHorizontal: 14,
                      borderRadius: 999,
                      backgroundColor: filterNearby ? "#EDE7FF" : "#FFFFFF",
                      borderWidth: 1.5,
                      borderColor: filterNearby ? "#5B33D6" : nurseTheme.colors.line,
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: "700",
                        color: filterNearby ? "#5B33D6" : nurseTheme.colors.ink,
                      }}
                    >
                      Nearby
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setFilterFree1Hr((v) => !v)}
                    style={{
                      minHeight: 36,
                      paddingHorizontal: 14,
                      borderRadius: 999,
                      backgroundColor: filterFree1Hr ? "#EDE7FF" : "#FFFFFF",
                      borderWidth: 1.5,
                      borderColor: filterFree1Hr ? "#5B33D6" : nurseTheme.colors.line,
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: "700",
                        color: filterFree1Hr ? "#5B33D6" : nurseTheme.colors.ink,
                      }}
                    >
                      Free 1 hr or more
                    </Text>
                  </TouchableOpacity>

                  {availableLangs.map((l) => {
                    const active = filterLang === l;
                    return (
                      <TouchableOpacity
                        key={l}
                        onPress={() => setFilterLang(active ? "" : l)}
                        style={{
                          minHeight: 36,
                          paddingHorizontal: 14,
                          borderRadius: 999,
                          backgroundColor: active ? "#EDE7FF" : "#FFFFFF",
                          borderWidth: 1.5,
                          borderColor: active ? "#5B33D6" : nurseTheme.colors.line,
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: "700",
                            color: active ? "#5B33D6" : nurseTheme.colors.ink,
                          }}
                        >
                          Speaks {l}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <View style={{ gap: 12 }}>
                  {filteredCandidates.map((c) => {
                    const name = c.display_name || c.first_name;
                    const langs = (c.languages || []).join(", ");
                    const place = c.city || c.area || "Mumbai";

                    return (
                      <View
                        key={c.nurse_id}
                        style={{
                          backgroundColor: "#FFFFFF",
                          borderRadius: 22,
                          padding: 16,
                          borderWidth: 1,
                          borderColor: nurseTheme.colors.line,
                          ...nurseTheme.shadow.card,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                          <View
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 22,
                              backgroundColor: "#EDE7FF",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ fontSize: 14, fontWeight: "800", color: "#5B33D6" }}>
                              {getInitials(name)}
                            </Text>
                          </View>

                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                              {name}
                            </Text>
                            <Text numberOfLines={1} style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                              {place}
                              {langs ? ` · ${langs}` : ""}
                            </Text>
                            {c.phone ? (
                              <Text
                                numberOfLines={1}
                                style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.ink, marginTop: 2 }}
                              >
                                {c.phone}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        {c.free_window ? (
                          <View
                            style={{
                              alignSelf: "flex-start",
                              marginTop: 10,
                              backgroundColor: "#E6F6EC",
                              borderRadius: 999,
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: "700", color: "#14693A" }}>
                              {c.free_window}
                            </Text>
                          </View>
                        ) : null}

                        {/* Call & Message only */}
                        <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                          <TouchableOpacity
                            disabled={!c.phone}
                            onPress={() => {
                              if (c.phone) Linking.openURL(`tel:${c.phone}`).catch(() => {});
                            }}
                            style={{
                              flex: 1,
                              minHeight: 42,
                              borderRadius: 14,
                              backgroundColor: "#FFFFFF",
                              borderWidth: 1.5,
                              borderColor: "#D6CEF0",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 6,
                              opacity: c.phone ? 1 : 0.45,
                            }}
                          >
                            <Phone size={15} color="#5B33D6" strokeWidth={2.2} />
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#5B33D6" }}>Call</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() =>
                              onOpenNurseChat?.(
                                c.nurse_id,
                                null,
                                selectedVisit.id,
                                name,
                                selectedVisit.visit_date
                              )
                            }
                            style={{
                              flex: 1,
                              minHeight: 42,
                              borderRadius: 14,
                              backgroundColor: "#5B33D6",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 6,
                            }}
                          >
                            <MessageSquare size={15} color="#FFFFFF" strokeWidth={2.2} />
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>Message</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Info Box */}
                <View
                  style={{
                    backgroundColor: "#EDE7FF",
                    borderRadius: 16,
                    padding: 14,
                  }}
                >
                  <Text style={{ fontSize: 12.5, color: "#4520B8", lineHeight: 18 }}>
                    Tap Message to talk to a nurse. You can assign the visit to her from the chat. Before she
                    accepts, she sees only the date, time, area and visit type. The admin is told about every
                    request.
                  </Text>
                </View>
              </>
            )}
          </>
        ) : null}
      </ScrollView>

      {selectedVisit ? (
        <ProposeTimeSheet
          visible={showMoveModal}
          token={token}
          visit={selectedVisit}
          lang={lang}
          onClose={() => setShowMoveModal(false)}
          onProposed={(updated) => {
            setShowMoveModal(false);
            onVisitMoved?.(updated);
            onBack();
          }}
        />
      ) : null}
    </View>
  );
}
