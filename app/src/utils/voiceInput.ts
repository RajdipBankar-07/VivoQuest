import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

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
    // Optional native module: unavailable in Expo Go, available in dev builds.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-speech-recognition");
    return mod?.ExpoSpeechRecognitionModule || mod || null;
  } catch {
    return null;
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
    // Heuristic for Marathi vs Hindi Devanagari markers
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
  lang = "auto",
  onTranscript,
}: {
  lang?: string;
  onTranscript: (text: string, detectedLang: string) => void;
}) {
  const modRef = useRef<SpeechRecognitionModuleLike | null>(getSpeechModule());
  const webRecRef = useRef<{ stop?: () => void } | null>(null);
  const hasWebSpeech =
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );
  const voiceAvailable = Boolean(modRef.current?.start && modRef.current?.stop) || hasWebSpeech;
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const subRefs = useRef<Array<{ remove?: () => void }>>([]);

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

  const stopListening = useCallback(() => {
    try {
      modRef.current?.stop?.();
      webRecRef.current?.stop?.();
    } catch {
      // ignore
    }
    setListening(false);
    cleanupListeners();
  }, [cleanupListeners]);

  const startListening = useCallback(async () => {
    setVoiceError("");
    if (Platform.OS === "web" && hasWebSpeech) {
      try {
        const w = window as unknown as Record<string, new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        }>;
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        const rec = new Ctor();
        rec.lang = lang && lang !== "auto" ? getSpeechLocale(lang) : navigator.language || "en-IN";
        rec.interimResults = false;
        rec.continuous = false;
        rec.onresult = (ev) => {
          const transcript = ev?.results?.[0]?.[0]?.transcript || "";
          if (transcript.trim()) {
            const clean = transcript.trim();
            onTranscript(clean, detectLanguageCode(clean));
          }
        };
        rec.onerror = () => {
          setListening(false);
          setVoiceError("Voice input could not complete.");
        };
        rec.onend = () => {
          setListening(false);
        };
        webRecRef.current = rec;
        setListening(true);
        rec.start();
        return;
      } catch {
        setListening(false);
        setVoiceError("Voice recognition unavailable.");
        return;
      }
    }

    const mod = modRef.current;
    if (!mod || !mod.start) return;
    try {
      if (mod.requestPermissionsAsync) {
        const perm = await mod.requestPermissionsAsync();
        if (!perm.granted) {
          setVoiceError("Microphone permission denied.");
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
          }
        });
        const endSub = mod.addListener("end", () => {
          setListening(false);
        });
        const errSub = mod.addListener("error", () => {
          setListening(false);
          setVoiceError("Voice input could not complete.");
        });
        subRefs.current = [resSub, endSub, errSub];
      }
      setListening(true);
      mod.start({
        lang: lang && lang !== "auto" ? getSpeechLocale(lang) : "en-IN",
        interimResults: false,
        continuous: false,
      });
    } catch {
      setListening(false);
      setVoiceError("Voice recognition unavailable.");
    }
  }, [cleanupListeners, hasWebSpeech, lang, onTranscript]);

  return {
    voiceAvailable,
    listening,
    voiceError,
    startListening,
    stopListening,
  };
}
