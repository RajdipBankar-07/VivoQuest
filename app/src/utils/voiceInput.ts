import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform } from "react-native";
import { transcribeSpeechAudio } from "../api";
import { logWarn } from "./logger";

export type VoiceState = "idle" | "listening" | "processing" | "done";

interface SpeechRecognitionModuleLike {
  requestPermissionsAsync?: () => Promise<{ granted: boolean }>;
  start?: (opts: { lang: string; interimResults?: boolean; continuous?: boolean }) => void;
  stop?: () => void;
  addListener?: (
    event: string,
    cb: (ev: { results?: Array<{ transcript?: string }>; error?: string }) => void
  ) => { remove?: () => void };
}

function getSpeechModule(): SpeechRecognitionModuleLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-speech-recognition");
    return mod?.ExpoSpeechRecognitionModule || mod || null;
  } catch {
    return null;
  }
}

function getExpoAudioModule(): {
  AudioModule?: { AudioRecorder: new (opts: Record<string, unknown>) => {
    prepareToRecordAsync: () => Promise<void>;
    record: () => void;
    stop: () => Promise<void>;
    uri?: string | null;
  } };
  RecordingPresets?: { HIGH_QUALITY: Record<string, unknown> };
  requestRecordingPermissionsAsync?: () => Promise<{ granted: boolean }>;
  setAudioModeAsync?: (opts: { allowsRecording?: boolean; playsInSilentMode?: boolean }) => Promise<void>;
} | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-audio");
  } catch {
    return null;
  }
}

function deleteTempAudio(uri: string | null | undefined) {
  if (!uri) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require("expo-file-system");
    fs?.deleteAsync?.(uri, { idempotent: true })?.catch?.(() => {});
  } catch {
    // ignore
  }
}

export function getSpeechLocale(lang: string): string {
  if (lang === "mr") return "mr-IN";
  if (lang === "hi") return "hi-IN";
  return "en-IN";
}

export function detectLanguageCode(text: string): string {
  const clean = (text || "").trim();
  if (!clean) return "en";
  if (/[\u0900-\u097F]/.test(clean)) {
    if (/[ळ]|आहे|नाही|माझ्या|त्यांना|कृपया|मदत/.test(clean)) return "mr";
    return "hi";
  }
  if (/[\u0980-\u09FF]/.test(clean)) return "bn";
  if (/[\u0A80-\u0AFF]/.test(clean)) return "gu";
  if (/[\u0B80-\u0BFF]/.test(clean)) return "ta";
  if (/[\u0C00-\u0C7F]/.test(clean)) return "te";
  if (/[\u0C80-\u0CFF]/.test(clean)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(clean)) return "ml";
  return "en";
}

