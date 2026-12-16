import { useEffect, useRef, useState } from "react";
import { checkStatus, transcribe as sendForTranscription } from "./klang";

type Status = "idle" | "recording" | "ready" | "transcribing" | "done" | "error";

function formatTime(s: number) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function pickMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) return c;
  }
  return "";
}

export function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>("");
  const [seconds, setSeconds] = useState(0);
  const [copied, setCopied] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [server, setServer] = useState<"checking" | "online" | "offline">("checking");
  const [latency, setLatency] = useState<number | null>(null);

  // Pollar Klang-servern var 20:e sekund (och när fliken blir aktiv igen).
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      const d = await checkStatus();
      if (cancelled) return;
      setServer(d.online ? "online" : "offline");
      setLatency(d.online ? d.ms : null);
    };
    check();
    const id = setInterval(check, 20000);
    const onVis = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setAudio = (file: File, label: string) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioFile(file);
    setAudioUrl(URL.createObjectURL(file));
    setSourceLabel(label);
    setTranscript("");
    setCopied(false);
    setStatus("ready");
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = recorder.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunksRef.current, { type });
        setAudio(new File([blob], `inspelning.${ext}`, { type }), "Mikrofoninspelning");
      };
      recorder.start();
      setSeconds(0);
      setStatus("recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      setError("Kunde inte komma åt mikrofonen. Kontrollera behörigheten.");
      setStatus("error");
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    recorderRef.current?.stop();
  };

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setAudio(f, f.name);
    e.target.value = "";
  };

  const transcribe = async () => {
    if (!audioFile) return;
    setStatus("transcribing");
    setError(null);
    setCopied(false);
    try {
      const data = await sendForTranscription(audioFile);
      setTranscript(data.text);
      setStatus("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transkriberingen misslyckades.");
      setStatus("error");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Kunde inte kopiera — markera texten manuellt.");
    }
  };

  const reset = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioFile(null);
    setAudioUrl(null);
    setTranscript("");
    setError(null);
    setCopied(false);
    setStatus("idle");
  };

  const busy = status === "transcribing";
  const recording = status === "recording";

  return (
    <div className="flex min-h-dvh flex-col px-4 pt-4 pb-6">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
        {/* Header — compact */}
        <header className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl leading-none text-signal text-glow-signal">KLANG</h1>
            <p className="mt-1 truncate font-mono text-[11px] text-olive-foreground/90">
              Det magiska sker i ett garage nära dig!
            </p>
          </div>
          <div
            className={`flex shrink-0 items-center gap-2 text-[10px] tracking-widest uppercase ${
              !recording && !busy && server === "offline" ? "text-destructive" : "text-muted-foreground"
            }`}
            title={latency != null ? `Svarstid ${latency} ms` : undefined}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                recording
                  ? "bg-destructive animate-blink"
                  : busy
                    ? "bg-signal animate-blink"
                    : server === "online"
                      ? "bg-olive-foreground"
                      : server === "offline"
                        ? "bg-destructive"
                        : "bg-muted-foreground animate-blink"
              }`}
            />
            {recording
              ? "REC"
              : busy
                ? "…"
                : server === "online"
                  ? `REDO${latency != null ? ` · ${latency}ms` : ""}`
                  : server === "offline"
                    ? "OFFLINE"
                    : "SÖKER…"}
          </div>
        </header>

        {/* Input */}
        <section className="panel corner-marks p-4">
          <div className="grid grid-cols-2 gap-3">
            {!recording ? (
              <button
                onClick={startRecording}
                disabled={busy}
                className="border border-destructive bg-destructive/10 py-5 text-sm font-bold tracking-widest text-destructive uppercase active:bg-destructive/25 disabled:opacity-40"
              >
                ● Spela in
              </button>
            ) : (
              <button
                onClick={stopRecording}
                className="animate-pulse-rec border border-destructive bg-destructive py-5 text-sm font-bold tracking-widest text-destructive-foreground uppercase"
              >
                ■ {formatTime(seconds)}
              </button>
            )}

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || recording}
              className="border border-border bg-secondary py-5 text-sm font-bold tracking-widest text-secondary-foreground uppercase active:bg-accent disabled:opacity-40"
            >
              ↑ Fil
            </button>
            <input ref={fileInputRef} type="file" accept="audio/*" className="hidden" onChange={onFilePicked} />
          </div>

          {audioFile && (
            <div className="mt-3 border border-border bg-background/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-muted-foreground">{sourceLabel}</span>
                <button
                  onClick={reset}
                  disabled={busy}
                  className="shrink-0 px-1 py-0.5 text-[11px] tracking-widest text-muted-foreground uppercase active:text-destructive"
                >
                  ✕
                </button>
              </div>
              {audioUrl && <audio controls src={audioUrl} className="h-9 w-full" />}
            </div>
          )}

          <button
            onClick={transcribe}
            disabled={!audioFile || busy || recording}
            className="mt-3 w-full border border-signal bg-signal py-5 text-base font-bold tracking-[0.2em] text-signal-foreground uppercase active:opacity-80 disabled:opacity-30"
          >
            {busy ? "Transkriberar…" : "▶ Transkribera"}
          </button>

          {error && (
            <p className="mt-3 border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </section>

        {/* Output */}
        <section className="panel mt-4 flex-1 p-4">
          {status === "done" ? (
            <>
              <div className="max-h-72 overflow-y-auto border border-border bg-background/60 p-3">
                <p className="text-base leading-relaxed whitespace-pre-wrap text-foreground">
                  {transcript || "(Ingen text upptäcktes.)"}
                </p>
              </div>
              <button
                onClick={copy}
                className="mt-3 w-full border border-olive bg-olive py-5 text-base font-bold tracking-[0.2em] text-olive-foreground uppercase active:opacity-80"
              >
                {copied ? "✓ Kopierat!" : "⧉ Kopiera"}
              </button>
            </>
          ) : (
            <div className="border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              {busy ? "Bearbetar…" : "Transkriptet visas här."}
            </div>
          )}
        </section>

        <footer className="mt-4 text-center text-[10px] tracking-widest text-muted-foreground uppercase">
          Inget sparas
        </footer>
      </div>
    </div>
  );
}
