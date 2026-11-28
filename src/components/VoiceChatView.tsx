import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  MessageSquarePlus,
  Radio,
  AlertCircle,
  Loader2,
  Send,
} from 'lucide-react';
import type { FrancaTone, FrancaVoiceName, VoiceTurnMessage } from '../types';

interface VoiceChatViewProps {
  userName: string;
  voiceName: FrancaVoiceName;
  tone: FrancaTone;
  preferredMode: 'live' | 'turn-based';
  onSaveTranscriptToChat: (turns: VoiceTurnMessage[]) => Promise<void>;
}

type VoiceState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'muted';

function resampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outputLength = Math.floor(input.length / ratio);
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(low + 1, input.length - 1);
    const frac = srcIdx - low;
    result[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return result;
}

function float32ToBase64Pcm16(floatData: Float32Array): string {
  const int16 = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const s = Math.max(-1, Math.min(1, floatData[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

export const VoiceChatView: React.FC<VoiceChatViewProps> = ({
  userName,
  voiceName,
  tone,
  preferredMode,
  onSaveTranscriptToChat,
}) => {
  const [engineMode, setEngineMode] = useState<'live' | 'turn-based'>(preferredMode);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<VoiceTurnMessage[]>([]);
  const [interimText, setInterimText] = useState('');
  const [bars, setBars] = useState<number[]>(Array(24).fill(0.14));
  const [turnRecording, setTurnRecording] = useState(false);
  const [savingToChat, setSavingToChat] = useState(false);

  const isMutedRef = useRef(false);
  const voiceStateRef = useRef<VoiceState>('idle');
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // Turn-based refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const turnAudioElRef = useRef<HTMLAudioElement | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const recognizedTextRef = useRef<string>('');
  const transcriptRef = useRef<VoiceTurnMessage[]>([]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    transcriptRef.current = transcript;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  useEffect(() => {
    return () => {
      cleanupAllResources();
    };
  }, []);

  const stopPlayback = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    if (turnAudioElRef.current) {
      turnAudioElRef.current.pause();
      turnAudioElRef.current = null;
    }
    window.speechSynthesis?.cancel();
  };

  const cleanupAllResources = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    stopPlayback();

    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    analyserRef.current = null;
    setBars(Array(24).fill(0.14));
  };

  const startWaveformLoop = () => {
    const update = () => {
      const analyser = analyserRef.current;
      const state = voiceStateRef.current;
      if (analyser && state === 'listening' && !isMutedRef.current) {
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        const nextBars = Array.from({ length: 24 }, (_, idx) => {
          const val = data[idx % data.length] ?? 0;
          return Math.max(0.14, Math.min(1, val / 170));
        });
        setBars(nextBars);
      } else if (state === 'speaking') {
        const t = performance.now() / 160;
        setBars(
          Array.from({ length: 24 }, (_, idx) =>
            Math.max(0.18, Math.min(0.95, 0.45 + 0.42 * Math.sin(t + idx * 0.55)))
          )
        );
      } else if (state === 'thinking') {
        const t = performance.now() / 320;
        setBars(
          Array.from({ length: 24 }, (_, idx) =>
            Math.max(0.14, 0.24 + 0.14 * Math.sin(t + idx * 0.4))
          )
        );
      } else {
        setBars(Array(24).fill(0.14));
      }
      animFrameRef.current = requestAnimationFrame(update);
    };
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = requestAnimationFrame(update);
  };

  const appendTranscriptEntry = (role: 'user' | 'assistant', text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && Date.now() - new Date(last.timestamp).getTime() < 5000) {
        // Merge streaming transcript chunks cleanly
        const needsSpace =
          last.text.length > 0 && !last.text.endsWith(' ') && !cleaned.startsWith(' ');
        const merged = {
          ...last,
          text: `${last.text}${needsSpace ? ' ' : ''}${cleaned}`,
          timestamp: new Date().toISOString(),
        };
        return [...prev.slice(0, -1), merged];
      }
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          role,
          text: cleaned,
          timestamp: new Date().toISOString(),
        },
      ];
    });
  };

  const requestMicrophone = async (): Promise<MediaStream | null> => {
    setPermissionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionError(
        'Microphone access is not supported in this browser context. Please use HTTPS or a modern browser.'
      );
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      return stream;
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setPermissionError(
          'Microphone permission was denied. Please allow microphone access in your browser address bar and try again.'
        );
      } else {
        setPermissionError(
          'Could not access your microphone. Make sure a microphone is connected and not used by another app.'
        );
      }
      return null;
    }
  };

  const playPcm24kChunk = (base64: string) => {
    const outputCtx = outputCtxRef.current;
    if (!outputCtx) return;
    if (outputCtx.state === 'suspended') {
      outputCtx.resume().catch(() => {});
    }
    const samples = base64Pcm16ToFloat32(base64);
    const audioBuffer = outputCtx.createBuffer(1, samples.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(samples), 0);

    const source = outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outputCtx.destination);

    const now = outputCtx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    setVoiceState('speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setVoiceState(isMutedRef.current ? 'muted' : 'listening');
      }
    };
    source.start(startAt);
  };

  const startLiveSession = async () => {
    setStatusNotice(null);
    const stream = await requestMicrophone();
    if (!stream) return;

    streamRef.current = stream;
    setVoiceState('connecting');
    setIsMuted(false);
    isMutedRef.current = false;

    const inputCtx = new AudioContext({ sampleRate: 16000 });
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;

    const source = inputCtx.createMediaStreamSource(stream);
    const analyser = inputCtx.createAnalyser();
    analyser.fftSize = 64;
    analyserRef.current = analyser;

    const processor = inputCtx.createScriptProcessor(4096, 1, 1);
    processorRef.current = processor;

    source.connect(analyser);
    analyser.connect(processor);
    processor.connect(inputCtx.destination);

    startWaveformLoop();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/live?voice=${encodeURIComponent(
      voiceName
    )}&tone=${encodeURIComponent(tone)}&userName=${encodeURIComponent(userName)}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    let sessionEstablished = false;

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data) as {
        type: string;
        data?: string;
        text?: string;
        message?: string;
      };

      if (msg.type === 'ready') {
        sessionEstablished = true;
        setVoiceState('listening');
        setStatusNotice('Live real-time voice connected. Speak naturally—you can interrupt anytime.');
      } else if (msg.type === 'audio' && msg.data) {
        playPcm24kChunk(msg.data);
      } else if (msg.type === 'inputTranscript' && msg.text) {
        appendTranscriptEntry('user', msg.text);
      } else if (msg.type === 'outputTranscript' && msg.text) {
        appendTranscriptEntry('assistant', msg.text);
      } else if (msg.type === 'interrupted') {
        stopPlayback();
        setVoiceState(isMutedRef.current ? 'muted' : 'listening');
      } else if (msg.type === 'turnComplete') {
        if (activeSourcesRef.current.size === 0) {
          setVoiceState(isMutedRef.current ? 'muted' : 'listening');
        }
      } else if (msg.type === 'error') {
        if (!sessionEstablished) {
          // Automatically fall back to reliable Turn-Based Speech Mode
          cleanupAllResources();
          setEngineMode('turn-based');
          setVoiceState('idle');
          setStatusNotice(
            'Switched to Turn-Based Voice Mode for reliable speech recognition and voice playback.'
          );
        } else {
          setPermissionError(msg.message || 'Voice stream interrupted.');
        }
      }
    };

    ws.onerror = () => {
      if (!sessionEstablished) {
        cleanupAllResources();
        setEngineMode('turn-based');
        setVoiceState('idle');
        setStatusNotice(
          'Switched to Turn-Based Voice Mode for reliable speech recognition and voice playback.'
        );
      }
    };

    processor.onaudioprocess = (e) => {
      if (isMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
      const raw = e.inputBuffer.getChannelData(0);
      const resampled = resampleTo16k(raw, inputCtx.sampleRate);
      const base64 = float32ToBase64Pcm16(resampled);
      ws.send(JSON.stringify({ audio: base64 }));
    };
  };

  // Turn-Based Speech Recognition + Gemini Audio Reply Fallback
  const startTurnCapture = async () => {
    if (voiceState === 'thinking' || voiceState === 'speaking') {
      stopPlayback();
      setVoiceState('idle');
      return;
    }

    if (turnRecording) {
      // Stop recording and submit turn
      stopTurnCaptureAndSend();
      return;
    }

    const stream = await requestMicrophone();
    if (!stream) return;

    streamRef.current = stream;
    setTurnRecording(true);
    setVoiceState('listening');
    setInterimText('');
    recognizedTextRef.current = '';
    setStatusNotice(null);

    const ctx = new AudioContext();
    inputCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    analyserRef.current = analyser;
    startWaveformLoop();

    // MediaRecorder as universal audio capture
    const mimeType = MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : 'audio/mp4';
    const recorder = new MediaRecorder(stream, { mimeType });
    audioChunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) audioChunksRef.current.push(e.data);
    };
    recorder.start(250);
    mediaRecorderRef.current = recorder;

    // Optional browser SpeechRecognition for instant live captions
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (SpeechRecCtor) {
      try {
        const rec = new SpeechRecCtor() as {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: (event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void;
          start: () => void;
          stop: () => void;
        };
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-US';
        rec.onresult = (event) => {
          let finalStr = '';
          let interimStr = '';
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            if (res.isFinal) finalStr += `${res[0].transcript} `;
            else interimStr += res[0].transcript;
          }
          recognizedTextRef.current = finalStr.trim();
          setInterimText(`${finalStr}${interimStr}`.trim());
        };
        rec.start();
        speechRecRef.current = rec;
      } catch {
        speechRecRef.current = null;
      }
    }
  };

  const stopTurnCaptureAndSend = async () => {
    setTurnRecording(false);
    setVoiceState('thinking');

    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    const capturedBlob = await new Promise<Blob | null>((resolve) => {
      if (!recorder || recorder.state === 'inactive') {
        resolve(null);
        return;
      }
      recorder.onstop = () => {
        resolve(new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
      };
      recorder.stop();
    });

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    analyserRef.current = null;

    const spokenText = (recognizedTextRef.current || interimText).trim();
    setInterimText('');

    try {
      let audioBase64: string | undefined;
      if (!spokenText && capturedBlob && capturedBlob.size > 0) {
        const buffer = await capturedBlob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        audioBase64 = btoa(binary);
      }

      if (!spokenText && !audioBase64) {
        setVoiceState('idle');
        setStatusNotice('No speech was captured. Tap the microphone and speak clearly.');
        return;
      }

      const historyPayload = transcriptRef.current.slice(-10).map((t) => ({
        role: t.role,
        text: t.text,
      }));

      const res = await fetch('/api/voice/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: spokenText || undefined,
          audioBase64,
          mimeType: capturedBlob?.type || 'audio/webm',
          history: historyPayload,
          voiceName,
        }),
      });

      const data = (await res.json()) as {
        userText?: string;
        replyText?: string;
        audioBase64?: string | null;
        ttsFallback?: boolean;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Voice response failed.');
      }

      if (data.userText) appendTranscriptEntry('user', data.userText);
      if (data.replyText) appendTranscriptEntry('assistant', data.replyText);

      if (data.audioBase64) {
        setVoiceState('speaking');
        const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
        turnAudioElRef.current = audio;
        audio.onended = () => setVoiceState('idle');
        audio.onerror = () => setVoiceState('idle');
        await audio.play();
      } else if (data.replyText && 'speechSynthesis' in window) {
        setVoiceState('speaking');
        const utter = new SpeechSynthesisUtterance(data.replyText);
        utter.onend = () => setVoiceState('idle');
        utter.onerror = () => setVoiceState('idle');
        window.speechSynthesis.speak(utter);
      } else {
        setVoiceState('idle');
      }
    } catch (err) {
      setPermissionError((err as Error).message);
      setVoiceState('idle');
    }
  };

  const handleTogglePrimaryMic = () => {
    if (engineMode === 'live') {
      if (voiceState === 'idle') {
        startLiveSession();
      } else {
        const nextMuted = !isMuted;
        setIsMuted(nextMuted);
        isMutedRef.current = nextMuted;
        setVoiceState(nextMuted ? 'muted' : 'listening');
      }
    } else {
      startTurnCapture();
    }
  };

  const handleEndConversation = () => {
    setTurnRecording(false);
    setIsMuted(false);
    isMutedRef.current = false;
    cleanupAllResources();
    setVoiceState('idle');
    setInterimText('');
  };

  const handleSwitchMode = (mode: 'live' | 'turn-based') => {
    handleEndConversation();
    setEngineMode(mode);
    setStatusNotice(null);
  };

  const handleSaveToChat = async () => {
    if (transcript.length === 0 || savingToChat) return;
    setSavingToChat(true);
    try {
      await onSaveTranscriptToChat(transcript);
    } finally {
      setSavingToChat(false);
    }
  };

  const stateLabel: Record<VoiceState, string> = {
    idle:
      engineMode === 'live'
        ? 'Ready to start live voice conversation'
        : 'Tap microphone to speak to Franca',
    connecting: 'Connecting to Franca Live Voice...',
    listening:
      engineMode === 'live'
        ? 'Listening to you...'
        : 'Listening... Tap microphone again to send',
    thinking: 'Franca is preparing a response...',
    speaking: 'Franca is speaking...',
    muted: 'Microphone muted',
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch flex-1">
        {/* Left/Center: Voice Interaction Stage */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-3xl bg-white/85 backdrop-blur-xl border border-[#DCE6FF] p-6 sm:p-8 shadow-sm shadow-[#1D4ED8]/5">
          {/* Header Mode Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F1D40]">
                Voice Studio
              </h2>
              <p className="text-xs text-[#4E5D82] mt-0.5">
                Voice: {voiceName} · {engineMode === 'live' ? 'Real-Time Streaming' : 'Turn-Based Speech'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EEF3FF] border border-[#D6E2FF]">
              <button
                type="button"
                onClick={() => handleSwitchMode('live')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  engineMode === 'live'
                    ? 'bg-white text-[#5B21B6] shadow-xs'
                    : 'text-[#4E5D82] hover:text-[#0F1D40]'
                }`}
              >
                Real-Time Live
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('turn-based')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  engineMode === 'turn-based'
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-[#4E5D82] hover:text-[#0F1D40]'
                }`}
              >
                Turn Mode
              </button>
            </div>
          </div>

          {/* Central Animated Voice Orb */}
          <div className="flex flex-col items-center justify-center py-8 sm:py-10">
            <div className="relative flex items-center justify-center">
              {/* Outer Ambient Glow */}
              <div
                className={`absolute w-52 h-52 rounded-full blur-2xl transition-opacity duration-500 ${
                  voiceState === 'listening'
                    ? 'bg-[#1D4ED8]/25 opacity-100 scale-105'
                    : voiceState === 'speaking'
                    ? 'bg-[#6D28D9]/30 opacity-100 scale-110'
                    : voiceState === 'thinking' || voiceState === 'connecting'
                    ? 'bg-[#D4AF37]/25 opacity-90'
                    : 'bg-[#1D4ED8]/10 opacity-60'
                }`}
                aria-hidden="true"
              />

              {/* Animated Ring */}
              <div
                className={`absolute w-44 h-44 rounded-full border-2 transition-transform duration-300 ${
                  voiceState === 'listening'
                    ? 'border-[#1D4ED8]/50 scale-105 animate-pulse'
                    : voiceState === 'speaking'
                    ? 'border-[#6D28D9]/60 scale-110 animate-pulse'
                    : 'border-[#D4AF37]/45 scale-100'
                }`}
                aria-hidden="true"
              />

              {/* Main Interactive Microphone Button */}
              <button
                type="button"
                onClick={handleTogglePrimaryMic}
                aria-label={
                  voiceState === 'idle'
                    ? 'Start voice conversation'
                    : turnRecording
                    ? 'Send voice message'
                    : isMuted
                    ? 'Unmute microphone'
                    : 'Mute microphone'
                }
                className={`relative z-10 w-36 h-36 rounded-full flex flex-col items-center justify-center gap-2 text-white shadow-xl transition-transform duration-200 active:scale-95 cursor-pointer ring-2 ring-[#D4AF37]/75 ${
                  voiceState === 'speaking'
                    ? 'bg-gradient-to-br from-[#5B21B6] via-[#6D28D9] to-[#1D4ED8]'
                    : voiceState === 'listening'
                    ? 'bg-gradient-to-br from-[#1D4ED8] via-[#4338CA] to-[#6D28D9]'
                    : voiceState === 'muted'
                    ? 'bg-gradient-to-br from-[#475569] to-[#334155]'
                    : 'bg-gradient-to-br from-[#1D4ED8] to-[#5B21B6] hover:scale-[1.03]'
                }`}
              >
                {voiceState === 'connecting' || voiceState === 'thinking' ? (
                  <Loader2 className="w-10 h-10 animate-spin text-[#FDE047]" />
                ) : voiceState === 'speaking' ? (
                  <Volume2 className="w-10 h-10 text-[#FDE047]" />
                ) : voiceState === 'muted' ? (
                  <MicOff className="w-10 h-10 text-white/90" />
                ) : turnRecording ? (
                  <Send className="w-9 h-9 text-[#FDE047]" />
                ) : (
                  <Mic className="w-10 h-10 text-[#FDE047]" />
                )}
                <span className="text-xs font-semibold tracking-wide">
                  {voiceState === 'idle'
                    ? 'Start Voice'
                    : turnRecording
                    ? 'Send Turn'
                    : voiceState === 'speaking'
                    ? 'Speaking'
                    : isMuted
                    ? 'Unmute'
                    : 'Listening'}
                </span>
              </button>
            </div>

            {/* Audio Waveform Bars */}
            <div
              className="mt-8 flex items-center justify-center gap-1.5 h-12 px-4"
              aria-hidden="true"
            >
              {bars.map((height, i) => (
                <div
                  key={i}
                  style={{ height: `${Math.round(height * 44)}px` }}
                  className={`w-1.5 rounded-full transition-[height] duration-75 ${
                    voiceState === 'speaking'
                      ? 'bg-gradient-to-t from-[#5B21B6] to-[#A855F7]'
                      : voiceState === 'listening'
                      ? 'bg-gradient-to-t from-[#1D4ED8] to-[#6D28D9]'
                      : 'bg-[#CBD5E1]'
                  }`}
                />
              ))}
            </div>

            {/* Explicit Accessible Status Text */}
            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-[#0F1D40]">
              <Radio
                className={`w-4 h-4 ${
                  voiceState === 'speaking'
                    ? 'text-[#6D28D9]'
                    : voiceState === 'listening'
                    ? 'text-[#1D4ED8]'
                    : 'text-[#64748B]'
                }`}
              />
              <span>{stateLabel[voiceState]}</span>
            </div>

            {interimText && (
              <p className="mt-2 text-xs text-[#4E5D82] italic max-w-md text-center">
                “{interimText}”
              </p>
            )}
          </div>

          {/* Alerts & Controls Footer */}
          <div className="space-y-3">
            {permissionError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{permissionError}</span>
              </div>
            )}

            {statusNotice && !permissionError && (
              <div className="rounded-xl border border-[#D6E2FF] bg-[#F4F7FF] px-4 py-2.5 text-xs text-[#1E40AF] text-center">
                {statusNotice}
              </div>
            )}

            <div className="flex items-center justify-center gap-3 pt-1">
              {engineMode === 'live' && voiceState !== 'idle' && (
                <button
                  type="button"
                  onClick={handleTogglePrimaryMic}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D6E2FF] bg-white hover:bg-[#F4F7FF] text-sm font-medium text-[#0F1D40] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isMuted ? (
                    <>
                      <Mic className="w-4 h-4 text-[#1D4ED8]" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4 text-[#64748B]" />
                      <span>Mute</span>
                    </>
                  )}
                </button>
              )}

              {(voiceState !== 'idle' || turnRecording) && (
                <button
                  type="button"
                  onClick={handleEndConversation}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-medium shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Conversation</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Voice Conversation Transcript */}
        <div className="lg:col-span-5 flex flex-col rounded-3xl bg-white/85 backdrop-blur-xl border border-[#DCE6FF] p-5 sm:p-6 shadow-sm shadow-[#1D4ED8]/5 min-h-[380px] max-h-[680px]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5EDFF] shrink-0">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1D40]">
                Voice Transcript
              </h3>
              <p className="text-xs text-[#4E5D82] tabular-nums">
                {transcript.length} {transcript.length === 1 ? 'turn' : 'turns'} recorded
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveToChat}
              disabled={transcript.length === 0 || savingToChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] hover:bg-[#E0EAFF] text-[#1D4ED8] text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>{savingToChat ? 'Saving...' : 'Save to Chat'}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto py-4 space-y-3">
            {transcript.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                <p className="text-sm font-medium text-[#0F1D40]">
                  No spoken transcript yet
                </p>
                <p className="text-xs text-[#4E5D82] mt-1 max-w-xs">
                  Start a voice conversation with Franca and every spoken exchange will appear here in real time.
                </p>
              </div>
            ) : (
              transcript.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                    item.role === 'user'
                      ? 'bg-[#EEF3FF] text-[#0F1D40] ml-6'
                      : 'bg-[#F3EFFF] text-[#3B0764] mr-6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold mb-1">
                    <span>{item.role === 'user' ? userName : 'Franca'}</span>
                    <span className="font-mono tabular-nums opacity-70">
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="leading-relaxed">{item.text}</p>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
        </div>
      </div>
    </div>
  );
};
