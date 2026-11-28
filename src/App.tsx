import { useEffect, useMemo, useState } from 'react';
import { Menu, PanelLeftOpen, Plus } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { TextChatView } from './components/TextChatView';
import { VoiceChatView } from './components/VoiceChatView';
import { VoiceNotesView } from './components/VoiceNotesView';
import { SettingsView } from './components/SettingsView';
import { ProfileView } from './components/ProfileView';
import type {
  AppBootstrapData,
  AppSection,
  AppSettings,
  Conversation,
  UserProfile,
  VoiceNote,
  VoiceTurnMessage,
} from './types';

export default function App() {
  const [data, setData] = useState<AppBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<AppSection>('chat');
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/bootstrap')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load Franca workspace.');
        return (await res.json()) as AppBootstrapData;
      })
      .then((boot) => {
        if (!active) return;
        setData(boot);
        if (boot.conversations.length > 0) {
          setActiveConversationId(boot.conversations[0].id);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError((err as Error).message);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const activeConversation = useMemo(() => {
    if (!data || data.conversations.length === 0) return null;
    return (
      data.conversations.find((c) => c.id === activeConversationId) ??
      data.conversations[0]
    );
  }, [data, activeConversationId]);

  const totalMessageCount = useMemo(() => {
    if (!data) return 0;
    return data.conversations.reduce((acc, c) => acc + c.messages.length, 0);
  }, [data]);

  const handleNewChat = async () => {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'New Conversation' }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as Conversation;
    setData((prev) =>
      prev
        ? { ...prev, conversations: [created, ...prev.conversations] }
        : prev
    );
    setActiveConversationId(created.id);
    setActiveSection('chat');
  };

  const handleDeleteConversation = async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    const body = (await res.json()) as { conversations: Conversation[] };
    setData((prev) => (prev ? { ...prev, conversations: body.conversations } : prev));
    if (activeConversationId === id && body.conversations.length > 0) {
      setActiveConversationId(body.conversations[0].id);
    }
  };

  const handleClearConversation = async (id: string) => {
    const res = await fetch(`/api/conversations/${id}/messages`, {
      method: 'DELETE',
    });
    if (!res.ok) return;
    const updated = (await res.json()) as Conversation;
    setData((prev) =>
      prev
        ? {
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === updated.id ? updated : c
            ),
          }
        : prev
    );
  };

  const handleConversationUpdated = (updated: Conversation) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === updated.id ? updated : c
            ),
          }
        : prev
    );
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as AppSettings;
    setData((prev) => (prev ? { ...prev, settings: updated } : prev));
  };

  const handleUpdateProfile = async (patch: Partial<UserProfile>) => {
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as UserProfile;
    setData((prev) => (prev ? { ...prev, profile: updated } : prev));
  };

  const handleNoteCreated = (note: VoiceNote) => {
    setData((prev) =>
      prev ? { ...prev, voiceNotes: [note, ...prev.voiceNotes] } : prev
    );
  };

  const handleNoteUpdated = (note: VoiceNote) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            voiceNotes: prev.voiceNotes.map((n) => (n.id === note.id ? note : n)),
          }
        : prev
    );
  };

  const handleNoteDeleted = (id: string) => {
    setData((prev) =>
      prev
        ? { ...prev, voiceNotes: prev.voiceNotes.filter((n) => n.id !== id) }
        : prev
    );
  };

  const handleSaveTranscriptToChat = async (turns: VoiceTurnMessage[]) => {
    const convRes = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Voice Chat Session' }),
    });
    if (!convRes.ok) return;
    const created = (await convRes.json()) as Conversation;

    const mappedMessages = turns.map((t) => ({
      id: t.id,
      role: t.role,
      content: t.text,
      createdAt: t.timestamp,
      source: 'voice' as const,
    }));

    const appendRes = await fetch(`/api/conversations/${created.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: mappedMessages,
        title:
          turns[0]?.text.slice(0, 42) || 'Voice Chat Session',
      }),
    });
    if (!appendRes.ok) return;
    const populated = (await appendRes.json()) as Conversation;
    setData((prev) =>
      prev
        ? { ...prev, conversations: [populated, ...prev.conversations] }
        : prev
    );
    setActiveConversationId(populated.id);
    setActiveSection('chat');
  };

  const handleSendNoteToChat = async (note: VoiceNote) => {
    const convRes = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: note.title }),
    });
    if (!convRes.ok) return;
    const created = (await convRes.json()) as Conversation;

    const now = new Date().toISOString();
    const messages = [
      {
        id: crypto.randomUUID(),
        role: 'user' as const,
        content: note.transcript
          ? `Voice Note (${note.title}):\n\n"${note.transcript}"`
          : `I recorded a voice note titled "${note.title}".`,
        createdAt: now,
        source: 'voice-note' as const,
      },
      {
        id: crypto.randomUUID(),
        role: 'assistant' as const,
        content:
          note.aiAnalysis ||
          'I have your voice note ready! What would you like to explore further from it?',
        createdAt: now,
        source: 'voice-note' as const,
      },
    ];

    const appendRes = await fetch(`/api/conversations/${created.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, title: note.title }),
    });
    if (!appendRes.ok) return;
    const populated = (await appendRes.json()) as Conversation;
    setData((prev) =>
      prev
        ? { ...prev, conversations: [populated, ...prev.conversations] }
        : prev
    );
    setActiveConversationId(populated.id);
    setActiveSection('chat');
  };

  const sectionTitle: Record<AppSection, string> = {
    chat: 'Text Chat',
    voice: 'Voice Chat',
    notes: 'Voice Notes',
    settings: 'Settings',
    profile: 'User Profile',
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFF] text-[#0F1D40]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1D4ED8] to-[#5B21B6] animate-pulse shadow-md" />
          <p className="font-display text-sm font-semibold text-[#4E5D82]">
            Opening FRANCA — OUR AI BESTIE...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFF] px-4">
        <div className="max-w-md rounded-2xl border border-[#FCA5A5] bg-white p-6 text-center shadow-sm">
          <h1 className="font-display text-lg font-bold text-[#0F1D40]">
            Unable to connect to Franca
          </h1>
          <p className="mt-2 text-sm text-[#4E5D82]">
            {loadError || 'Workspace state could not be loaded.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 px-4 py-2 rounded-xl bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#F8FAFF] text-[#0F1D40]">
      {/* Soft ambient blue & purple mesh gradients */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute -top-32 -right-24 w-[460px] h-[460px] rounded-full bg-[#1D4ED8]/10 blur-3xl" />
        <div className="absolute -bottom-36 left-1/4 w-[520px] h-[520px] rounded-full bg-[#6D28D9]/10 blur-3xl" />
        <div className="absolute top-1/3 -left-24 w-[320px] h-[320px] rounded-full bg-[#D4AF37]/8 blur-3xl" />
      </div>

      {/* Collapsible Sidebar */}
      <div className="relative z-20 flex">
        <Sidebar
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          conversations={data.conversations}
          activeConversationId={activeConversation?.id ?? ''}
          onSelectConversation={setActiveConversationId}
          onNewChat={handleNewChat}
          onDeleteConversation={handleDeleteConversation}
          profile={data.profile}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          voiceNoteCount={data.voiceNotes.length}
        />
      </div>

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-[#D6E2FF] bg-white/80 backdrop-blur-xl flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 rounded-lg text-[#4E5D82] hover:text-[#0F1D40] hover:bg-[#EEF3FF] transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="hidden md:inline-flex p-2 rounded-lg text-[#4E5D82] hover:text-[#0F1D40] hover:bg-[#EEF3FF] transition-colors cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0F1D40] truncate">
                {sectionTitle[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeSection !== 'chat' && (
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#1D4ED8] to-[#4338CA] text-white text-xs font-medium ring-1 ring-[#D4AF37]/60 hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#FDE047]" />
                <span>New Chat</span>
              </button>
            )}
          </div>
        </header>

        {/* Active Section Viewport */}
        <main className="flex-1 min-h-0">
          {activeSection === 'chat' && activeConversation && (
            <TextChatView
              conversation={activeConversation}
              userName={data.profile.name}
              voiceName={data.settings.voiceName}
              onConversationUpdated={handleConversationUpdated}
              onNewChat={handleNewChat}
              onClearConversation={handleClearConversation}
            />
          )}

          {activeSection === 'voice' && (
            <VoiceChatView
              userName={data.profile.name}
              voiceName={data.settings.voiceName}
              tone={data.profile.preferredTone}
              preferredMode={data.settings.liveModePreference}
              onSaveTranscriptToChat={handleSaveTranscriptToChat}
            />
          )}

          {activeSection === 'notes' && (
            <VoiceNotesView
              voiceNotes={data.voiceNotes}
              onNoteCreated={handleNoteCreated}
              onNoteUpdated={handleNoteUpdated}
              onNoteDeleted={handleNoteDeleted}
              onSendNoteToChat={handleSendNoteToChat}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={data.settings}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {activeSection === 'profile' && (
            <ProfileView
              profile={data.profile}
              conversationCount={data.conversations.length}
              messageCount={totalMessageCount}
              voiceNoteCount={data.voiceNotes.length}
              onUpdateProfile={handleUpdateProfile}
            />
          )}
        </main>
      </div>
    </div>
  );
}
