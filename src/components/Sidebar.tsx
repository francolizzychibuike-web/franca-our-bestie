import React from 'react';
import {
  MessageSquareText,
  Mic,
  AudioLines,
  Settings,
  User,
  Plus,
  Trash2,
  PanelLeftClose,
  X,
} from 'lucide-react';
import { FrancaLogo } from './FrancaLogo';
import type { AppSection, Conversation, UserProfile } from '../types';

interface SidebarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  profile: UserProfile;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  voiceNoteCount: number;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  profile,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  voiceNoteCount,
}) => {
  const navItems: Array<{
    id: AppSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: string;
  }> = [
    { id: 'chat', label: 'Text Chat', icon: MessageSquareText },
    { id: 'voice', label: 'Voice Chat', icon: Mic },
    {
      id: 'notes',
      label: 'Voice Notes',
      icon: AudioLines,
      meta: voiceNoteCount > 0 ? String(voiceNoteCount) : undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'profile', label: 'User Profile', icon: User },
  ];

  const renderContent = (isMobileDrawer: boolean) => {
    const isSlim = collapsed && !isMobileDrawer;

    return (
      <div className="flex flex-col h-full bg-white/90 backdrop-blur-xl border-r border-[#D6E2FF]">
        {/* Brand Header */}
        <div
          className={`flex items-center ${
            isSlim ? 'justify-center px-2' : 'justify-between px-4'
          } h-16 border-b border-[#E5EDFF] shrink-0`}
        >
          <FrancaLogo compact={isSlim} showTagline={!isSlim} />
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="p-2 rounded-lg text-[#4E5D82] hover:text-[#0F1D40] hover:bg-[#EEF3FF] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !isSlim && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="p-1.5 rounded-lg text-[#4E5D82] hover:text-[#0F1D40] hover:bg-[#EEF3FF] transition-colors cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* New Chat Button */}
        <div className={`${isSlim ? 'px-2' : 'px-3.5'} pt-4 pb-2 shrink-0`}>
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (isMobileDrawer) onCloseMobile();
            }}
            title="New Chat"
            className={`w-full flex items-center ${
              isSlim ? 'justify-center px-0 py-2.5' : 'justify-center gap-2 px-4 py-2.5'
            } rounded-xl bg-gradient-to-r from-[#1D4ED8] to-[#4338CA] text-white font-medium text-sm shadow-sm shadow-[#1D4ED8]/25 ring-1 ring-[#D4AF37]/60 hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap shrink-0`}
          >
            <Plus className="w-4 h-4 text-[#FDE047] shrink-0" />
            {!isSlim && <span>New Chat</span>}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className={`${isSlim ? 'px-2' : 'px-3'} py-2 space-y-1 shrink-0`} aria-label="Main sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const isVoiceItem = item.id === 'voice' || item.id === 'notes';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  if (isMobileDrawer) onCloseMobile();
                }}
                title={item.label}
                className={`w-full flex items-center ${
                  isSlim ? 'justify-center px-0 py-2.5' : 'justify-between px-3 py-2.5'
                } rounded-xl text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? isVoiceItem
                      ? 'bg-[#F3EFFF] text-[#5B21B6] ring-1 ring-[#5B21B6]/20'
                      : 'bg-[#EEF3FF] text-[#1D4ED8] ring-1 ring-[#1D4ED8]/20'
                    : 'text-[#4E5D82] hover:bg-[#F4F7FF] hover:text-[#0F1D40]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive
                        ? isVoiceItem
                          ? 'text-[#6D28D9]'
                          : 'text-[#1D4ED8]'
                        : 'text-[#64748B]'
                    }`}
                  />
                  {!isSlim && <span className="truncate">{item.label}</span>}
                </span>
                {!isSlim && item.meta && (
                  <span className="text-xs font-mono tabular-nums text-[#6D28D9]">
                    {item.meta}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Conversation History */}
        {!isSlim && (
          <div className="flex-1 min-h-0 flex flex-col mt-2 border-t border-[#E5EDFF]">
            <div className="px-4 pt-3 pb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4E5D82]">
                Conversation History
              </span>
              <span className="text-xs font-mono tabular-nums text-[#7A88A8]">
                {conversations.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1">
              {conversations.map((conv) => {
                const isSelected =
                  activeSection === 'chat' && conv.id === activeConversationId;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 transition-colors ${
                      isSelected
                        ? 'bg-[#EEF3FF] text-[#0F1D40]'
                        : 'text-[#4E5D82] hover:bg-[#F4F7FF] hover:text-[#0F1D40]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onSelectSection('chat');
                        if (isMobileDrawer) onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium truncate">{conv.title}</p>
                      <p className="text-[11px] text-[#7A88A8] tabular-nums truncate mt-0.5">
                        {formatRelativeTime(conv.updatedAt)} · {conv.messages.length} msgs
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConversation(conv.id);
                      }}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="p-1 rounded-md text-[#94A3B8] hover:text-[#DC2626] hover:bg-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isSlim && <div className="flex-1" />}

        {/* User Profile Quick Bar */}
        <div className="border-t border-[#E5EDFF] p-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectSection('profile');
              if (isMobileDrawer) onCloseMobile();
            }}
            className={`w-full flex items-center ${
              isSlim ? 'justify-center' : 'gap-2.5'
            } p-1.5 rounded-xl hover:bg-[#F4F7FF] transition-colors cursor-pointer text-left`}
            title={profile.name}
          >
            <img
              src={profile.avatarUrl}
              alt={profile.name}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover ring-2 ring-[#D4AF37]/50 shrink-0 bg-[#EEF3FF]"
            />
            {!isSlim && (
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0F1D40] truncate">
                  {profile.name}
                </p>
                <p className="text-xs text-[#4E5D82] truncate">{profile.handle}</p>
              </div>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-[272px]'
        }`}
      >
        {renderContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#0F1D40]/35 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[280px] max-w-[85vw] h-full z-10 shadow-2xl">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
