import React, { useRef, useState } from 'react';
import { Volume2, Check, Loader2 } from 'lucide-react';
import type { AppSettings, FrancaVoiceName } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

const VOICE_OPTIONS: Array<{
  name: FrancaVoiceName;
  subtitle: string;
}> = [
  { name: 'Kore', subtitle: 'Warm, bright, and reassuring conversational tone' },
  { name: 'Zephyr', subtitle: 'Airy, calm, and thoughtfully measured cadence' },
  { name: 'Puck', subtitle: 'Lively, upbeat, and playful creative energy' },
  { name: 'Charon', subtitle: 'Deep, composed, and clear storytelling delivery' },
  { name: 'Fenrir', subtitle: 'Crisp, grounded, and confident focus' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [previewingVoice, setPreviewingVoice] = useState<FrancaVoiceName | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const handleSavePatch = async (patch: Partial<AppSettings>) => {
    setErrorMsg(null);
    await onUpdateSettings(patch);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1800);
  };

  const handlePreviewVoice = async (voice: FrancaVoiceName) => {
    setErrorMsg(null);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setPreviewingVoice(voice);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `Hi! I'm Franca, your intelligent digital bestie, speaking with the ${voice} voice.`,
          voiceName: voice,
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; error?: string };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Voice preview unavailable.');
      }
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setPreviewingVoice(null);
      audio.onerror = () => setPreviewingVoice(null);
      await audio.play();
    } catch (err) {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(
          `Hi! I'm Franca, your intelligent digital bestie.`
        );
        utter.onend = () => setPreviewingVoice(null);
        utter.onerror = () => setPreviewingVoice(null);
        window.speechSynthesis.speak(utter);
      } else {
        setErrorMsg((err as Error).message);
        setPreviewingVoice(null);
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1D40]">
              Settings
            </h2>
            <p className="text-sm text-[#4E5D82] mt-0.5">
              Customize Franca’s voice, speech behavior, and conversation preferences.
            </p>
          </div>
          {savedFlag && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16A34A]">
              <Check className="w-4 h-4" />
              <span>Saved</span>
            </span>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
          >
            {errorMsg}
          </div>
        )}

        {/* Voice Selection */}
        <section className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-6 shadow-xs">
          <h3 className="font-display text-base font-bold text-[#0F1D40] mb-1">
            Franca’s Voice Persona
          </h3>
          <p className="text-xs text-[#4E5D82] mb-4">
            Choose the voice Franca uses in Voice Chat and when reading messages aloud.
          </p>

          <div className="space-y-2.5">
            {VOICE_OPTIONS.map((voice) => {
              const selected = settings.voiceName === voice.name;
              const isPreviewing = previewingVoice === voice.name;
              return (
                <div
                  key={voice.name}
                  className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                    selected
                      ? 'border-[#5B21B6] bg-[#F3EFFF]/60'
                      : 'border-[#E5EDFF] bg-[#F8FAFF] hover:border-[#CBD5E1]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSavePatch({ voiceName: voice.name })}
                    className="flex-1 text-left cursor-pointer min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#0F1D40]">
                        {voice.name}
                      </span>
                      {selected && (
                        <span className="text-xs font-medium text-[#5B21B6]">
                          · Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#4E5D82] truncate mt-0.5">
                      {voice.subtitle}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePreviewVoice(voice.name)}
                    disabled={isPreviewing}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#D6E2FF] hover:border-[#5B21B6]/50 text-xs font-medium text-[#0F1D40] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {isPreviewing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5B21B6]" />
                        <span>Playing</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#5B21B6]" />
                        <span>Preview</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Voice Engine & Behavior */}
        <section className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-6 shadow-xs space-y-5">
          <div>
            <h3 className="font-display text-base font-bold text-[#0F1D40] mb-1">
              Voice Conversation Engine
            </h3>
            <p className="text-xs text-[#4E5D82] mb-3">
              Select your default mode when opening Voice Chat.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSavePatch({ liveModePreference: 'live' })}
                className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
                  settings.liveModePreference === 'live'
                    ? 'border-[#5B21B6] bg-[#F3EFFF]/65'
                    : 'border-[#E5EDFF] bg-[#F8FAFF] hover:border-[#CBD5E1]'
                }`}
              >
                <p className="font-display text-sm font-semibold text-[#0F1D40]">
                  Real-Time Live Audio
                </p>
                <p className="text-xs text-[#4E5D82] mt-1">
                  Low-latency bidirectional voice streaming with natural interruptions.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSavePatch({ liveModePreference: 'turn-based' })}
                className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
                  settings.liveModePreference === 'turn-based'
                    ? 'border-[#1D4ED8] bg-[#EEF3FF]/80'
                    : 'border-[#E5EDFF] bg-[#F8FAFF] hover:border-[#CBD5E1]'
                }`}
              >
                <p className="font-display text-sm font-semibold text-[#0F1D40]">
                  Turn-Based Speech Mode
                </p>
                <p className="text-xs text-[#4E5D82] mt-1">
                  Tap-to-speak capture with speech transcription and spoken AI replies.
                </p>
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E5EDFF] flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#0F1D40]">
                Stream Text Responses
              </p>
              <p className="text-xs text-[#4E5D82] mt-0.5">
                Display Franca’s replies token-by-token as she composes them.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.streamingEnabled}
              onClick={() =>
                handleSavePatch({ streamingEnabled: !settings.streamingEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                settings.streamingEnabled ? 'bg-[#1D4ED8]' : 'bg-[#CBD5E1]'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  settings.streamingEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
