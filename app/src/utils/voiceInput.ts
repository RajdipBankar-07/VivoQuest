import { useCallback, useEffect, useRef, useState } from "react";
import { AppLang } from "../i18n";

interface SpeechRecognitionModuleLike {
  requestPermissionsAsync?: () => Promise<{ granted: boolean }>;
  start?: (opts: { lang: string; interimResults?: boolean; continuous?: boolean }) => void;
  stop?: () => void;
  addListener?: (event: string, cb: (ev: { results?: Array<{ transcript?: string }>; error?: string }) => void) => { remove?: () => void };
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

export function getSpeechLocale(lang: "en" | "mr" | "hi"): string {
  if (lang === "mr") return "mr-IN";
  if (lang === "hi") return "hi-IN";
  return "en-IN";
}

export function useVoiceDictation({
  lang,
  onTranscript,
}: {
  lang: "en" | "mr" | "hi";
  onTranscript: (text: string) => void;
}) {
  const modRef = useRef<SpeechRecognitionModuleLike | null>(getSpeechModule());
  const voiceAvailable = Boolean(modRef.current?.start && modRef.current?.stop);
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
    } catch {
      // ignore
    }
    setListening(false);
    cleanupListeners();
  }, [cleanupListeners]);

  const startListening = useCallback(async () => {
    const mod = modRef.current;
    if (!mod || !mod.start) return;
    setVoiceError("");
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
          if (transcript.trim()) onTranscript(transcript.trim());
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
      mod.start({ lang: getSpeechLocale(lang), interimResults: false, continuous: false });
    } catch {
      setListening(false);
      setVoiceError("Voice recognition unavailable.");
    }
  }, [cleanupListeners, lang, onTranscript]);

  return {
    voiceAvailable,
    listening,
    voiceError,
    startListening,
    stopListening,
  };
}
