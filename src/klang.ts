// What the page knows about transcription. No key here and none anywhere in the app: the page
// sends the file to Shipholm's own speech to text (POST api.shipholm.com/transcribe, skill
// shipholm-transcribe), which knows the app by the page's address. The dev server answers that
// address itself (vite.config.ts), since Shipholm only answers a published app's own pages.

export const MODEL = "pianissimo-sv";
export const MAX_BYTES = 15 * 1024 * 1024;
export const STT = import.meta.env?.DEV ? "/dev/transcribe" : "https://api.shipholm.com/transcribe";
export const STATUS = "/.shipholm/proxy/status"; // -> GET <speech service>/v1/models (open, no key)

export function isMediaType(type: string): boolean {
  const t = type.toLowerCase();
  return t.startsWith("audio/") || t.startsWith("video/");
}

/** What is wrong with the file, or null. Checked here for the visitor's sake; the size is also
 * held by the proxy (max_body_mb) and the rest by the service itself. */
export function fileProblem(file: { size: number; type: string } | null): string | null {
  if (!file || file.size === 0) return "Ingen ljudfil bifogad.";
  if (file.size > MAX_BYTES) return "Ljudfilen är för stor (max 15 MB).";
  if (!isMediaType(file.type)) return "Endast ljud- eller videofiler stöds.";
  return null;
}

/** The message for an answer that is not ok. `reason` is Shipholm's own ({error, reason}). */
export function errorMessage(status: number, body: { reason?: string } | null): string {
  switch (body?.reason) {
    case "visitor":
      return "Du har nått dagens gräns för transkriberingar. Försök igen i morgon.";
    case "app":
      return "Tjänsten har nått dagens gräns. Försök igen i morgon.";
    case "size":
      return "Ljudfilen är för stor (max 15 MB).";
    case "busy":
      return "Många transkriberar just nu. Försök igen om en liten stund.";
    case "unheard":
      return "Ljudfilen gick inte att läsa. Prova ett annat format.";
    case "service":
      return "Kunde inte nå Klang-servern.";
    case "off":
      return "Transkriberingen är avstängd för den här appen.";
  }
  if (status === 429) return "För många förfrågningar just nu. Försök igen om en stund.";
  if (status === 413) return "Ljudfilen är för stor (max 15 MB).";
  if (status === 415) return "Endast ljud- eller videofiler stöds.";
  if (status === 403) return "Transkriberingen fungerar bara från appens egen adress.";
  return `Klang-servern svarade ${status}.`;
}

export type Transcript = { text: string; processing_s: number | null };

export const BUSY_TRIES = 4;

export async function transcribe(
  file: File,
  fetcher: typeof fetch = fetch,
  busyWait = 3000,
): Promise<Transcript> {
  const problem = fileProblem(file);
  if (problem) throw new Error(problem);
  const form = new FormData();
  // OpenAI's names: Shipholm reads `file` and ignores `model` (it decides the model itself),
  // and the dev server's stand-in passes both to the speech service as they are
  form.append("file", file, file.name || "audio.webm");
  form.append("model", MODEL);
  // "busy" means only so many megabytes are handled at a time: wait a little and ask again
  let res: Response;
  let data: { text?: string; processing_s?: number; reason?: string } | null;
  for (let tries = 1; ; tries++) {
    try {
      res = await fetcher(STT, { method: "POST", body: form });
    } catch {
      throw new Error("Nätverksfel — kunde inte nå servern.");
    }
    data = await res.json().catch(() => null);
    if (res.status !== 503 || data?.reason !== "busy" || tries >= BUSY_TRIES) break;
    await new Promise((done) => setTimeout(done, busyWait));
  }
  if (!res.ok) throw new Error(errorMessage(res.status, data));
  return {
    text: data?.text ?? "",
    processing_s: typeof data?.processing_s === "number" ? data.processing_s : null,
  };
}

/** Is the service there and does it have the model? `ms` is how long the answer took from here. */
export async function checkStatus(
  fetcher: typeof fetch = fetch,
): Promise<{ online: boolean; ms: number }> {
  const started = Date.now();
  try {
    const res = await fetcher(STATUS, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const ms = Date.now() - started;
    if (!res.ok) return { online: false, ms };
    const data = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    return { online: !!data?.data?.some((m) => m.id === MODEL), ms };
  } catch {
    return { online: false, ms: Date.now() - started };
  }
}
