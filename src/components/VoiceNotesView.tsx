import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  Sparkles,
  Loader2,
  AlertCircle,
  MessageSquarePlus,
  AudioLines,
} from 'lucide-react';
import type { VoiceNote } from '../types';

interface VoiceNotesViewProps {
  voiceNotes: VoiceNote[];
  onNoteCreated: (note: VoiceNote) => void;
  onNoteUpdated: (note: VoiceNote) => void;
  onNoteDeleted: (id: string) => void;
  onSendNoteToChat: (note: VoiceNote) => Promise<void>;
}

function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const VoiceNotesView: React.FC<VoiceNotesViewProps> = ({
  voiceNotes,
  onNoteCreated,
  onNoteUpdated,
  onNoteDeleted,
  onSendNoteToChat,
}) => {
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [durationSec, setDurationSec] = useState(0);
  const [noteTitle, setNoteTitle] = useState('');
  const [liveBars, setLiveBars] = useState<number[]>(Array(28).fill(0.15));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const [playingNoteId, setPlayingNoteId] = useState<string | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState<Record<string, number>>({});
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const sampledWaveformRef = useRef<number[]>([]);
  const durationRef = useRef<number>(0);

  const playerRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      cleanupRecorder();
      playerRef.current?.pause();
    };
  }, []);

  const cleanupRecorder = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setLiveBars(Array(28).fill(0.15));
  };

  const runLiveWaveform = () => {
    const step = () => {
      const analyser = analyserRef.current;
      if (analyser) {
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        const bars = Array.from({ length: 28 }, (_, i) => {
          const v = data[i % data.length] ?? 0;
          return Math.max(0.14, Math.min(1, v / 170));
        });
        setLiveBars(bars);
        const avg = bars.reduce((a, b) => a + b, 0) / bars.length;
        if (sampledWaveformRef.current.length < 48) {
          sampledWaveformRef.current.push(Number(avg.toFixed(2)));
        }
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  const startRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Audio recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      analyserRef.current = analyser;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      sampledWaveformRef.current = [];
      durationRef.current = 0;
      setDurationSec(0);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setRecState('recording');

      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setDurationSec(durationRef.current);
      }, 1000);

      runLiveWaveform();
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'Microphone permission was denied. Please enable microphone access in your browser settings to record voice notes.'
        );
      } else {
        setErrorMsg('Unable to start recording. Check your microphone connection.');
      }
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.pause();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setRecState('paused');
    }
  };

  const resumeRecording = () => {
    if (mediaRecorderRef.current?.state === 'paused') {
      mediaRecorderRef.current.resume();
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setDurationSec(durationRef.current);
      }, 1000);
      runLiveWaveform();
      setRecState('recording');
    }
  };

  const stopAndSaveRecording = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;

    setSavingNote(true);
    setRecState('idle');

    const finalDuration = Math.max(1, durationRef.current);
    const waveformSnapshot = [...sampledWaveformRef.current];

    const audioBlob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
      };
      recorder.stop();
    });

    cleanupRecorder();

    try {
      const buffer = await audioBlob.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const audioBase64 = btoa(binary);

      const res = await fetch('/api/voice-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioBlob.type || 'audio/webm',
          durationSec: finalDuration,
          title: noteTitle.trim() || undefined,
          waveform: waveformSnapshot.slice(0, 32),
        }),
      });

      const created = (await res.json()) as VoiceNote & { error?: string };
      if (!res.ok) throw new Error(created.error || 'Failed to save voice note.');

      onNoteCreated(created);
      setNoteTitle('');
      setDurationSec(0);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSavingNote(false);
    }
  };

  const togglePlayNote = async (note: VoiceNote) => {
    if (playingNoteId === note.id && playerRef.current) {
      playerRef.current.pause();
      setPlayingNoteId(null);
      return;
    }

    if (playerRef.current) {
      playerRef.current.pause();
    }

    const audio = new Audio(note.audioUrl);
    playerRef.current = audio;
    setPlayingNoteId(note.id);

    audio.ontimeupdate = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setPlaybackProgress((prev) => ({
          ...prev,
          [note.id]: audio.currentTime / audio.duration,
        }));
      }
    };
    audio.onended = () => {
      setPlayingNoteId(null);
      setPlaybackProgress((prev) => ({ ...prev, [note.id]: 0 }));
    };
    audio.onerror = () => {
      setPlayingNoteId(null);
      setErrorMsg('Unable to play this audio recording.');
    };

    try {
      await audio.play();
    } catch {
      setPlayingNoteId(null);
    }
  };

  const handleAnalyzeNote = async (noteId: string) => {
    if (analyzingId) return;
    setErrorMsg(null);
    setAnalyzingId(noteId);
    try {
      const res = await fetch(`/api/voice-notes/${noteId}/analyze`, {
        method: 'POST',
      });
      const data = (await res.json()) as VoiceNote & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      onNoteUpdated(data);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (playingNoteId === noteId) {
      playerRef.current?.pause();
      setPlayingNoteId(null);
    }
    try {
      const res = await fetch(`/api/voice-notes/${noteId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete voice note.');
      onNoteDeleted(noteId);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Recorder Studio Card */}
        <section className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-6 sm:p-7 shadow-sm shadow-[#1D4ED8]/5">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F1D40]">
                Voice Notes Studio
              </h2>
              <p className="text-xs text-[#4E5D82] mt-0.5">
                Capture voice memos, transcribe them, and let Franca extract insights and next steps.
              </p>
            </div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-[#5B21B6]">
              {formatDuration(durationSec)}
            </div>
          </div>

          <div className="mb-5">
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              disabled={recState !== 'idle'}
              placeholder="Optional title (e.g., Morning brainstorm, Lecture recap)..."
              className="w-full rounded-xl border border-[#D6E2FF] bg-[#F8FAFF] px-4 py-2.5 text-sm text-[#0F1D40] placeholder:text-[#7A88A8] focus:border-[#5B21B6] focus:outline-none disabled:opacity-60"
            />
          </div>

          {/* Live Waveform Bar Visualizer */}
          <div
            className="h-16 rounded-2xl bg-gradient-to-r from-[#EEF3FF] via-[#F3EFFF] to-[#EEF3FF] border border-[#E2E8F0] px-4 flex items-center justify-center gap-1.5 mb-5"
            aria-hidden="true"
          >
            {liveBars.map((val, idx) => (
              <div
                key={idx}
                style={{ height: `${Math.round(val * 48)}px` }}
                className={`w-1.5 rounded-full transition-[height] duration-75 ${
                  recState === 'recording'
                    ? 'bg-gradient-to-t from-[#1D4ED8] to-[#6D28D9]'
                    : recState === 'paused'
                    ? 'bg-[#D4AF37]'
                    : 'bg-[#CBD5E1]'
                }`}
              />
            ))}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Recorder Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {recState === 'idle' ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={savingNote}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#1D4ED8] to-[#5B21B6] text-white text-sm font-semibold shadow-md shadow-[#5B21B6]/20 ring-1 ring-[#D4AF37]/65 hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {savingNote ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#FDE047]" />
                    <span>Saving Note...</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-[#FDE047]" />
                    <span>Start Recording</span>
                  </>
                )}
              </button>
            ) : (
              <>
                {recState === 'recording' ? (
                  <button
                    type="button"
                    onClick={pauseRecording}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D6E2FF] bg-white hover:bg-[#F4F7FF] text-sm font-medium text-[#0F1D40] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-4 h-4 text-[#D97706]" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeRecording}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D6E2FF] bg-white hover:bg-[#F4F7FF] text-sm font-medium text-[#1D4ED8] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4" />
                    <span>Resume</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopAndSaveRecording}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F1D40] hover:bg-[#1E293B] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current text-[#FDE047]" />
                  <span>Stop & Save</span>
                </button>
              </>
            )}
          </div>
        </section>

        {/* Saved Voice Notes List */}
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-display text-base font-bold text-[#0F1D40]">
              Saved Recordings
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#4E5D82]">
              {voiceNotes.length} {voiceNotes.length === 1 ? 'note' : 'notes'}
            </span>
          </div>

          {voiceNotes.length === 0 ? (
            <div className="rounded-3xl bg-white/75 border border-[#DCE6FF] p-10 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#F3EFFF] text-[#6D28D9] flex items-center justify-center mx-auto mb-3">
                <AudioLines className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-[#0F1D40]">
                No voice notes recorded yet
              </p>
              <p className="text-xs text-[#4E5D82] mt-1 max-w-sm mx-auto">
                Record a quick memo above, then send it to Franca to transcribe and organize your thoughts.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {voiceNotes.map((note) => {
                const isPlaying = playingNoteId === note.id;
                const progress = playbackProgress[note.id] ?? 0;
                const isAnalyzing = analyzingId === note.id;

                return (
                  <article
                    key={note.id}
                    className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-5 sm:p-6 shadow-xs transition-shadow hover:shadow-md hover:shadow-[#1D4ED8]/5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <div className="min-w-0">
                        <h4 className="font-display text-base font-semibold text-[#0F1D40] truncate">
                          {note.title}
                        </h4>
                        <p className="text-xs text-[#4E5D82] tabular-nums mt-0.5">
                          {new Date(note.createdAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {formatDuration(note.durationSec)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAnalyzeNote(note.id)}
                          disabled={isAnalyzing}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#5B21B6] to-[#1D4ED8] text-white text-xs font-medium ring-1 ring-[#D4AF37]/50 hover:brightness-110 transition-all cursor-pointer disabled:opacity-55 whitespace-nowrap"
                        >
                          {isAnalyzing ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FDE047]" />
                              <span>Analyzing...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5 text-[#FDE047]" />
                              <span>{note.aiAnalysis ? 'Re-analyze' : 'Send to Franca'}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note.id)}
                          aria-label={`Delete ${note.title}`}
                          className="p-2 rounded-xl text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Audio Player Row */}
                    <div className="flex items-center gap-3 rounded-2xl bg-[#F8FAFF] border border-[#E5EDFF] px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => togglePlayNote(note)}
                        aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                        className="w-9 h-9 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4 ml-0.5" />
                        )}
                      </button>

                      {/* Static Waveform Scrubber */}
                      <div className="flex-1 flex items-center gap-1 h-8 overflow-hidden">
                        {(note.waveform.length > 0
                          ? note.waveform
                          : [0.3, 0.5, 0.7, 0.4, 0.6, 0.8, 0.5, 0.3]
                        ).map((barVal, idx, arr) => {
                          const barProgress = idx / arr.length;
                          const isPlayed = barProgress <= progress && progress > 0;
                          return (
                            <div
                              key={idx}
                              style={{ height: `${Math.max(20, Math.round(barVal * 100))}%` }}
                              className={`flex-1 min-w-[3px] rounded-full transition-colors ${
                                isPlayed ? 'bg-[#5B21B6]' : 'bg-[#CBD5E1]'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <span className="text-xs font-mono tabular-nums text-[#4E5D82] shrink-0">
                        {formatDuration(note.durationSec)}
                      </span>
                    </div>

                    {/* Transcription & Franca Analysis */}
                    {(note.transcript || note.aiAnalysis) && (
                      <div className="mt-4 pt-4 border-t border-[#E5EDFF] space-y-3">
                        {note.transcript && (
                          <div>
                            <p className="text-xs font-semibold text-[#4E5D82] mb-1">
                              Transcript
                            </p>
                            <p className="text-sm text-[#162447] leading-relaxed bg-[#F8FAFF] rounded-xl p-3 border border-[#E5EDFF]">
                              {note.transcript}
                            </p>
                          </div>
                        )}
                        {note.aiAnalysis && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <p className="text-xs font-semibold text-[#5B21B6]">
                                Franca’s Response & Takeaways
                              </p>
                              <button
                                type="button"
                                onClick={() => onSendNoteToChat(note)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                              >
                                <MessageSquarePlus className="w-3.5 h-3.5" />
                                <span>Discuss in Text Chat</span>
                              </button>
                            </div>
                            <div className="franca-prose rounded-xl bg-[#F3EFFF]/55 border border-[#E9D5FF] p-3.5">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {note.aiAnalysis}
                              </ReactMarkdown>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
