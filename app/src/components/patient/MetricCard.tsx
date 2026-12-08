import React from "react";
import { Platform, Text, View } from "react-native";
import Svg, { Circle as SvgCircle, Path } from "react-native-svg";
import {
  HealthMetricItem,
  HealthMetricReading,
  PatientTrendsResponse,
  TrendPoint,
} from "../../api";
import { AppLang } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const COLORS = {
  cardBg: "#FFFFFF",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  primary: "#5B33D6",
  accent: "#6D42E8",
  text: "#1E1540",
  textSecondary: "#5B5478",
  reviewText: "#A31F18",
  reviewBg: "#FDE8E6",
  urgentDot: "#B3261E",
  normalBar: "#A7DFBE",
  trackBar: "#EDE7FF",
  confirmedText: "#14693A",
  confirmedBg: "#E6F6EC",
  divider: "#EFEAF8",
};

const FONT_FAMILY = Platform.select({
  web: "'Plus Jakarta Sans', 'Google Sans Flex', 'Google Sans', 'Roboto Flex', 'Segoe UI', Arial, sans-serif",
  default: theme.typography.fontFamily,
});

const CARD_SHADOW = {
  shadowColor: "#3F1FA8",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.08,
  shadowRadius: 16,
  elevation: 3,
} as const;

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
}

export function isMetricOutOfRange(metric: HealthMetricItem): boolean {
  if (metric.needsReview !== undefined) return Boolean(metric.needsReview);
  if (metric.readings.length === 0) return false;
  if (metric.normalMin === null && metric.normalMax === null) return false;
  const latest = metric.readings[metric.readings.length - 1];
  const val = toNum(latest.value);
  if (val === null) return false;
  if (metric.normalMin !== null && val < metric.normalMin) return true;
  if (metric.normalMax !== null && val > metric.normalMax) return true;
  return false;
}

