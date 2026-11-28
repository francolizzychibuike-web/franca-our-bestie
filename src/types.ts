export type AppSection = 'chat' | 'voice' | 'notes' | 'settings' | 'profile';

export type FrancaTone = 'warm' | 'concise' | 'creative' | 'mentor';

export type FrancaVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  source?: 'text' | 'voice' | 'voice-note';
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface VoiceNote {
  id: string;
  title: string;
  durationSec: number;
  mimeType: string;
  audioUrl: string;
  waveform: number[];
  transcript?: string;
  aiAnalysis?: string;
  createdAt: string;
}

export interface UserProfile {
  name: string;
  handle: string;
  email: string;
  bio: string;
  avatarUrl: string;
  preferredTone: FrancaTone;
}

export interface AppSettings {
  voiceName: FrancaVoiceName;
  autoSpeakReplies: boolean;
  streamingEnabled: boolean;
  liveModePreference: 'live' | 'turn-based';
}

export interface AppBootstrapData {
  profile: UserProfile;
  settings: AppSettings;
  conversations: Conversation[];
  voiceNotes: VoiceNote[];
}

export interface VoiceTurnMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}
