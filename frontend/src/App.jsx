import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

const initialMessages = [
  {
    id: "welcome",
    role: "assistant",
    content:
      "Bienvenue dans **ZackGPT Ultra**. Pose-moi ta question ou active le micro pour parler."
  }
];

const supportsSpeechRecognition =
  typeof window !== "undefined" &&
  (window.SpeechRecognition || window.webkitSpeechRecognition);

const speechSynthesisSupported =
  typeof window !== "undefined" && "speechSynthesis" in window;

const createId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const CodeBlock = ({ inline, className, children }) => {
  const [copied, setCopied] = useState(false);
  const text = String(children).replace(/\n$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch (error) {
      console.error("Copy failed", error);
    }
  };

  if (inline) {
    return <code className={className}>{children}</code>;
  }

  return (
    <div className="relative">
      <button
        onClick={handleCopy}
        className="absolute right-3 top-3 rounded-full bg-white/10 px-3 py-1 text-xs text-white hover:bg-white/20 transition"
      >
        {copied ? "Copié" : "Copier"}
      </button>
      <pre className={className}>
        <code>{text}</code>
      </pre>
    </div>
  );
};

const MessageBubble = ({ message, onSpeak, speakingId }) => {
  const isAssistant = message.role === "assistant";
  return (
    <div className={`flex ${isAssistant ? "justify-start" : "justify-end"}`}>
      <div
        className={`message-bubble group max-w-[80%] rounded-2xl px-4 py-3 text-sm md:text-base shadow-lg transition hover:shadow-glow ${
          isAssistant
            ? "bg-ultra-panel text-white"
            : "bg-ultra-accent text-white"
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`h-9 w-9 flex-shrink-0 rounded-full border border-white/10 flex items-center justify-center text-sm ${
              isAssistant ? "bg-white/5" : "bg-black/20"
            }`}
          >
            {isAssistant ? "🤖" : "🧑"}
          </div>
          <div className="flex-1">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{
                code: CodeBlock
              }}
            >
              {message.content}
            </ReactMarkdown>
            {isAssistant && (
              <div className="mt-3 flex items-center gap-2 text-xs text-white/70">
                <button
                  onClick={() => onSpeak(message)}
                  className="rounded-full border border-white/10 px-3 py-1 hover:border-white/30 hover:text-white transition"
                >
                  {speakingId === message.id ? "⏸️ Lecture" : "🔊 Lire"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default function App() {
  const [messages, setMessages] = useState(initialMessages);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState("normal");
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [voices, setVoices] = useState([]);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [speakingId, setSpeakingId] = useState(null);

  const bottomRef = useRef(null);
  const recognitionRef = useRef(null);
  const conversationId = useMemo(() => createId(), []);

  useEffect(() => {
    if (!speechSynthesisSupported) return;
    const handleVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
      if (!selectedVoice && available.length) {
        const frVoice = available.find((voice) => voice.lang.startsWith("fr"));
        setSelectedVoice(frVoice?.name || available[0].name);
      }
    };
    handleVoices();
    window.speechSynthesis.onvoiceschanged = handleVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [selectedVoice]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  useEffect(() => {
    if (!supportsSpeechRecognition) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    recognition.lang = "fr-FR";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setInput(transcript);
      setIsListening(false);
      setTimeout(() => sendMessage(transcript), 100);
    };
    recognition.onerror = () => {
      setIsListening(false);
      setError("La reconnaissance vocale a échoué.");
    };
    recognition.onend = () => {
      setIsListening(false);
    };
    recognitionRef.current = recognition;
  }, []);

  const addSystemMessage = (content) => {
    setMessages((prev) => [...prev, { id: createId(), role: "assistant", content }]);
  };

  const handleSlashCommand = (value) => {
    const [command, arg] = value.trim().split(/\s+/);
    if (command === "/clear") {
      setMessages([]);
      setError("");
      return true;
    }
    if (command === "/mode") {
      if (arg === "normal" || arg === "ultra") {
        setMode(arg);
        addSystemMessage(`Mode réglé sur **${arg}**.`);
      } else {
        addSystemMessage("Utilise: /mode normal ou /mode ultra");
      }
      return true;
    }
    if (command === "/memory") {
      if (arg === "on" || arg === "off") {
        const enabled = arg === "on";
        setMemoryEnabled(enabled);
        addSystemMessage(`Mémoire locale ${enabled ? "activée" : "désactivée"}.`);
      } else {
        addSystemMessage("Utilise: /memory on ou /memory off");
      }
      return true;
    }
    return false;
  };

  const sendMessage = async (value) => {
    const content = value.trim();
    if (!content || isStreaming) return;
    if (content.startsWith("/")) {
      handleSlashCommand(content);
      setInput("");
      return;
    }

    const newMessage = {
      id: createId(),
      role: "user",
      content
    };

    const assistantMessage = {
      id: createId(),
      role: "assistant",
      content: ""
    };

    setMessages((prev) => [...prev, newMessage, assistantMessage]);
    setInput("");
    setError("");
    setIsStreaming(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...messages, newMessage],
          mode,
          memoryEnabled,
          conversationId
        })
      });

      if (!response.ok || !response.body) {
        const errorBody = await response.json().catch(() => ({}));
        throw new Error(errorBody.error || "Erreur réseau.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;

      while (!done) {
        const result = await reader.read();
        done = result.done;
        buffer += decoder.decode(result.value || new Uint8Array(), {
          stream: !done
        });

        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const data = line.replace("data:", "").trim();
          if (data === "[DONE]") {
            done = true;
            break;
          }
          try {
            const payload = JSON.parse(data);
            if (payload.type === "delta") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessage.id
                    ? { ...msg, content: msg.content + payload.delta }
                    : msg
                )
              );
            }
            if (payload.type === "error") {
              setError(payload.message);
            }
          } catch (parseError) {
            console.error("Stream parse error", parseError);
          }
        }
      }
    } catch (err) {
      setError(err.message || "Une erreur est survenue.");
    } finally {
      setIsStreaming(false);
    }
  };

  const handleSpeak = (message) => {
    if (!speechSynthesisSupported) return;
    if (speakingId === message.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.content);
    const voice = voices.find((v) => v.name === selectedVoice);
    if (voice) utterance.voice = voice;
    utterance.onend = () => setSpeakingId(null);
    setSpeakingId(message.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    sendMessage(input);
  };

  const toggleListening = () => {
    if (!supportsSpeechRecognition) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    setError("");
    setIsListening(true);
    recognitionRef.current?.start();
  };

  return (
    <div className="min-h-screen bg-ultra-bg text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">ZackGPT Ultra</h1>
            <p className="text-ultra-muted">
              Assistant intelligent avec voix, streaming et mode expert.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-2">
              <span className="text-xs uppercase text-white/60">Mode</span>
              <button
                onClick={() => setMode("normal")}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  mode === "normal"
                    ? "bg-white text-black"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Normal
              </button>
              <button
                onClick={() => setMode("ultra")}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  mode === "ultra"
                    ? "bg-ultra-accent text-white"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Expert / Ultra
              </button>
            </div>
            <button
              onClick={() => setMemoryEnabled((prev) => !prev)}
              className={`rounded-full border px-4 py-2 text-xs transition ${
                memoryEnabled
                  ? "border-ultra-accent bg-ultra-accent/20"
                  : "border-white/10 hover:border-white/40"
              }`}
            >
              Mémoire {memoryEnabled ? "ON" : "OFF"}
            </button>
            {speechSynthesisSupported && (
              <select
                value={selectedVoice}
                onChange={(event) => setSelectedVoice(event.target.value)}
                className="rounded-full bg-white/5 px-3 py-2 text-xs"
              >
                {voices.map((voice) => (
                  <option key={voice.name} value={voice.name}>
                    {voice.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>

        <main className="flex-1 space-y-4 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-[#111520] via-[#101422] to-[#0b0d12] p-6 shadow-xl">
          <div className="h-full max-h-[70vh] space-y-4 overflow-y-auto pr-2">
            {messages.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/20 px-6 py-8 text-center text-ultra-muted">
                Tape ton message ou utilise le micro pour démarrer.
              </div>
            )}
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                onSpeak={handleSpeak}
                speakingId={speakingId}
              />
            ))}
            {isStreaming && (
              <div className="flex items-center gap-2 text-ultra-muted">
                <div className="h-2 w-2 animate-pulse rounded-full bg-ultra-accent"></div>
                ZackGPT Ultra est en train d'écrire...
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </main>

        <footer className="mt-6">
          {error && (
            <div className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-100">
              {error}
            </div>
          )}
          <form
            onSubmit={handleSubmit}
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-ultra-panel/80 px-4 py-4 shadow-xl"
          >
            <button
              type="button"
              onClick={toggleListening}
              disabled={!supportsSpeechRecognition}
              className={`rounded-full border px-4 py-2 text-sm transition ${
                supportsSpeechRecognition
                  ? isListening
                    ? "border-ultra-accent bg-ultra-accent/30"
                    : "border-white/20 hover:border-white/40"
                  : "border-white/10 text-white/30"
              }`}
              title={
                supportsSpeechRecognition
                  ? "Micro"
                  : "Micro non supporté"
              }
            >
              {supportsSpeechRecognition ? (isListening ? "🎙️ Écoute" : "🎙️ Micro") : "🎙️"}
            </button>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Écris un message ou une commande /mode /memory /clear"
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-white/40"
            />
            <button
              type="submit"
              disabled={!input.trim() || isStreaming}
              className="rounded-full bg-ultra-accent px-5 py-2 text-sm font-medium text-white shadow-glow transition hover:scale-[1.02] disabled:opacity-40"
            >
              Envoyer
            </button>
          </form>
          {!supportsSpeechRecognition && (
            <p className="mt-2 text-xs text-ultra-muted">
              Micro non supporté sur ce navigateur.
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}