function MiniTrendLine({
  readings,
  normalMin,
  normalMax,
}: {
  readings: HealthMetricReading[];
  normalMin: number | null;
  normalMax: number | null;
}) {
  const numeric = readings
    .map((r) => toNum(r.value))
    .filter((v): v is number => v !== null);
  if (numeric.length < 3) return null;

  const w = 132;
  const h = 34;
  const padX = 6;
  const padY = 6;
  const minVal = Math.min(...numeric);
  const maxVal = Math.max(...numeric);
  const span = maxVal - minVal || 1;

  const pts = numeric.map((val, idx) => {
    const x = padX + (idx / (numeric.length - 1)) * (w - padX * 2);
    const y = h - padY - ((val - minVal) / span) * (h - padY * 2);
    const outOfRange =
      (normalMin !== null && val < normalMin) ||
      (normalMax !== null && val > normalMax);
    return { x, y, outOfRange };
  });

  const d = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  return (
    <View style={{ marginTop: 8 }}>
      <Svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`}>
        <Path d={d} stroke={COLORS.accent} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <SvgCircle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === pts.length - 1 ? 3.5 : 2.5}
            fill={p.outOfRange ? COLORS.urgentDot : COLORS.accent}
          />
        ))}
      </Svg>
    </View>
  );
}

function NormalRangeBar({
  value,
  normalMin,
  normalMax,
  outOfRange,
}: {
  value: number;
  normalMin: number;
  normalMax: number;
  outOfRange: boolean;
}) {
  const span = normalMax - normalMin || 1;
  const displayMin = normalMin - span * 0.35;
  const displayMax = normalMax + span * 0.35;
  const displaySpan = displayMax - displayMin || 1;

  const greenLeftPct = Math.max(0, Math.min(100, ((normalMin - displayMin) / displaySpan) * 100));
  const greenWidthPct = Math.max(10, Math.min(100 - greenLeftPct, ((normalMax - normalMin) / displaySpan) * 100));
  const markerPct = Math.max(4, Math.min(96, ((value - displayMin) / displaySpan) * 100));

  return (
    <View style={{ marginTop: 10, marginBottom: 6 }}>
      <View
        style={{
          height: 8,
          borderRadius: 4,
          backgroundColor: COLORS.trackBar,
          overflow: "visible",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: `${greenLeftPct}%`,
            width: `${greenWidthPct}%`,
            height: 8,
            borderRadius: 4,
            backgroundColor: COLORS.normalBar,
          }}
        />
        <View
          style={{
            position: "absolute",
            left: `${markerPct}%`,
            marginLeft: -6,
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: outOfRange ? COLORS.urgentDot : COLORS.primary,
            borderWidth: 2,
            borderColor: "#FFFFFF",
          }}
        />
      </View>
    </View>
  );
}

export function MetricCard({
  metric,
  lang = "en",
}: {
  metric: HealthMetricItem;
  lang?: AppLang;
}) {
  const readings = metric.readings || [];
  const latest = readings.length > 0 ? readings[readings.length - 1] : null;
  const prev = readings.length >= 2 ? readings[readings.length - 2] : null;
  const needsReview = isMetricOutOfRange(metric);
  const hasRange = metric.normalMin !== null && metric.normalMax !== null;
  const latestDateLabel = latest?.date ? formatFriendlyDate(latest.date, lang) : "";

  const latestNum = latest ? toNum(latest.value) : null;
  const prevNum = prev ? toNum(prev.value) : null;
  const delta = latestNum !== null && prevNum !== null ? latestNum - prevNum : null;

  const deltaPrefix = delta !== null ? (delta > 0 ? "↑ +" : delta < 0 ? "↓ " : "• ") : "";
  const deltaText =
    delta !== null
      ? `${deltaPrefix}${formatNum(delta)}${metric.unit ? ` ${metric.unit}` : ""} since last visit`
      : null;

  // PAIR TYPE (full-width card)
  if (metric.type === "pair") {
    const secNum = latest ? toNum(latest.secondaryValue) : null;
    const prevSecNum = prev ? toNum(prev.secondaryValue) : null;
    const secDelta = secNum !== null && prevSecNum !== null ? secNum - prevSecNum : null;

    const pairDeltaText =
      delta !== null && secDelta !== null
        ? `${delta >= 0 ? "↑ " : "↓ "}${delta >= 0 ? "+" : ""}${formatNum(delta)} / ${secDelta >= 0 ? "+" : ""}${formatNum(secDelta)}${metric.unit ? ` ${metric.unit}` : ""} since last visit`
        : deltaText;

    const leftLabel = metric.pairLabels?.[0] || "Primary";
    const rightLabel = metric.pairLabels?.[1] || "Secondary";

    return (
      <View
        style={{
          width: "100%",
          backgroundColor: COLORS.cardBg,
          borderRadius: 24,
          padding: 16,
          ...CARD_SHADOW,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <Text
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 11.5,
              fontWeight: "700",
              color: COLORS.textSecondary,
              letterSpacing: 0.7,
              textTransform: "uppercase",
              flex: 1,
            }}
          >
            {metric.label}
          </Text>
          {latestDateLabel ? (
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, fontWeight: "500", color: COLORS.textSecondary }}>
              {latestDateLabel}
            </Text>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 28, fontWeight: "800", color: COLORS.text }}>
              {latest ? `${latest.value ?? "—"}${latest.secondaryValue != null ? `/${latest.secondaryValue}` : ""}` : "—"}
            </Text>
            {metric.unit ? (
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "600", color: COLORS.textSecondary }}>
                {metric.unit}
              </Text>
            ) : null}
          </View>

          {needsReview ? (
            <View
              style={{
                backgroundColor: COLORS.reviewBg,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, fontWeight: "700", color: COLORS.reviewText }}>
                Review
              </Text>
            </View>
          ) : null}
        </View>

        {pairDeltaText ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, fontWeight: "600", color: COLORS.primary, marginTop: 4 }}>
            {pairDeltaText}
          </Text>
        ) : null}

        <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1, backgroundColor: COLORS.pageBg, borderRadius: 14, padding: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.accent }} />
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, fontWeight: "600", color: COLORS.textSecondary }}>
                {leftLabel}
              </Text>
            </View>
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "800", color: COLORS.text, marginTop: 4 }}>
              {latest?.value ?? "—"}
            </Text>
          </View>

          <View style={{ flex: 1, backgroundColor: COLORS.pageBg, borderRadius: 14, padding: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  borderWidth: 1.5,
                  borderColor: COLORS.accent,
                  backgroundColor: "transparent",
                }}
              />
              <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, fontWeight: "600", color: COLORS.textSecondary }}>
                {rightLabel}
              </Text>
            </View>
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 18, fontWeight: "800", color: COLORS.text, marginTop: 4 }}>
              {latest?.secondaryValue ?? "—"}
            </Text>
          </View>
        </View>

        {readings.length >= 3 ? (
          <MiniTrendLine readings={readings} normalMin={metric.normalMin} normalMax={metric.normalMax} />
        ) : null}

        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary, marginTop: 10 }}>
          {[
            hasRange
              ? `Normal range ${metric.normalMin}–${metric.normalMax}${
                  metric.secondaryNormalMin != null && metric.secondaryNormalMax != null
                    ? ` / ${metric.secondaryNormalMin}–${metric.secondaryNormalMax}`
                    : ""
                }`
              : "Normal range: set by your care team",
            readings.length === 1 ? "First reading" : `${readings.length} readings`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
    );
  }

  // YES/NO TYPE
  if (metric.type === "yesno") {
    const raw = latest?.value;
    const isYes = raw === true || String(raw).toLowerCase() === "yes" || String(raw) === "1";
    const hasVal = latest && raw !== null && raw !== undefined && String(raw).trim() !== "";

    return (
      <View
        style={{
          flex: 1,
          backgroundColor: COLORS.cardBg,
          borderRadius: 24,
          padding: 14,
          ...CARD_SHADOW,
        }}
      >
        <Text
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: 11.5,
            fontWeight: "700",
            color: COLORS.textSecondary,
            letterSpacing: 0.6,
            textTransform: "uppercase",
          }}
        >
          {metric.label}
        </Text>
        {latestDateLabel ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 }}>
            {latestDateLabel}
          </Text>
        ) : null}

        <View
          style={{
            alignSelf: "flex-start",
            marginTop: 12,
            backgroundColor: !hasVal ? COLORS.lightPurple : isYes ? COLORS.confirmedBg : COLORS.lightPurple,
            borderRadius: 16,
            paddingHorizontal: 16,
            paddingVertical: 8,
          }}
        >
          <Text
            style={{
              fontFamily: FONT_FAMILY,
              fontSize: 18,
              fontWeight: "800",
              color: !hasVal ? COLORS.textSecondary : isYes ? COLORS.confirmedText : COLORS.primary,
            }}
          >
            {!hasVal ? "—" : isYes ? "Yes" : "No"}
          </Text>
        </View>

        {prev ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary, marginTop: 10 }}>
            Previous {String(prev.value)}
          </Text>
        ) : (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary, marginTop: 10 }}>
            {readings.length} {readings.length === 1 ? "reading" : "readings"}
          </Text>
        )}
      </View>
    );
  }

  // SCALE TYPE (e.g. pain 0-10)
  if (metric.type === "scale") {
    const maxScale = metric.scaleMax ?? metric.normalMax ?? 10;
    const val = latestNum ?? 0;
    const segments = 10;
    const filled = Math.max(0, Math.min(segments, Math.round((val / (maxScale || 10)) * segments)));

    return (
      <View
        style={{
          flex: 1,
          backgroundColor: COLORS.cardBg,
          borderRadius: 24,
          padding: 14,
          ...CARD_SHADOW,
        }}
      >
        <Text
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: 11.5,
            fontWeight: "700",
            color: COLORS.textSecondary,
            letterSpacing: 0.6,
            textTransform: "uppercase",
          }}
        >
          {metric.label}
        </Text>
        {latestDateLabel ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 }}>
            {latestDateLabel}
          </Text>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 8 }}>
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 26, fontWeight: "800", color: COLORS.text }}>
            {latestNum !== null ? formatNum(latestNum) : "—"}
          </Text>
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 13, fontWeight: "600", color: COLORS.textSecondary }}>
            / {maxScale}{metric.unit ? ` ${metric.unit}` : ""}
          </Text>
        </View>

        {needsReview ? (
          <View
            style={{
              alignSelf: "flex-start",
              backgroundColor: COLORS.reviewBg,
              borderRadius: 999,
              paddingHorizontal: 9,
              paddingVertical: 3,
              marginTop: 6,
            }}
          >
            <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11, fontWeight: "700", color: COLORS.reviewText }}>
              Review
            </Text>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", gap: 3, marginTop: 10 }}>
          {Array.from({ length: segments }).map((_, idx) => (
            <View
              key={idx}
              style={{
                flex: 1,
                height: 7,
                borderRadius: 3.5,
                backgroundColor: idx < filled ? (needsReview ? COLORS.urgentDot : COLORS.accent) : COLORS.trackBar,
              }}
            />
          ))}
        </View>

        {readings.length >= 3 ? (
          <MiniTrendLine readings={readings} normalMin={metric.normalMin} normalMax={metric.normalMax} />
        ) : prev ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12, color: COLORS.textSecondary, marginTop: 8 }}>
            Previous {prev.value} / {maxScale}
          </Text>
        ) : null}
      </View>
    );
  }

  // SINGLE & RANGE TYPES
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: COLORS.cardBg,
        borderRadius: 24,
        padding: 14,
        ...CARD_SHADOW,
      }}
    >
      <Text
        style={{
          fontFamily: FONT_FAMILY,
          fontSize: 11.5,
          fontWeight: "700",
          color: COLORS.textSecondary,
          letterSpacing: 0.6,
          textTransform: "uppercase",
        }}
      >
        {metric.label}
      </Text>
      {latestDateLabel ? (
        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 }}>
          {latestDateLabel}
        </Text>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 8 }}>
        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 26, fontWeight: "800", color: COLORS.text }}>
          {latest ? String(latest.value ?? "—") : "—"}
        </Text>
        {metric.unit ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 12.5, fontWeight: "600", color: COLORS.textSecondary }}>
            {metric.unit}
          </Text>
        ) : null}
      </View>

      {needsReview ? (
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: COLORS.reviewBg,
            borderRadius: 999,
            paddingHorizontal: 9,
            paddingVertical: 3,
            marginTop: 6,
          }}
        >
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11, fontWeight: "700", color: COLORS.reviewText }}>
            Review
          </Text>
        </View>
      ) : null}

      {deltaText ? (
        <Text
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: 12,
            fontWeight: "600",
            color: COLORS.primary,
            marginTop: 8,
            lineHeight: 16,
          }}
        >
          {deltaText}
        </Text>
      ) : null}

      {(metric.type === "range" || metric.type === "single" || metric.type === "scale") && hasRange && latestNum !== null ? (
        <NormalRangeBar
          value={latestNum}
          normalMin={metric.normalMin as number}
          normalMax={metric.normalMax as number}
          outOfRange={needsReview}
        />
      ) : null}

      {readings.length >= 3 ? (
        <MiniTrendLine readings={readings} normalMin={metric.normalMin} normalMax={metric.normalMax} />
      ) : null}

      <View style={{ marginTop: 8, gap: 2 }}>
        {metric.measuredThisVisit === false || readings.length === 0 ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary }}>
            Not measured this visit
          </Text>
        ) : readings.length === 1 ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary }}>
            First reading
          </Text>
        ) : null}
        <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary }}>
          {hasRange
            ? `Normal range ${metric.normalMin}–${metric.normalMax}`
            : "Normal range: set by your care team"}
        </Text>
        {prev ? (
          <Text style={{ fontFamily: FONT_FAMILY, fontSize: 11.5, color: COLORS.textSecondary }}>
            Last visit {prev.value}{metric.unit ? ` ${metric.unit}` : ""}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Adapter: uses backend `trends.metrics` directly when provided, or converts
 * `trends.points` + `trends.normal_ranges` + `trends.comparisons` into the
 * data-driven `HealthMetricItem[]` format.
 */
export function buildMetricsFromTrends(trends: PatientTrendsResponse | null): HealthMetricItem[] {
  if (!trends) return [];
  if (Array.isArray(trends.metrics) && trends.metrics.length > 0) {
    return trends.metrics;
  }

  const pts = [...(trends.points || [])].sort((a, b) => (a.visit_date || "").localeCompare(b.visit_date || ""));
  if (pts.length === 0) return [];

  const nr = trends.normal_ranges || {};
  const cmpByKey = new Map((trends.comparisons || []).map((c) => [c.vital_key, c]));

  const extractReadings = (
    getter: (p: TrendPoint) => number | null,
    secGetter?: (p: TrendPoint) => number | null
  ): HealthMetricReading[] => {
    const out: HealthMetricReading[] = [];
    for (const p of pts) {
      const val = getter(p);
      if (val !== null && val !== undefined) {
        out.push({
          value: val,
          secondaryValue: secGetter ? secGetter(p) : undefined,
          date: p.visit_date,
        });
      }
    }
    return out;
  };

  const candidates: (HealthMetricItem | null)[] = [
    (() => {
      const r = extractReadings((p) => p.bp_systolic, (p) => p.bp_diastolic);
      if (r.length === 0) return null;
      const sysRange = nr.bp_systolic;
      const cmpSys = cmpByKey.get("bp_systolic");
      const cmpDia = cmpByKey.get("bp_diastolic");
      const needsReview =
        cmpSys?.status === "review" || cmpSys?.status === "urgent" ||
        cmpDia?.status === "review" || cmpDia?.status === "urgent";
      return {
        key: "bp",
        label: "Blood Pressure",
        unit: "mmHg",
        type: "pair",
        normalMin: sysRange?.min ?? null,
        normalMax: sysRange?.max ?? null,
        pairLabels: ["Systolic", "Diastolic"],
        needsReview,
        readings: r,
      };
    })(),
    (() => {
      const r = extractReadings((p) => p.spo2_num);
      if (r.length === 0) return null;
      const rng = nr.spo2_num;
      const cmp = cmpByKey.get("spo2");
      return {
        key: "spo2",
        label: "SpO2",
        unit: "%",
        type: rng ? "range" : "single",
        normalMin: rng?.min ?? null,
        normalMax: rng?.max ?? null,
        needsReview: cmp?.status === "review" || cmp?.status === "urgent",
        readings: r,
      };
    })(),
    (() => {
      const r = extractReadings((p) => p.pulse_num);
      if (r.length === 0) return null;
      const rng = nr.pulse_num;
      const cmp = cmpByKey.get("pulse");
      return {
        key: "pulse",
        label: "Pulse",
        unit: "bpm",
        type: rng ? "range" : "single",
        normalMin: rng?.min ?? null,
        normalMax: rng?.max ?? null,
        needsReview: cmp?.status === "review" || cmp?.status === "urgent",
        readings: r,
      };
    })(),
    (() => {
      const r = extractReadings((p) => p.temp_num);
      if (r.length === 0) return null;
      const rng = nr.temp_num;
      const cmp = cmpByKey.get("temperature");
      const usesC = pts.some((p) => typeof p.temperature === "string" && p.temperature.toLowerCase().includes("c"));
      return {
        key: "temp",
        label: "Temperature",
        unit: usesC ? "°C" : "°F",
        type: rng ? "range" : "single",
        normalMin: rng?.min ?? null,
        normalMax: rng?.max ?? null,
        needsReview: cmp?.status === "review" || cmp?.status === "urgent",
        readings: r,
      };
    })(),
    (() => {
      const r = extractReadings((p) => p.weight_num);
      if (r.length === 0) return null;
      const rng = nr.weight_num;
      const cmp = cmpByKey.get("weight");
      return {
        key: "weight",
        label: "Weight",
        unit: "kg",
        type: rng ? "range" : "single",
        normalMin: rng?.min ?? null,
        normalMax: rng?.max ?? null,
        needsReview: cmp?.status === "review" || cmp?.status === "urgent",
        readings: r,
      };
    })(),
    (() => {
      const r = extractReadings((p) => p.sugar_num);
      if (r.length === 0) return null;
      const rng = nr.sugar_num;
      const cmp = cmpByKey.get("blood_sugar");
      return {
        key: "sugar",
        label: "Blood Sugar",
        unit: "mg/dL",
        type: rng ? "range" : "single",
        normalMin: rng?.min ?? null,
        normalMax: rng?.max ?? null,
        needsReview: cmp?.status === "review" || cmp?.status === "urgent",
        readings: r,
      };
    })(),
  ];

  return candidates.filter((m): m is HealthMetricItem => m !== null);
}
