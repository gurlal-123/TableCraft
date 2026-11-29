import React, { useEffect, useState } from 'react';
import { Bot, Cpu, Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { NavTab } from '../types';

interface AiMessage {
  role: 'user' | 'assistant';
  text: string;
  engine?: string;
  suggestedAction?: { label: string; route: string };
}

interface AiStatus {
  ollamaConnected: boolean;
  ollamaUrl: string;
  selectedModel: string;
  availableModels: string[];
  mode: 'ollama' | 'local-engine';
}

interface LocalAiViewProps {
  branchId: number;
  onNavigate: (tab: NavTab) => void;
}

const SAMPLE_PROMPTS = [
  "Show today's profits",
  'Create Diwali promotion campaign',
  "Predict next week's inventory",
  'Generate customer re-engagement messages',
  'Analyze declining sales',
  'Create monthly report',
  'Suggest menu improvements',
  'Generate invoice for latest order',
];

export const LocalAiView: React.FC<LocalAiViewProps> = ({ branchId, onNavigate }) => {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: 'assistant',
      text: 'Hello! I run 100% locally on your device using your live SQLite restaurant database (plus local Ollama models like Phi-3 Mini, Gemma, or TinyLlama when running). Ask me about profits, inventory forecasts, campaigns, or reports.',
      engine: 'Local Assistant Ready',
    },
  ]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);

  useEffect(() => {
    apiFetch<AiStatus>('/api/ai/status').then(setStatus).catch(() => {});
  }, []);

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/•/g, ''));
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const sendPrompt = async (promptText: string) => {
    const q = promptText.trim();
    if (!q || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const res = await apiFetch<{ reply: string; engine: string; suggestedAction?: { label: string; route: string } }>('/api/ai/chat', {
        method: 'POST',
        body: { prompt: q, branchId },
      });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res.reply, engine: res.engine, suggestedAction: res.suggestedAction },
      ]);
      speakText(res.reply);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: err instanceof Error ? err.message : 'Unable to query local AI' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: 'Voice recognition is not supported in this browser. Type your command below or use Chrome/Edge.' },
      ]);
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
      onend: () => void;
      start: () => void;
    };
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setListening(false);
      sendPrompt(transcript);
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Local Offline AI Assistant</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Zero-cost local operations intelligence via Ollama (Phi-3 Mini / Gemma / TinyLlama) and SQLite analytics.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono">
            <Cpu className="w-3.5 h-3.5 text-teal-600" />
            <span>
              {status?.ollamaConnected
                ? `Ollama Connected (${status.selectedModel})`
                : 'Built-In SQLite AI Engine (Offline)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSpeakReplies(!speakReplies)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-medium cursor-pointer"
          >
            {speakReplies ? <Volume2 className="w-3.5 h-3.5 text-teal-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            Voice Replies
          </button>
        </div>
      </div>

      {/* Quick Prompt Chips */}
      <div className="flex flex-wrap gap-2">
        {SAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => sendPrompt(p)}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-600 text-xs font-medium transition-colors cursor-pointer"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Chat Transcript */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col h-[500px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-2xl rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                }`}
              >
                {m.role === 'assistant' && m.engine && (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-teal-700 dark:text-teal-400 mb-1">
                    <Bot className="w-3.5 h-3.5" />
                    {m.engine}
                  </div>
                )}
                <div>{m.text}</div>
                {m.suggestedAction && (
                  <button
                    onClick={() => onNavigate(m.suggestedAction!.route as NavTab)}
                    className="mt-2.5 inline-flex items-center px-3 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:opacity-90 cursor-pointer"
                  >
                    {m.suggestedAction.label} →
                  </button>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="text-xs text-slate-500 font-mono">Analyzing local SQLite records...</div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            title="Voice Command"
            className={`p-2.5 rounded-lg border transition-colors cursor-pointer ${
              listening
                ? 'bg-red-600 text-white border-red-600'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about today's profits, inventory forecast, campaigns, or monthly report..."
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
};
