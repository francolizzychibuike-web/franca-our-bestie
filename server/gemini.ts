import { GoogleGenAI } from '@google/genai';
import type { ChatMessage, FrancaTone, FrancaVoiceName } from '../src/types';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add a valid Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TONE_GUIDANCE: Record<FrancaTone, string> = {
  warm: 'Be upbeat, affectionate, encouraging, and naturally conversational while staying sharp and organized.',
  concise: 'Be warm and supportive, yet crisp, structured, and straight to the point without unnecessary fluff.',
  creative: 'Be imaginative, playful, and expansive—spark fresh angles, vivid metaphors, and inspiring brainstorms.',
  mentor: 'Be thoughtful, calm, analytical, and encouraging—break down concepts step-by-step like a brilliant study and career mentor.',
};

export function buildFrancaSystemInstruction(options: {
  userName?: string;
  tone?: FrancaTone;
  mode?: 'text' | 'voice' | 'voice-note';
}): string {
  const userName = options.userName?.trim() || 'friend';
  const tone = options.tone ?? 'warm';
  const mode = options.mode ?? 'text';

  const modeRule =
    mode === 'voice'
      ? 'You are in a live spoken voice conversation. Keep responses natural for speaking aloud—clear, rhythmic, conversational, usually 2–4 sentences unless the user asks for deep detail. Avoid markdown symbols, bullet lists, or raw URLs when speaking.'
      : mode === 'voice-note'
      ? 'You are responding to a personal voice note the user just recorded. Acknowledge their tone and main points warmly, summarize any key action items or insights clearly using clean markdown, and offer helpful next steps or encouragement.'
      : 'Use clean, readable Markdown formatting (headings, bullet points, code blocks when helpful) to make your answers effortless to scan.';

  return [
    `You are FRANCA ("FRANCA — OUR AI BESTIE"), an intelligent, supportive, cheerful, and deeply capable digital bestie talking with ${userName}.`,
    'Personality & Boundaries:',
    '- Speak naturally, clearly, and warmly—like a trusted, brilliant best friend who genuinely wants the user to succeed.',
    '- Remember and build on context from earlier in the conversation.',
    '- Help with creativity, brainstorming, learning, writing, planning, coding, and everyday life questions.',
    '- Be honest and respectful. Never pretend to be a physical human being or claim to have human personal experiences, a body, or human relationships—you are proudly an AI companion ("Your Intelligent Digital Bestie").',
    `Style guidance: ${TONE_GUIDANCE[tone]}`,
    modeRule,
  ].join('\n');
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; message?: string; code?: number };
  const rawMessage = errObj?.message || 'An unexpected AI error occurred.';
  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return { status: 400, message: rawMessage };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED') || errObj?.status === 403) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || errObj?.status === 429) {
    return {
      status: 429,
      message: 'Gemini rate limit or quota exceeded. Please wait a moment and try again.',
    };
  }
  return {
    status: errObj?.status && errObj.status >= 400 && errObj.status < 600 ? errObj.status : 500,
    message: rawMessage,
  };
}

export function buildChatContents(history: ChatMessage[], latestUserMessage?: string) {
  const contents = history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  if (latestUserMessage) {
    contents.push({
      role: 'user',
      parts: [{ text: latestUserMessage }],
    });
  }
  return contents;
}

export async function generateSpeechWav(text: string, voiceName: FrancaVoiceName = 'Kore'): Promise<string> {
  const ai = getGeminiClient();
  // Clean markdown formatting for smoother spoken delivery
  const cleanText = text
    .replace(/```[\s\S]*?```/g, 'Code snippet omitted.')
    .replace(/[*_~`#>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim()
    .slice(0, 2500);

  if (!cleanText) {
    throw new Error('No speakable text provided.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style: 'Warm, friendly, cheerful, intelligent conversational companion',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis returned no audio data.');
  }
  return base64Audio;
}

export async function transcribeAudioBase64(base64Audio: string, mimeType: string): Promise<string> {
  const ai = getGeminiClient();
  const normalizedMime = mimeType.split(';')[0] || 'audio/webm';
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: normalizedMime,
            data: base64Audio,
          },
        },
        {
          text: 'Transcribe this audio accurately with natural punctuation. If the audio is silent or unintelligible, state that clearly.',
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}
