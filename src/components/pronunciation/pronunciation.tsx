"use client";

import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chineseVoice, type VoiceLike } from "@/features/pronunciation/voice";

/**
 * Listen button (V3 workstream C). Plays a real recording when the content has one; otherwise
 * offers the device's own text-to-speech voice for Mandarin, if the device has one, and says so:
 * it is a synthetic voice, not a verified native-speaker recording. Nothing plays on its own,
 * and without either source the button isn't shown, so audio never blocks learning.
 */
export function Pronunciation({
  text,
  audioUrl,
  label,
}: {
  text: string;
  audioUrl?: string | null;
  label: string;
}) {
  const [voice, setVoice] = useState<VoiceLike | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (audioUrl || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const pick = () => setVoice(chineseVoice(window.speechSynthesis.getVoices()));
    pick();
    window.speechSynthesis.addEventListener("voiceschanged", pick);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", pick);
  }, [audioUrl]);

  if (audioUrl)
    return (
      <div className="flex flex-col gap-1">
        <audio controls preload="none" src={audioUrl} aria-label={label} className="h-9 max-w-full">
          Your browser can&apos;t play this recording.
        </audio>
        <p className="text-muted-foreground text-xs">Recording</p>
      </div>
    );
  if (!voice) return null;

  function speak() {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice!.lang;
    const match = synth.getVoices().find((v) => v.voiceURI === voice!.voiceURI);
    if (match) u.voice = match;
    u.rate = 0.8;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="secondary" size="sm" onClick={speak} aria-label={label}>
        <Volume2 aria-hidden /> {speaking ? "Playing…" : "Listen"}
      </Button>
      <p className="text-muted-foreground text-xs">
        Your device&apos;s computer voice ({voice.name}), not a recording by a native speaker. It
        can get tones wrong, especially in words.
      </p>
    </div>
  );
}