export function useVoiceDictation({
  token,
  lang = "auto",
  onTranscript,
}: {
  token?: string;
  lang?: string;
  onTranscript: (text: string, detectedLang: string) => void;
}) {
  const modRef = useRef<SpeechRecognitionModuleLike | null>(getSpeechModule());
  const webRecRef = useRef<{ stop?: () => void } | null>(null);
  const recorderRef = useRef<{
    stop: () => Promise<void>;
    uri?: string | null;
  } | null>(null);

  const hasWebSpeech =
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const subRefs = useRef<Array<{ remove?: () => void }>>([]);

  const listening = voiceState === "listening";
  const processing = voiceState === "processing";

  const cleanupListeners = useCallback(() => {
    for (const s of subRefs.current) {
      try {
        s?.remove?.();
      } catch {
        // ignore
      }
    }
    subRefs.current = [];
  }, []);

  useEffect(() => cleanupListeners, [cleanupListeners]);

  const stopListening = useCallback(async () => {
    try {
      modRef.current?.stop?.();
      webRecRef.current?.stop?.();
    } catch {
      // ignore
    }
    cleanupListeners();

    const rec = recorderRef.current;
    if (rec) {
      recorderRef.current = null;
      setVoiceState("processing");
      let uri: string | null | undefined = null;
      try {
        await rec.stop();
        uri = rec.uri;
        if (uri && token) {
          const res = await transcribeSpeechAudio(token, uri);
          if (res.text) {
            onTranscript(res.text, res.language_code || detectLanguageCode(res.text));
            setVoiceState("done");
          } else {
            setVoiceError("We could not understand that. Please try again or type your message.");
            setVoiceState("idle");
          }
        } else {
          setVoiceError("We could not understand that. Please try again or type your message.");
          setVoiceState("idle");
        }
      } catch {
        setVoiceError("We could not understand that. Please try again or type your message.");
        setVoiceState("idle");
      } finally {
        deleteTempAudio(uri);
      }
      return;
    }

    setVoiceState("idle");
  }, [cleanupListeners, onTranscript, token]);

  const startListening = useCallback(async () => {
    setVoiceError("");
    setPermissionDenied(false);

    // 1. Web Speech API
    if (Platform.OS === "web") {
      if (!hasWebSpeech) {
        setVoiceError("We could not understand that. Please try again or type your message.");
        return;
      }
      try {
        const w = window as unknown as Record<string, new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: ((ev: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        }>;
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        const rec = new Ctor();
        rec.lang = lang && lang !== "auto" ? getSpeechLocale(lang) : navigator.language || "en-IN";
        rec.interimResults = true;
        rec.continuous = false;
        rec.onresult = (ev) => {
          const transcript = ev?.results?.[0]?.[0]?.transcript || "";
          if (transcript.trim()) {
            const clean = transcript.trim();
            onTranscript(clean, detectLanguageCode(clean));
            setVoiceState("done");
          }
        };
        rec.onerror = (ev) => {
          setVoiceState("idle");
          if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
            setPermissionDenied(true);
            setVoiceError("Allow the microphone for VivoQuest");
          } else {
            setVoiceError("We could not understand that. Please try again or type your message.");
          }
        };
        rec.onend = () => {
          setVoiceState((prev) => (prev === "listening" ? "idle" : prev));
        };
        webRecRef.current = rec;
        setVoiceState("listening");
        rec.start();
        return;
      } catch {
        setVoiceState("idle");
        setVoiceError("We could not understand that. Please try again or type your message.");
        return;
      }
    }

    // 2. Native speech recognition module (dev build)
    const mod = modRef.current;
    if (mod && mod.start) {
      try {
        if (mod.requestPermissionsAsync) {
          const perm = await mod.requestPermissionsAsync();
          if (!perm.granted) {
            setPermissionDenied(true);
            setVoiceError("Allow the microphone for VivoQuest");
            return;
          }
        }
        cleanupListeners();
        if (mod.addListener) {
          const resSub = mod.addListener("result", (ev) => {
            const transcript = ev?.results?.[0]?.transcript || "";
            if (transcript.trim()) {
              const clean = transcript.trim();
              onTranscript(clean, detectLanguageCode(clean));
              setVoiceState("done");
            }
          });
          const endSub = mod.addListener("end", () => {
            setVoiceState((prev) => (prev === "listening" ? "idle" : prev));
          });
          const errSub = mod.addListener("error", () => {
            setVoiceState("idle");
            setVoiceError("We could not understand that. Please try again or type your message.");
          });
          subRefs.current = [resSub, endSub, errSub];
        }
        setVoiceState("listening");
        mod.start({
          lang: lang && lang !== "auto" ? getSpeechLocale(lang) : "en-IN",
          interimResults: true,
          continuous: false,
        });
        return;
      } catch {
        setVoiceState("idle");
        setVoiceError("We could not understand that. Please try again or type your message.");
        return;
      }
    }

    // 3. Expo Go fallback: expo-audio temporary recording -> backend Whisper STT (never stored)
    const audioMod = getExpoAudioModule();
    if (audioMod?.requestRecordingPermissionsAsync && audioMod?.AudioModule?.AudioRecorder) {
      try {
        const perm = await audioMod.requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setPermissionDenied(true);
          setVoiceError("Allow the microphone for VivoQuest");
          return;
        }
        if (audioMod.setAudioModeAsync) {
          await audioMod.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        }
        const preset = audioMod.RecordingPresets?.HIGH_QUALITY || {};
        const rec = new audioMod.AudioModule.AudioRecorder(preset);
        await rec.prepareToRecordAsync();
        rec.record();
        recorderRef.current = rec;
        setVoiceState("listening");
        return;
      } catch (e) {
        logWarn("VoiceInput", "Audio recording failed:", e);
        setVoiceState("idle");
        setVoiceError("We could not understand that. Please try again or type your message.");
        return;
      }
    }

    setVoiceError("We could not understand that. Please try again or type your message.");
  }, [cleanupListeners, hasWebSpeech, lang, onTranscript]);

  const openSettings = useCallback(() => {
    Linking.openSettings().catch(() => {});
  }, []);

  return {
    voiceAvailable: true,
    voiceState,
    listening,
    processing,
    permissionDenied,
    voiceError,
    startListening,
    stopListening,
    openSettings,
  };
}
