import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AppBootstrapData,
  AppSettings,
  ChatMessage,
  Conversation,
  UserProfile,
  VoiceNote,
} from '../src/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const STORE_PATH = path.join(DATA_DIR, 'franca-store.json');

function ensureStorageDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
}

function createInitialStore(): AppBootstrapData {
  const now = new Date().toISOString();
  return {
    profile: {
      name: 'Francoise',
      handle: '@francoise',
      email: 'francolizzychibuike@gmail.com',
      bio: 'Building ideas, learning daily, and collaborating with Franca.',
      avatarUrl: '/src/assets/images/user_profile_avatar_1795888365464.jpg',
      preferredTone: 'warm',
    },
    settings: {
      voiceName: 'Kore',
      autoSpeakReplies: false,
      streamingEnabled: true,
      liveModePreference: 'live',
    },
    conversations: [
      {
        id: crypto.randomUUID(),
        title: 'Welcome to Franca',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content:
              "Hey there! I'm **Franca**, your intelligent digital bestie. I'm here to brainstorm ideas, help with your projects, talk things through in real-time voice chat, or analyze your voice notes.\n\nWhat's on your mind today?",
            createdAt: now,
            source: 'text',
          },
        ],
      },
    ],
    voiceNotes: [],
  };
}

let cachedStore: AppBootstrapData | null = null;

export function readStore(): AppBootstrapData {
  ensureStorageDirs();
  if (cachedStore) {
    return cachedStore;
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as AppBootstrapData;
    cachedStore = parsed;
    return parsed;
  } catch {
    const initial = createInitialStore();
    writeStore(initial);
    return initial;
  }
}

export function writeStore(data: AppBootstrapData): void {
  ensureStorageDirs();
  cachedStore = data;
  const tempPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tempPath, STORE_PATH);
}

export function updateProfile(patch: Partial<UserProfile>): UserProfile {
  const store = readStore();
  store.profile = { ...store.profile, ...patch };
  writeStore(store);
  return store.profile;
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const store = readStore();
  store.settings = { ...store.settings, ...patch };
  writeStore(store);
  return store.settings;
}

export function createConversation(title = 'New Conversation'): Conversation {
  const store = readStore();
  const now = new Date().toISOString();
  const conv: Conversation = {
    id: crypto.randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  store.conversations.unshift(conv);
  writeStore(store);
  return conv;
}

export function getConversation(id: string): Conversation | undefined {
  const store = readStore();
  return store.conversations.find((c) => c.id === id);
}

export function deleteConversation(id: string): boolean {
  const store = readStore();
  const before = store.conversations.length;
  store.conversations = store.conversations.filter((c) => c.id !== id);
  if (store.conversations.length === 0) {
    const now = new Date().toISOString();
    store.conversations.push({
      id: crypto.randomUUID(),
      title: 'New Conversation',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
  }
  writeStore(store);
  return store.conversations.length !== before;
}

export function clearConversationMessages(id: string): Conversation | null {
  const store = readStore();
  const conv = store.conversations.find((c) => c.id === id);
  if (!conv) return null;
  conv.messages = [];
  conv.title = 'New Conversation';
  conv.updatedAt = new Date().toISOString();
  writeStore(store);
  return conv;
}

export function appendMessages(
  conversationId: string,
  newMessages: ChatMessage[],
  title?: string
): Conversation | null {
  const store = readStore();
  const conv = store.conversations.find((c) => c.id === conversationId);
  if (!conv) return null;
  conv.messages.push(...newMessages);
  if (title) {
    conv.title = title;
  }
  conv.updatedAt = new Date().toISOString();
  writeStore(store);
  return conv;
}

export function replaceAssistantMessageFrom(
  conversationId: string,
  targetMessageId: string,
  newAssistantContent: string
): { conversation: Conversation; newMessage: ChatMessage } | null {
  const store = readStore();
  const conv = store.conversations.find((c) => c.id === conversationId);
  if (!conv) return null;
  const idx = conv.messages.findIndex((m) => m.id === targetMessageId);
  if (idx === -1) return null;
  const newMessage: ChatMessage = {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: newAssistantContent,
    createdAt: new Date().toISOString(),
    source: conv.messages[idx].source ?? 'text',
  };
  conv.messages = [...conv.messages.slice(0, idx), newMessage];
  conv.updatedAt = new Date().toISOString();
  writeStore(store);
  return { conversation: conv, newMessage };
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes('webm')) return 'webm';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  return 'webm';
}

export function saveVoiceNoteAudio(params: {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  title?: string;
  waveform: number[];
}): VoiceNote {
  ensureStorageDirs();
  const store = readStore();
  const id = crypto.randomUUID();
  const ext = extensionForMime(params.mimeType);
  const filePath = path.join(AUDIO_DIR, `${id}.${ext}`);
  const buffer = Buffer.from(params.audioBase64, 'base64');
  fs.writeFileSync(filePath, buffer);

  const noteNumber = store.voiceNotes.length + 1;
  const note: VoiceNote = {
    id,
    title: params.title?.trim() || `Voice Note ${noteNumber}`,
    durationSec: Math.max(1, Math.round(params.durationSec)),
    mimeType: params.mimeType,
    audioUrl: `/api/voice-notes/${id}/audio`,
    waveform: params.waveform.length > 0 ? params.waveform : [0.2, 0.45, 0.7, 0.4, 0.6, 0.3],
    createdAt: new Date().toISOString(),
  };

  store.voiceNotes.unshift(note);
  writeStore(store);
  return note;
}

export function getVoiceNote(id: string): VoiceNote | undefined {
  const store = readStore();
  return store.voiceNotes.find((n) => n.id === id);
}

export function getVoiceNoteAudioFile(id: string): { filePath: string; mimeType: string } | null {
  const note = getVoiceNote(id);
  if (!note) return null;
  const ext = extensionForMime(note.mimeType);
  const filePath = path.join(AUDIO_DIR, `${id}.${ext}`);
  if (!fs.existsSync(filePath)) return null;
  return { filePath, mimeType: note.mimeType };
}

export function updateVoiceNoteAnalysis(
  id: string,
  transcript: string,
  aiAnalysis: string
): VoiceNote | null {
  const store = readStore();
  const note = store.voiceNotes.find((n) => n.id === id);
  if (!note) return null;
  note.transcript = transcript;
  note.aiAnalysis = aiAnalysis;
  writeStore(store);
  return note;
}

export function deleteVoiceNote(id: string): boolean {
  const store = readStore();
  const note = store.voiceNotes.find((n) => n.id === id);
  if (!note) return false;
  const ext = extensionForMime(note.mimeType);
  const filePath = path.join(AUDIO_DIR, `${id}.${ext}`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  store.voiceNotes = store.voiceNotes.filter((n) => n.id !== id);
  writeStore(store);
  return true;
}
