import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Send,
  Copy,
  Check,
  RotateCcw,
  Trash2,
  Plus,
  Volume2,
  Square,
  Lightbulb,
  BookOpen,
  Compass,
  Wand2,
} from 'lucide-react';
import type { ChatMessage, Conversation, FrancaVoiceName } from '../types';

interface TextChatViewProps {
  conversation: Conversation;
  userName: string;
  voiceName: FrancaVoiceName;
  onConversationUpdated: (updated: Conversation) => void;
  onNewChat: () => void;
  onClearConversation: (conversationId: string) => Promise<void>;
}

const STARTER_PROMPTS = [
  {
    icon: Lightbulb,
    title: 'Brainstorm a fresh project',
    prompt: 'Help me brainstorm 3 creative weekend project ideas I can actually finish and share.',
  },
  {
    icon: BookOpen,
    title: 'Learn something fast',
    prompt: 'Explain how modern neural networks learn, using a clear everyday analogy.',
  },
  {
    icon: Compass,
    title: 'Organize my week',
    prompt: 'Help me design a calm, realistic weekly routine that balances deep work and rest.',
  },
  {
    icon: Wand2,
    title: 'Polish my writing',
    prompt: 'Give me 5 warm, memorable ways to open an introductory email to a new collaborator.',
  },
];

