import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { Modality, type LiveServerMessage } from '@google/genai';
import {
  appendMessages,
  clearConversationMessages,
  createConversation,
  deleteConversation,
  deleteVoiceNote,
  getConversation,
  getVoiceNote,
  getVoiceNoteAudioFile,
  readStore,
  replaceAssistantMessageFrom,
  saveVoiceNoteAudio,
  updateProfile,
  updateSettings,
  updateVoiceNoteAnalysis,
} from './server/store';
import {
  buildChatContents,
  buildFrancaSystemInstruction,
  formatGeminiError,
  generateSpeechWav,
  getGeminiClient,
  transcribeAudioBase64,
} from './server/gemini';
import type { ChatMessage, FrancaTone, FrancaVoiceName } from './src/types';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Bootstrap all persisted state
  app.get('/api/bootstrap', (_req, res) => {
    const store = readStore();
    res.json(store);
  });

  // Profile & Settings
  app.put('/api/profile', (req, res) => {
    try {
      const updated = updateProfile(req.body ?? {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/settings', (req, res) => {
    try {
      const updated = updateSettings(req.body ?? {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Conversations
  app.post('/api/conversations', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : 'New Conversation';
    const conv = createConversation(title);
    res.status(201).json(conv);
  });

  app.delete('/api/conversations/:id', (req, res) => {
    deleteConversation(req.params.id);
    res.json({ ok: true, conversations: readStore().conversations });
  });

  app.delete('/api/conversations/:id/messages', (req, res) => {
    const cleared = clearConversationMessages(req.params.id);
    if (!cleared) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(cleared);
  });

  // Append a message pair (e.g. syncing voice note discussion into chat)
  app.post('/api/conversations/:id/messages', (req, res) => {
    const { messages, title } = req.body ?? {};
    if (!Array.isArray(messages)) {
      res.status(400).json({ error: 'messages array is required.' });
      return;
    }
    const updated = appendMessages(req.params.id, messages, title);
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(updated);
  });

  // Streaming Text Chat (SSE)
  app.post('/api/chat/stream', async (req, res) => {
    const { conversationId, message, regenerateFromMessageId } = req.body as {
      conversationId?: string;
      message?: string;
      regenerateFromMessageId?: string;
    };

    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const store = readStore();
    const conv = getConversation(conversationId);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    let historyForModel: ChatMessage[] = [];
    let promptText = (message ?? '').trim();

    if (regenerateFromMessageId) {
      const targetIdx = conv.messages.findIndex((m) => m.id === regenerateFromMessageId);
      if (targetIdx === -1) {
        res.status(404).json({ error: 'Message to regenerate was not found.' });
        return;
      }
      historyForModel = conv.messages.slice(0, targetIdx);
      const lastUser = [...historyForModel].reverse().find((m) => m.role === 'user');
      if (!lastUser) {
        res.status(400).json({ error: 'Cannot regenerate without a preceding user message.' });
        return;
      }
      // Exclude the last user message from history and pass it as latestUserMessage
      const lastUserIdx = historyForModel.map((m) => m.id).lastIndexOf(lastUser.id);
      promptText = lastUser.content;
      historyForModel = historyForModel.slice(0, lastUserIdx);
    } else {
      if (!promptText) {
        res.status(400).json({ error: 'Message content cannot be empty.' });
        return;
      }
      historyForModel = conv.messages;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const ai = getGeminiClient();
      const systemInstruction = buildFrancaSystemInstruction({
        userName: store.profile.name,
        tone: store.profile.preferredTone,
        mode: 'text',
      });

      const contents = buildChatContents(historyForModel, promptText);
      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents,
        config: { systemInstruction },
      });

      let fullReply = '';
      for await (const chunk of stream) {
        const delta = chunk.text ?? '';
        if (delta) {
          fullReply += delta;
          sendEvent({ chunk: delta });
        }
      }

      if (!fullReply.trim()) {
        fullReply = "I'm right here with you, though I didn't catch a clear prompt. Could you share a little more?";
        sendEvent({ chunk: fullReply });
      }

      if (regenerateFromMessageId) {
        const replaced = replaceAssistantMessageFrom(
          conversationId,
          regenerateFromMessageId,
          fullReply
        );
        sendEvent({
          done: true,
          conversation: replaced?.conversation,
          assistantMessage: replaced?.newMessage,
        });
      } else {
        const now = new Date().toISOString();
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          content: promptText,
          createdAt: now,
          source: 'text',
        };
        const assistantMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: fullReply,
          createdAt: new Date().toISOString(),
          source: 'text',
        };

        const shouldAutoTitle = conv.messages.length === 0 || conv.title === 'New Conversation';
        const autoTitle = shouldAutoTitle
          ? promptText.length > 42
            ? `${promptText.slice(0, 42).trim()}...`
            : promptText
          : undefined;

        const updatedConv = appendMessages(conversationId, [userMsg, assistantMsg], autoTitle);
        sendEvent({
          done: true,
          conversation: updatedConv,
          userMessage: userMsg,
          assistantMessage: assistantMsg,
        });
      }
      res.end();
    } catch (error) {
      const formatted = formatGeminiError(error);
      sendEvent({ error: formatted.message, status: formatted.status });
      res.end();
    }
  });

  // Text-to-Speech endpoint for any reply
  app.post('/api/tts', async (req, res) => {
    try {
      const { text, voiceName } = req.body as { text?: string; voiceName?: FrancaVoiceName };
      if (!text?.trim()) {
        res.status(400).json({ error: 'text is required.' });
        return;
      }
      const store = readStore();
      const base64Audio = await generateSpeechWav(text, voiceName || store.settings.voiceName);
      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Turn-based Voice Chat fallback / hands-free endpoint (text or recorded audio -> reply + TTS)
  app.post('/api/voice/turn', async (req, res) => {
    try {
      const { transcript, audioBase64, mimeType, history, voiceName } = req.body as {
        transcript?: string;
        audioBase64?: string;
        mimeType?: string;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
        voiceName?: FrancaVoiceName;
      };

      const store = readStore();
      let userText = (transcript ?? '').trim();

      if (!userText && audioBase64) {
        userText = await transcribeAudioBase64(audioBase64, mimeType || 'audio/webm');
      }

      if (!userText) {
        res.status(400).json({ error: 'No speech transcript or audio detected.' });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = buildFrancaSystemInstruction({
        userName: store.profile.name,
        tone: store.profile.preferredTone,
        mode: 'voice',
      });

      const contents = (history ?? []).map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text }],
      }));
      contents.push({ role: 'user', parts: [{ text: userText }] });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: { systemInstruction },
      });

      const replyText =
        response.text?.trim() || "I heard you! Tell me a bit more about what you're thinking.";

      let replyAudioBase64: string | null = null;
      let ttsFallback = false;
      try {
        replyAudioBase64 = await generateSpeechWav(
          replyText,
          voiceName || store.settings.voiceName
        );
      } catch {
        ttsFallback = true;
      }

      res.json({
        userText,
        replyText,
        audioBase64: replyAudioBase64,
        mimeType: 'audio/wav',
        ttsFallback,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Voice Notes CRUD + Audio Streaming + AI Analysis
  app.post('/api/voice-notes', (req, res) => {
    try {
      const { audioBase64, mimeType, durationSec, title, waveform } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        durationSec?: number;
        title?: string;
        waveform?: number[];
      };
      if (!audioBase64) {
        res.status(400).json({ error: 'audioBase64 is required.' });
        return;
      }
      const note = saveVoiceNoteAudio({
        audioBase64,
        mimeType: mimeType || 'audio/webm',
        durationSec: durationSec ?? 1,
        title,
        waveform: Array.isArray(waveform) ? waveform : [],
      });
      res.status(201).json(note);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.get('/api/voice-notes/:id/audio', (req, res) => {
    const fileInfo = getVoiceNoteAudioFile(req.params.id);
    if (!fileInfo) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    res.setHeader('Content-Type', fileInfo.mimeType);
    fs.createReadStream(fileInfo.filePath).pipe(res);
  });

  app.post('/api/voice-notes/:id/analyze', async (req, res) => {
    try {
      const note = getVoiceNote(req.params.id);
      const fileInfo = getVoiceNoteAudioFile(req.params.id);
      if (!note || !fileInfo) {
        res.status(404).json({ error: 'Voice note not found.' });
        return;
      }

      const audioBuffer = fs.readFileSync(fileInfo.filePath);
      const base64Audio = audioBuffer.toString('base64');

      const transcript = await transcribeAudioBase64(base64Audio, fileInfo.mimeType);
      const store = readStore();
      const ai = getGeminiClient();
      const systemInstruction = buildFrancaSystemInstruction({
        userName: store.profile.name,
        tone: store.profile.preferredTone,
        mode: 'voice-note',
      });

      const analysisPrompt = transcript
        ? `The user recorded a voice note titled "${note.title}" (${note.durationSec}s). Here is the transcript:\n\n"${transcript}"\n\nRespond as Franca: offer a warm, helpful reaction, summarize the key points or action items clearly, and suggest a thoughtful next step.`
        : `The user recorded a ${note.durationSec}-second voice note titled "${note.title}", but no clear speech was detected. Gently let them know and invite them to try recording again or typing their thoughts.`;

      const aiResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: analysisPrompt,
        config: { systemInstruction },
      });

      const aiAnalysis =
        aiResp.text?.trim() || 'I listened to your voice note and saved the transcript for you!';

      const updatedNote = updateVoiceNoteAnalysis(note.id, transcript, aiAnalysis);
      res.json(updatedNote);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.delete('/api/voice-notes/:id', (req, res) => {
    const removed = deleteVoiceNote(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Voice note not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Vite dev middleware vs static production serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  // Real-time Gemini Live API WebSocket bridge
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/live' });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url || '/ws/live', `http://localhost:${PORT}`);
    const store = readStore();
    const voiceName = (url.searchParams.get('voice') as FrancaVoiceName) || store.settings.voiceName || 'Kore';
    const tone = (url.searchParams.get('tone') as FrancaTone) || store.profile.preferredTone || 'warm';
    const userName = url.searchParams.get('userName') || store.profile.name;

    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;
    let isClosed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const ai = getGeminiClient();
      const systemInstruction = buildFrancaSystemInstruction({
        userName,
        tone,
        mode: 'voice',
      });

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            safeSend({ type: 'ready' });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend({ type: 'inputTranscript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend({ type: 'outputTranscript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              safeSend({ type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const formatted = formatGeminiError(err);
            safeSend({ type: 'error', message: formatted.message });
          },
          onclose: () => {
            if (!isClosed) {
              safeSend({ type: 'closed' });
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      safeSend({ type: 'error', message: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FRANCA — OUR AI BESTIE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
