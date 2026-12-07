import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  LayoutChangeEvent,
  PanResponder,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, {
  Circle as SvgCircle,
  ClipPath,
  Defs,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import { Activity, AlertTriangle, ArrowDown, ArrowUp, Minus } from "lucide-react-native";
import { PatientTrendsResponse, TrendPoint } from "../../api";
import { AppLang, formatStr, getStr } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { EmptyState } from "../States";

type MetricKey = "bp" | "sugar" | "spo2" | "pulse" | "temp" | "weight";
type RangeKey = "7d" | "30d" | "all";

interface MetricDef {
  key: MetricKey;
  chipKey: "metricBp" | "metricSugar" | "metricSpo2" | "metricPulse" | "metricTemp" | "metricWeight";
  fullName: string;
  unit: string;
  spokenUnit: string;
  alertKeywords: string[];
  getValue: (p: TrendPoint) => number | null;
  getSecondary?: (p: TrendPoint) => number | null;
}

const METRICS: MetricDef[] = [
  {
    key: "bp",
    chipKey: "metricBp",
    fullName: "Blood pressure",
    unit: "mmHg",
    spokenUnit: "millimetres of mercury",
    alertKeywords: ["bp", "blood pressure", "systolic", "diastolic"],
    getValue: (p) => p.bp_systolic,
    getSecondary: (p) => p.bp_diastolic,
  },
  {
    key: "sugar",
    chipKey: "metricSugar",
    fullName: "Blood sugar",
    unit: "mg/dL",
    spokenUnit: "milligrams per decilitre",
    alertKeywords: ["sugar", "glucose"],
    getValue: (p) => p.sugar_num,
  },
  {
    key: "spo2",
    chipKey: "metricSpo2",
    fullName: "SpO2",
    unit: "%",
    spokenUnit: "percent",
    alertKeywords: ["spo2", "oxygen"],
    getValue: (p) => p.spo2_num,
  },
  {
    key: "pulse",
    chipKey: "metricPulse",
    fullName: "Pulse",
    unit: "bpm",
    spokenUnit: "beats per minute",
    alertKeywords: ["pulse", "heart"],
    getValue: (p) => p.pulse_num,
  },
  {
    key: "temp",
    chipKey: "metricTemp",
    fullName: "Temperature",
    unit: "°F",
    spokenUnit: "degrees Fahrenheit",
    alertKeywords: ["temp", "temperature", "fever"],
    getValue: (p) => p.temp_num,
  },
  {
    key: "weight",
    chipKey: "metricWeight",
    fullName: "Weight",
    unit: "kg",
    spokenUnit: "kilograms",
    alertKeywords: ["weight"],
    getValue: (p) => p.weight_num,
  },
];

interface ChartDatum {
  visitId: number;
  date: string;
  time?: string | null;
  value: number;
  secondaryValue: number | null;
  flagged: boolean;
}

function isPointFlaggedForMetric(p: TrendPoint, keywords: string[]): boolean {
  if (!p.alerts || p.alerts.length === 0) return false;
  const joined = p.alerts.join(" ").toLowerCase();
  if (keywords.some((k) => joined.includes(k))) return true;
  // If alert doesn't mention any specific metric name, treat as general visit flag
  const allMetricWords = METRICS.flatMap((m) => m.alertKeywords);
  const mentionsAnyMetric = allMetricWords.some((k) => joined.includes(k));
  return !mentionsAnyMetric;
}

function formatShortAxisDate(iso: string, lang: AppLang): string {
  const clean = (iso || "").trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return iso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return iso;
  const locale = lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-GB";
  return d.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

function formatAccessibleDate(iso: string, lang: AppLang): string {
  const clean = (iso || "").trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return iso;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return iso;
  const locale = lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-GB";
  return d.toLocaleDateString(locale, { day: "numeric", month: "long" });
}

function buildSmoothLinePath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildSmoothAreaPath(pts: { x: number; y: number }[], baseY: number): string {
  if (pts.length < 2) return "";
  const line = buildSmoothLinePath(pts);
  const last = pts[pts.length - 1];
  const first = pts[0];
  return `${line} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`;
}

const AnimatedRect = Animated.createAnimatedComponent(Rect);

export function HealthTrendChart({
  trends,
  lang = "en",
}: {
  trends: PatientTrendsResponse | null;
  lang?: AppLang;
}) {
  const points = trends?.points || [];

  const availableMetrics = useMemo(() => {
    return METRICS.filter((m) => points.some((p) => m.getValue(p) !== null));
  }, [points]);

  const [selectedMetricKey, setSelectedMetricKey] = useState<MetricKey>("bp");
  const [range, setRange] = useState<RangeKey>("30d");
  const [chartWidth, setChartWidth] = useState(310);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const drawAnim = useRef(new Animated.Value(0)).current;
  const hasPlayedInitialDraw = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(Boolean(enabled)))
      .catch(() => {});
  }, []);

  // Keep selectedMetricKey valid if availableMetrics changes
  const activeMetric = useMemo(() => {
    return availableMetrics.find((m) => m.key === selectedMetricKey) || availableMetrics[0] || null;
  }, [availableMetrics, selectedMetricKey]);

  const seriesAll = useMemo<ChartDatum[]>(() => {
    if (!activeMetric) return [];
    return [...points]
      .sort((a, b) => (a.visit_date || "").localeCompare(b.visit_date || ""))
      .map((p) => {
        const val = activeMetric.getValue(p);
        if (val === null || val === undefined) return null;
        return {
          visitId: p.visit_id,
          date: p.visit_date,
          time: p.visit_time || null,
          value: val,
          secondaryValue: activeMetric.getSecondary ? activeMetric.getSecondary(p) : null,
          flagged: isPointFlaggedForMetric(p, activeMetric.alertKeywords),
        } as ChartDatum;
      })
      .filter((d): d is ChartDatum => d !== null);
  }, [points, activeMetric]);

  const filteredSeries = useMemo(() => {
    if (range === "all" || seriesAll.length === 0) return seriesAll;
    const days = range === "7d" ? 7 : 30;
    const now = new Date();
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    return seriesAll.filter((d) => d.date.slice(0, 10) >= cutoffIso);
  }, [seriesAll, range]);

  useEffect(() => {
    setSelectedIdx(null);
  }, [activeMetric?.key, range]);

  // Initial draw-in animation (~600ms, skipped if reduceMotion)
  useEffect(() => {
    if (!activeMetric || filteredSeries.length < 2) {
      drawAnim.setValue(1);
      return;
    }
    if (reduceMotion) {
      drawAnim.setValue(1);
      hasPlayedInitialDraw.current = true;
      return;
    }
    if (!hasPlayedInitialDraw.current) {
      hasPlayedInitialDraw.current = true;
      drawAnim.setValue(0);
      Animated.timing(drawAnim, {
        toValue: 1,
        duration: 600,
        useNativeDriver: false,
      }).start();
    } else {
      drawAnim.setValue(1);
    }
  }, [activeMetric, filteredSeries.length, reduceMotion, drawAnim]);

  function handleSelectMetric(key: MetricKey) {
    if (key === activeMetric?.key) return;
    setSelectedMetricKey(key);
    if (reduceMotion) return;
    fadeAnim.setValue(0.2);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }

  function onChartLayout(e: LayoutChangeEvent) {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w > 120 && w !== chartWidth) setChartWidth(w);
  }

  if (!trends || trends.report_count === 0 || availableMetrics.length === 0 || !activeMetric) {
    return (
      <EmptyState
        icon={<Activity size={24} color={theme.colors.primary} />}
        title="No clinical readings yet"
        description="Vital trends will appear once your first visit report is recorded."
      />
    );
  }

  const latest = filteredSeries[filteredSeries.length - 1] || seriesAll[seriesAll.length - 1];
  const prev =
    filteredSeries.length >= 2
      ? filteredSeries[filteredSeries.length - 2]
      : seriesAll.length >= 2
        ? seriesAll[seriesAll.length - 2]
        : null;

  const primaryDelta = prev ? Number((latest.value - prev.value).toFixed(1)) : null;
  const secondaryDelta =
    prev && latest.secondaryValue !== null && prev.secondaryValue !== null
      ? Number((latest.secondaryValue - prev.secondaryValue).toFixed(1))
      : null;

  const TREND_RANGE_KEY: Record<MetricKey, string> = {
    bp: "bp_systolic",
    sugar: "sugar_num",
    spo2: "spo2_num",
    pulse: "pulse_num",
    temp: "temp_num",
    weight: "weight_num",
  };
  const normalRange =
    trends.normal_ranges?.[TREND_RANGE_KEY[activeMetric.key]] ||
    trends.normal_ranges?.[activeMetric.key];
  const hasNormalBand =
    normalRange &&
    typeof normalRange.min === "number" &&
    typeof normalRange.max === "number" &&
    normalRange.max > normalRange.min;

  // Chart geometry
  const svgHeight = 200;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 28;
  const plotW = Math.max(120, chartWidth - padLeft - padRight);
  const plotH = svgHeight - padTop - padBottom;

  const allNums = filteredSeries.flatMap((d) =>
    d.secondaryValue !== null ? [d.value, d.secondaryValue] : [d.value]
  );
  if (hasNormalBand && normalRange) {
    allNums.push(normalRange.min as number, normalRange.max as number);
  }
  const rawMin = allNums.length > 0 ? Math.min(...allNums) : 0;
  const rawMax = allNums.length > 0 ? Math.max(...allNums) : 100;
  const rawSpan = rawMax - rawMin || 10;
  const yMin = Math.floor(rawMin - rawSpan * 0.12);
  const yMax = Math.ceil(rawMax + rawSpan * 0.12);
  const ySpan = yMax - yMin || 1;

  const yForVal = (v: number) => padTop + ((yMax - v) / ySpan) * plotH;
  const xForIdx = (i: number, len: number) =>
    len <= 1 ? padLeft + plotW / 2 : padLeft + (i / (len - 1)) * plotW;

  const primaryCoords = filteredSeries.map((d, i) => ({
    x: xForIdx(i, filteredSeries.length),
    y: yForVal(d.value),
  }));
  const secondaryCoords =
    activeMetric.key === "bp"
      ? filteredSeries
          .map((d, i) =>
            d.secondaryValue !== null
              ? { x: xForIdx(i, filteredSeries.length), y: yForVal(d.secondaryValue) }
              : null
          )
          .filter((c): c is { x: number; y: number } => c !== null)
      : [];

  const yTicks = [0, 0.33, 0.66, 1].map((t) => Math.round(yMin + t * ySpan));
  const xLabelIndices =
    filteredSeries.length <= 3
      ? filteredSeries.map((_, i) => i)
      : [0, Math.floor((filteredSeries.length - 1) / 2), filteredSeries.length - 1];

  const handleTouchX = (locX: number) => {
    if (filteredSeries.length === 0) return;
    let bestIdx = 0;
    let bestDist = Infinity;
    primaryCoords.forEach((pt, idx) => {
      const dist = Math.abs(pt.x - locX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    setSelectedIdx(bestIdx);
  };

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => filteredSeries.length >= 2,
    onMoveShouldSetPanResponder: () => filteredSeries.length >= 2,
    onPanResponderGrant: (e) => handleTouchX(e.nativeEvent.locationX),
    onPanResponderMove: (e) => handleTouchX(e.nativeEvent.locationX),
  });

  const activePoint = selectedIdx !== null ? filteredSeries[selectedIdx] : null;
  const activeCoord = selectedIdx !== null ? primaryCoords[selectedIdx] : null;
  const tooltipWidth = 176;
  const tooltipLeft = activeCoord
    ? Math.max(8, Math.min(activeCoord.x - tooltipWidth / 2, chartWidth - tooltipWidth - 8))
    : 8;

  const formatReadingDisplay = (d: ChartDatum) =>
    activeMetric.key === "bp" && d.secondaryValue !== null
      ? `${d.value}/${d.secondaryValue}`
      : `${d.value}`;

  const changeText = (() => {
    if (primaryDelta === null) return "";
    if (activeMetric.key === "bp" && secondaryDelta !== null) {
      if (primaryDelta === 0 && secondaryDelta === 0) return getStr(lang, "noChangeSinceLast");
      const pSign = primaryDelta > 0 ? "+" : "";
      const sSign = secondaryDelta > 0 ? "+" : "";
      return `${pSign}${primaryDelta} / ${sSign}${secondaryDelta} ${activeMetric.unit} ${getStr(lang, "sinceLastVisit")}`;
    }
    if (primaryDelta === 0) return getStr(lang, "noChangeSinceLast");
    return `${primaryDelta > 0 ? "+" : ""}${primaryDelta} ${activeMetric.unit} ${getStr(lang, "sinceLastVisit")}`;
  })();

  const chartA11yLabel = (() => {
    const valSpeech =
      activeMetric.key === "bp" && latest.secondaryValue !== null
        ? `${latest.value} over ${latest.secondaryValue} ${activeMetric.spokenUnit}`
        : `${latest.value} ${activeMetric.spokenUnit}`;
    const trendSpeech =
      primaryDelta === null
        ? ""
        : primaryDelta > 0
          ? ", higher than the previous reading"
          : primaryDelta < 0
            ? ", lower than the previous reading"
            : ", same as the previous reading";
    const flagSpeech = latest.flagged ? ", needs review" : "";
    return `${activeMetric.fullName}, latest ${valSpeech} on ${formatAccessibleDate(latest.date, lang)}${trendSpeech}${flagSpeech}`;
  })();

  const recentFive = [...filteredSeries].reverse().slice(0, 5);
  const clipWidth = drawAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, chartWidth],
  });

  return (
    <View style={{ gap: 12 }}>
      {/* Metric selector chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {availableMetrics.map((m) => {
          const selected = m.key === activeMetric.key;
          return (
            <TouchableOpacity
              key={m.key}
              onPress={() => handleSelectMetric(m.key)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={m.fullName}
              style={{
                minHeight: 48,
                paddingHorizontal: 16,
                borderRadius: theme.radii.full,
                backgroundColor: selected ? theme.colors.primary : theme.colors.card,
                borderWidth: 1,
                borderColor: selected ? theme.colors.primary : theme.colors.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: "700",
                  color: selected ? "#FFFFFF" : theme.colors.textPrimary,
                }}
              >
                {getStr(lang, m.chipKey)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Main Chart Card */}
      <Animated.View
        style={{
          opacity: fadeAnim,
          backgroundColor: theme.colors.card,
          borderRadius: theme.radii.xl,
          borderWidth: 1,
          borderColor: theme.colors.border,
          padding: 16,
          ...theme.shadow.card,
        }}
      >
        {/* Card Header: Metric name, Latest value 28px, Date, Change line */}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textSecondary }}>
            {activeMetric.fullName}
          </Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textSecondary }}>
            {formatFriendlyDate(latest.date, lang)}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 28, fontWeight: "700", color: theme.colors.textPrimary }}>
            {formatReadingDisplay(latest)}{" "}
            <Text style={{ fontSize: 16, fontWeight: "600", color: theme.colors.textSecondary }}>
              {activeMetric.unit}
            </Text>
          </Text>
          {latest.flagged ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                backgroundColor: theme.colors.dangerBg,
                borderColor: theme.colors.dangerBorder,
                borderWidth: 1,
                borderRadius: theme.radii.full,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <AlertTriangle size={14} color={theme.colors.dangerText} strokeWidth={2.4} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.dangerText }}>
                {getStr(lang, "reviewLabel")}
              </Text>
            </View>
          ) : null}
        </View>

        {changeText ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 }}>
            {primaryDelta !== null && primaryDelta > 0 ? (
              <ArrowUp size={15} color={theme.colors.textSecondary} />
            ) : primaryDelta !== null && primaryDelta < 0 ? (
              <ArrowDown size={15} color={theme.colors.textSecondary} />
            ) : (
              <Minus size={15} color={theme.colors.textSecondary} />
            )}
            <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textSecondary }}>
              {changeText}
            </Text>
          </View>
        ) : null}

        {activeMetric.key === "bp" && filteredSeries.length >= 2 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary }} />
              <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                {getStr(lang, "systolicLabel")}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  borderWidth: 2,
                  borderColor: "#3F22B0",
                  backgroundColor: "#FFFFFF",
                }}
              />
              <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                {getStr(lang, "diastolicLabel")}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Chart Body */}
        <View
          onLayout={onChartLayout}
          accessible={true}
          accessibilityLabel={chartA11yLabel}
          style={{ marginTop: 10, position: "relative" }}
          {...panResponder.panHandlers}
        >
          {filteredSeries.length === 0 ? (
            <View style={{ paddingVertical: 24, alignItems: "center" }}>
              <Text style={{ fontSize: 16, color: theme.colors.textSecondary, textAlign: "center" }}>
                No readings in this range. Try selecting All.
              </Text>
            </View>
          ) : filteredSeries.length === 1 ? (
            <View
              style={{
                backgroundColor: theme.colors.neutralBg,
                borderRadius: theme.radii.md,
                padding: 16,
                marginTop: 4,
              }}
            >
              <Text style={{ fontSize: 16, color: theme.colors.textSecondary, textAlign: "center" }}>
                {getStr(lang, "moreReadingsNeeded")}
              </Text>
            </View>
          ) : (
            <View importantForAccessibility="no-hide-descendants">
              <Svg width={chartWidth} height={svgHeight}>
                <Defs>
                  <LinearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={theme.colors.primary} stopOpacity={0.18} />
                    <Stop offset="100%" stopColor={theme.colors.primary} stopOpacity={0} />
                  </LinearGradient>
                  <ClipPath id="revealClip">
                    <AnimatedRect x={0} y={0} width={clipWidth} height={svgHeight} />
                  </ClipPath>
                </Defs>

                {/* Normal range band if provided by API */}
                {hasNormalBand && normalRange ? (
                  <>
                    <Rect
                      x={padLeft}
                      y={yForVal(normalRange.max as number)}
                      width={plotW}
                      height={Math.max(
                        4,
                        yForVal(normalRange.min as number) - yForVal(normalRange.max as number)
                      )}
                      fill="rgba(16, 185, 129, 0.14)"
                    />
                    <SvgText
                      x={padLeft + 6}
                      y={yForVal(normalRange.max as number) + 12}
                      fontSize={10}
                      fontWeight="600"
                      fill="#047857"
                    >
                      {formatStr(lang, "normalRangeLabel", {
                        min: normalRange.min as number,
                        max: normalRange.max as number,
                      })}
                    </SvgText>
                  </>
                ) : null}

                {/* Horizontal grid lines + Y-axis labels */}
                {yTicks.map((val, idx) => {
                  const yy = yForVal(val);
                  return (
                    <React.Fragment key={`yt-${idx}`}>
                      <Line
                        x1={padLeft}
                        y1={yy}
                        x2={chartWidth - padRight}
                        y2={yy}
                        stroke={theme.colors.border}
                        strokeWidth={1}
                        strokeDasharray="3,3"
                      />
                      <SvgText
                        x={padLeft - 6}
                        y={yy + 4}
                        fontSize={11}
                        fill={theme.colors.textSecondary}
                        textAnchor="end"
                      >
                        {val}
                      </SvgText>
                    </React.Fragment>
                  );
                })}

                {/* Animated area + line */}
                <Path
                  d={buildSmoothAreaPath(primaryCoords, padTop + plotH)}
                  fill="url(#areaGrad)"
                  clipPath="url(#revealClip)"
                />
                {secondaryCoords.length >= 2 ? (
                  <Path
                    d={buildSmoothLinePath(secondaryCoords)}
                    fill="none"
                    stroke="#3F22B0"
                    strokeWidth={2.2}
                    strokeDasharray="5,4"
                    clipPath="url(#revealClip)"
                  />
                ) : null}
                <Path
                  d={buildSmoothLinePath(primaryCoords)}
                  fill="none"
                  stroke={theme.colors.primary}
                  strokeWidth={2.8}
                  clipPath="url(#revealClip)"
                />

                {/* Secondary BP Diastolic dots */}
                {secondaryCoords.map((pt, i) => {
                  const flagged = filteredSeries[i]?.flagged;
                  return (
                    <SvgCircle
                      key={`sec-${i}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={flagged ? 5 : 4}
                      fill={flagged ? "#DC2626" : "#FFFFFF"}
                      stroke={flagged ? "#FFFFFF" : "#3F22B0"}
                      strokeWidth={2}
                    />
                  );
                })}

                {/* Primary dots */}
                {primaryCoords.map((pt, i) => {
                  const flagged = filteredSeries[i]?.flagged;
                  const isSelected = selectedIdx === i;
                  return (
                    <SvgCircle
                      key={`pri-${i}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 6.5 : flagged ? 5.5 : 4.5}
                      fill={flagged ? "#DC2626" : theme.colors.primary}
                      stroke="#FFFFFF"
                      strokeWidth={flagged || isSelected ? 2.5 : 1.5}
                    />
                  );
                })}

                {/* X-axis short dates */}
                {xLabelIndices.map((idx) => {
                  const pt = primaryCoords[idx];
                  const d = filteredSeries[idx];
                  if (!pt || !d) return null;
                  return (
                    <SvgText
                      key={`xl-${idx}`}
                      x={pt.x}
                      y={svgHeight - 6}
                      fontSize={11}
                      fill={theme.colors.textSecondary}
                      textAnchor={
                        idx === 0 ? "start" : idx === filteredSeries.length - 1 ? "end" : "middle"
                      }
                    >
                      {formatShortAxisDate(d.date, lang)}
                    </SvgText>
                  );
                })}
              </Svg>

              {/* Interactive Tooltip Card */}
              {activePoint ? (
                <View
                  style={{
                    position: "absolute",
                    top: 4,
                    left: tooltipLeft,
                    width: tooltipWidth,
                    backgroundColor: theme.colors.textPrimary,
                    borderRadius: theme.radii.md,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    ...theme.shadow.elevated,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                      {formatReadingDisplay(activePoint)} {activeMetric.unit}
                    </Text>
                    {activePoint.flagged ? (
                      <Text style={{ fontSize: 11, fontWeight: "700", color: "#FCA5A5" }}>
                        {getStr(lang, "reviewLabel")}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 12, color: "#E2E8F0", marginTop: 2 }}>
                    {formatFriendlyDate(activePoint.date, lang)}
                    {activePoint.time ? ` · ${activePoint.time}` : ""}
                  </Text>
                </View>
              ) : null}
            </View>
          )}
        </View>

        {/* Range chips + readings count */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 12,
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "row", gap: 6 }}>
            {(
              [
                { key: "7d", label: getStr(lang, "range7d") },
                { key: "30d", label: getStr(lang, "range30d") },
                { key: "all", label: getStr(lang, "rangeAll") },
              ] as { key: RangeKey; label: string }[]
            ).map((r) => {
              const selected = range === r.key;
              return (
                <TouchableOpacity
                  key={r.key}
                  onPress={() => setRange(r.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={r.label}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 12,
                    borderRadius: theme.radii.md,
                    backgroundColor: selected ? theme.colors.primaryTint : theme.colors.neutralBg,
                    borderWidth: 1,
                    borderColor: selected ? theme.colors.primary : theme.colors.border,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "700",
                      color: selected ? theme.colors.primaryDark : theme.colors.textSecondary,
                    }}
                  >
                    {r.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textSecondary }}>
            {formatStr(lang, "readingsInRange", { count: filteredSeries.length })}
          </Text>
        </View>
      </Animated.View>

      {/* Recent readings list (last 5) */}
      {recentFive.length > 0 ? (
        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 14,
            ...theme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginBottom: 6 }}>
            {getStr(lang, "recentReadings")}
          </Text>
          {recentFive.map((item, idx) => (
            <View
              key={`${item.visitId}-${idx}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 10,
                borderBottomWidth: idx < recentFive.length - 1 ? 1 : 0,
                borderBottomColor: theme.colors.border,
              }}
            >
              <Text style={{ fontSize: 16, color: theme.colors.textSecondary }}>
                {formatFriendlyDate(item.date, lang)}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {item.flagged ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <AlertTriangle size={15} color={theme.colors.dangerText} />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.dangerText }}>
                      {getStr(lang, "reviewLabel")}
                    </Text>
                  </View>
                ) : null}
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {formatReadingDisplay(item)} {activeMetric.unit}
                </Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