export const TextChatView: React.FC<TextChatViewProps> = ({
  conversation,
  userName,
  voiceName,
  onConversationUpdated,
  onNewChat,
  onClearConversation,
}) => {
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages, streamingText, pendingUserMessage]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const stopSpeaking = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setSpeakingId(null);
  };

  const handleSpeakMessage = async (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    setSpeakingId(msg.id);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.content, voiceName }),
      });
      if (!res.ok) throw new Error('TTS unavailable');
      const data = (await res.json()) as { audioBase64: string };
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch {
      // Browser SpeechSynthesis fallback
      if ('speechSynthesis' in window) {
        const clean = msg.content.replace(/[*_`#>]/g, '');
        const utter = new SpeechSynthesisUtterance(clean);
        utter.onend = () => setSpeakingId(null);
        utter.onerror = () => setSpeakingId(null);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingId(null);
      }
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 2000);
    } catch {
      setErrorMessage('Could not copy text to clipboard.');
    }
  };

  const streamChatRequest = async (payload: {
    conversationId: string;
    message?: string;
    regenerateFromMessageId?: string;
  }) => {
    setErrorMessage(null);
    setIsStreaming(true);
    setStreamingText('');

    try {
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to reach Franca AI service.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;
          const jsonStr = line.slice(6);
          const parsed = JSON.parse(jsonStr) as {
            chunk?: string;
            done?: boolean;
            error?: string;
            conversation?: Conversation;
          };

          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.chunk) {
            accumulated += parsed.chunk;
            setStreamingText(accumulated);
          }
          if (parsed.done && parsed.conversation) {
            onConversationUpdated(parsed.conversation);
          }
        }
      }
    } catch (err) {
      setErrorMessage((err as Error).message || 'Something went wrong while chatting with Franca.');
    } finally {
      setIsStreaming(false);
      setPendingUserMessage(null);
      setStreamingText('');
    }
  };

  const handleSend = async (customText?: string) => {
    const trimmed = (customText ?? input).trim();
    if (!trimmed || isStreaming) return;
    if (!customText) {
      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    setPendingUserMessage(trimmed);
    await streamChatRequest({
      conversationId: conversation.id,
      message: trimmed,
    });
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (isStreaming) return;
    await streamChatRequest({
      conversationId: conversation.id,
      regenerateFromMessageId: assistantMessageId,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const showEmptyStarter = conversation.messages.length === 0 && !pendingUserMessage;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Sub-toolbar for quick actions */}
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-2.5 border-b border-[#E5EDFF] bg-white/60 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-2 text-xs text-[#4E5D82] min-w-0">
          <span className="font-medium text-[#0F1D40] truncate">{conversation.title}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap">
            {conversation.messages.length} messages
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewChat}
            disabled={isStreaming}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#1D4ED8] bg-[#EEF3FF] hover:bg-[#E0EAFF] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={() => onClearConversation(conversation.id)}
            disabled={isStreaming || conversation.messages.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#4E5D82] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {showEmptyStarter && (
            <div className="py-8 sm:py-12">
              <div className="flex flex-col items-center text-center mb-8">
                <div className="w-20 h-20 rounded-2xl overflow-hidden shadow-md shadow-[#1D4ED8]/15 ring-2 ring-[#D4AF37]/55 bg-white mb-4">
                  <img
                    src="/src/assets/images/franca_avatar_emblem_1795888363882.jpg"
                    alt="Franca AI Emblem"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1D40] tracking-tight text-balance">
                  Hey {userName}, what shall we create today?
                </h2>
                <p className="mt-2 text-sm sm:text-base text-[#4E5D82] max-w-lg">
                  Ask me anything—brainstorm ideas, untangle complex topics, write clearly, or plan your next big step.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => handleSend(item.prompt)}
                      className="text-left p-4 rounded-2xl bg-white/85 backdrop-blur-md border border-[#DCE6FF] hover:border-[#1D4ED8]/45 hover:shadow-md hover:shadow-[#1D4ED8]/10 transition-all cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <span className="p-1.5 rounded-lg bg-[#EEF3FF] text-[#1D4ED8] group-hover:bg-[#1D4ED8] group-hover:text-white transition-colors">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="font-display text-sm font-semibold text-[#0F1D40]">
                          {item.title}
                        </span>
                      </div>
                      <p className="text-xs text-[#4E5D82] line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {conversation.messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <img
                    src="/src/assets/images/franca_avatar_emblem_1795888363882.jpg"
                    alt="Franca"
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-xl object-cover ring-1 ring-[#D4AF37]/50 shadow-xs shrink-0 mt-0.5 bg-white"
                  />
                )}

                <div
                  className={`max-w-[85%] sm:max-w-[78%] ${
                    isUser
                      ? 'rounded-2xl rounded-tr-sm bg-gradient-to-br from-[#1D4ED8] to-[#3730A3] text-white px-4 py-3 shadow-sm shadow-[#1D4ED8]/20'
                      : 'rounded-2xl rounded-tl-sm bg-white/90 backdrop-blur-md border border-[#DCE6FF] px-4 py-3.5 shadow-sm shadow-[#0F1D40]/5'
                  }`}
                >
                  {isUser ? (
                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                      {msg.content}
                    </p>
                  ) : (
                    <div className="franca-prose break-words">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  )}

                  {/* Message Footer */}
                  <div
                    className={`mt-2.5 flex items-center justify-between gap-4 text-[11px] ${
                      isUser ? 'text-white/75' : 'text-[#64748B]'
                    }`}
                  >
                    <span className="tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>

                    {!isUser && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSpeakMessage(msg)}
                          title={speakingId === msg.id ? 'Stop reading' : 'Read aloud'}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F3EFFF] hover:text-[#5B21B6] transition-colors cursor-pointer"
                        >
                          {speakingId === msg.id ? (
                            <>
                              <Square className="w-3 h-3 fill-current text-[#5B21B6]" />
                              <span className="text-[#5B21B6] font-medium">Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg)}
                          title="Copy response"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#EEF3FF] hover:text-[#1D4ED8] transition-colors cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              <span className="text-[#16A34A] font-medium">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenerate(msg.id)}
                          disabled={isStreaming}
                          title="Regenerate response"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#EEF3FF] hover:text-[#1D4ED8] transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Regenerate</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Optimistic pending user prompt */}
          {pendingUserMessage && (
            <div className="flex gap-3 justify-end">
              <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-[#1D4ED8] to-[#3730A3] text-white px-4 py-3 shadow-sm shadow-[#1D4ED8]/20">
                <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                  {pendingUserMessage}
                </p>
              </div>
            </div>
          )}

          {/* Streaming AI Response / Loading Animation */}
          {isStreaming && (
            <div className="flex gap-3 justify-start">
              <img
                src="/src/assets/images/franca_avatar_emblem_1795888363882.jpg"
                alt="Franca thinking"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-xl object-cover ring-2 ring-[#6D28D9]/50 shadow-xs shrink-0 mt-0.5 bg-white"
              />
              <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tl-sm bg-white/95 backdrop-blur-md border border-[#D8B4FE]/60 px-4 py-3.5 shadow-sm shadow-[#5B21B6]/10">
                {streamingText ? (
                  <div className="franca-prose break-words">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {streamingText}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 py-1 text-xs font-medium text-[#5B21B6]">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span className="w-2 h-2 rounded-full bg-[#6D28D9] animate-bounce [animation-delay:-0.25s]" />
                      <span className="w-2 h-2 rounded-full bg-[#1D4ED8] animate-bounce [animation-delay:-0.12s]" />
                      <span className="w-2 h-2 rounded-full bg-[#D4AF37] animate-bounce" />
                    </span>
                    <span>Franca is thinking...</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
            >
              {errorMessage}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="px-4 sm:px-6 pb-4 pt-2 bg-gradient-to-t from-[#F8FAFF] via-[#F8FAFF]/95 to-transparent shrink-0">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-end gap-2 rounded-2xl bg-white/95 backdrop-blur-xl border border-[#CEDBFF] focus-within:border-[#1D4ED8] focus-within:ring-2 focus-within:ring-[#1D4ED8]/15 p-2 shadow-sm shadow-[#1D4ED8]/5 transition-all">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder="Message Franca... (Enter to send, Shift+Enter for new line)"
              disabled={isStreaming}
              className="flex-1 resize-none bg-transparent px-3 py-2 text-[15px] text-[#0F1D40] placeholder:text-[#7A88A8] focus:outline-none max-h-40 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => handleSend()}
              disabled={!input.trim() || isStreaming}
              aria-label="Send message"
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-gradient-to-r from-[#1D4ED8] to-[#5B21B6] text-white text-sm font-medium ring-1 ring-[#D4AF37]/60 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Send className="w-4 h-4 text-[#FDE047]" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
          <p className="mt-1.5 text-center text-[11px] text-[#64748B]">
            Franca is an AI companion designed to assist and collaborate with you.
          </p>
        </div>
      </div>
    </div>
  );
};
