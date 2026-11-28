import React, { useState } from 'react';
import { Check, Save } from 'lucide-react';
import type { FrancaTone, UserProfile } from '../types';

interface ProfileViewProps {
  profile: UserProfile;
  conversationCount: number;
  messageCount: number;
  voiceNoteCount: number;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
}

const TONE_OPTIONS: Array<{
  id: FrancaTone;
  label: string;
  description: string;
}> = [
  {
    id: 'warm',
    label: 'Warm Bestie',
    description: 'Cheerful, encouraging, and naturally conversational.',
  },
  {
    id: 'concise',
    label: 'Crisp & Concise',
    description: 'Supportive yet focused, structured, and direct.',
  },
  {
    id: 'creative',
    label: 'Creative Muse',
    description: 'Playful, imaginative, and great for brainstorming.',
  },
  {
    id: 'mentor',
    label: 'Study & Project Mentor',
    description: 'Thoughtful, step-by-step guidance for learning and building.',
  },
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  conversationCount,
  messageCount,
  voiceNoteCount,
  onUpdateProfile,
}) => {
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [email, setEmail] = useState(profile.email);
  const [bio, setBio] = useState(profile.bio);
  const [preferredTone, setPreferredTone] = useState<FrancaTone>(
    profile.preferredTone
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateProfile({
        name: name.trim() || profile.name,
        handle: handle.trim() || profile.handle,
        email: email.trim() || profile.email,
        bio: bio.trim(),
        preferredTone,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Profile Header Card */}
        <section className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-6 sm:p-7 shadow-xs flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <img
            src={profile.avatarUrl}
            alt={profile.name}
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-2xl object-cover ring-2 ring-[#D4AF37]/65 shadow-sm bg-[#EEF3FF] shrink-0"
          />
          <div className="flex-1 text-center sm:text-left min-w-0">
            <h2 className="font-display text-2xl font-bold text-[#0F1D40] truncate">
              {profile.name}
            </h2>
            <p className="text-sm text-[#4E5D82] mt-0.5">
              {profile.handle} · {profile.email}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs font-medium text-[#1D4ED8] tabular-nums">
              <span>{conversationCount} Conversations</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span>{messageCount} Messages</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">
                ·
              </span>
              <span className="text-[#5B21B6]">{voiceNoteCount} Voice Notes</span>
            </div>
          </div>
        </section>

        {/* Edit Profile Form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl bg-white/90 backdrop-blur-xl border border-[#DCE6FF] p-6 sm:p-7 shadow-xs space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-semibold text-[#0F1D40] mb-1.5"
              >
                Display Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#D6E2FF] bg-[#F8FAFF] px-3.5 py-2.5 text-sm text-[#0F1D40] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-handle"
                className="block text-xs font-semibold text-[#0F1D40] mb-1.5"
              >
                Handle
              </label>
              <input
                id="profile-handle"
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="w-full rounded-xl border border-[#D6E2FF] bg-[#F8FAFF] px-3.5 py-2.5 text-sm text-[#0F1D40] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-email"
              className="block text-xs font-semibold text-[#0F1D40] mb-1.5"
            >
              Email Address
            </label>
            <input
              id="profile-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#D6E2FF] bg-[#F8FAFF] px-3.5 py-2.5 text-sm text-[#0F1D40] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-bio"
              className="block text-xs font-semibold text-[#0F1D40] mb-1.5"
            >
              About You (helps Franca personalize conversations)
            </label>
            <textarea
              id="profile-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-xl border border-[#D6E2FF] bg-[#F8FAFF] px-3.5 py-2.5 text-sm text-[#0F1D40] focus:border-[#1D4ED8] focus:outline-none resize-none"
            />
          </div>

          <div>
            <p className="text-xs font-semibold text-[#0F1D40] mb-2">
              Franca’s Companion Style
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {TONE_OPTIONS.map((opt) => {
                const selected = preferredTone === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreferredTone(opt.id)}
                    className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#1D4ED8] bg-[#EEF3FF]/80'
                        : 'border-[#E5EDFF] bg-[#F8FAFF] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <p className="font-display text-sm font-semibold text-[#0F1D40]">
                      {opt.label}
                    </p>
                    <p className="text-xs text-[#4E5D82] mt-0.5">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16A34A]">
                <Check className="w-4 h-4" />
                <span>Profile updated</span>
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#1D4ED8] to-[#5B21B6] text-white text-sm font-medium ring-1 ring-[#D4AF37]/60 hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-4 h-4 text-[#FDE047]" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
