import { describe, expect, it } from "vitest";
import { MAX_BYTES, MODEL, STATUS, STT, checkStatus, errorMessage, fileProblem, transcribe } from "./klang";

const audio = (size = 10, type = "audio/webm") => new File([new Uint8Array(size)], "a.webm", { type });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("the file", () => {
  it("must be there, be media and fit", () => {
    expect(fileProblem(null)).toMatch(/Ingen ljudfil/);
    expect(fileProblem({ size: 0, type: "audio/webm" })).toMatch(/Ingen ljudfil/);
    expect(fileProblem({ size: MAX_BYTES + 1, type: "audio/webm" })).toMatch(/för stor/);
    expect(fileProblem({ size: 10, type: "application/pdf" })).toMatch(/ljud- eller video/);
    expect(fileProblem({ size: 10, type: "video/mp4" })).toBeNull();
  });
});

describe("transcribe", () => {
  it("sends the file to Shipholm and gives the text", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const got = await transcribe(audio(), (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return json({ text: "hej", processing_s: 0.4 });
    }) as typeof fetch);
    expect(got).toEqual({ text: "hej", processing_s: 0.4 });
    expect(seen!.url).toBe(STT);
    const form = seen!.init.body as FormData;
    expect(form.get("model")).toBe(MODEL);
    expect((form.get("file") as File).name).toBe("a.webm");
    expect(JSON.stringify(seen!.init.headers ?? {})).not.toMatch(/authorization/i); // no key in the page
  });

  it("says in Swedish what Shipholm or the service refused", async () => {
    const failing = (body: unknown, status: number) => (async () => json(body, status)) as typeof fetch;
    await expect(transcribe(audio(), failing({ error: "x", reason: "visitor" }, 429))).rejects.toThrow(/dagens gräns/);
    await expect(transcribe(audio(), failing({ error: "x", reason: "service" }, 503))).rejects.toThrow(/nå Klang/);
    await expect(transcribe(audio(), failing({ error: "x", reason: "busy" }, 503), 1)).rejects.toThrow(/just nu/);
    await expect(transcribe(audio(), failing({ error: "x", reason: "app" }, 429))).rejects.toThrow(/dagens gräns/);
    await expect(transcribe(audio(), failing({ detail: "bad" }, 500))).rejects.toThrow("Klang-servern svarade 500.");
    await expect(transcribe(audio(), (async () => { throw new TypeError("net"); }) as typeof fetch)).rejects.toThrow(/Nätverksfel/);
    await expect(transcribe(audio(5, "text/plain"))).rejects.toThrow(/ljud- eller video/);
    expect(errorMessage(403, null)).toMatch(/egen adress/);
  });
});

describe("a busy moment", () => {
  it("is asked again, a few times", async () => {
    let calls = 0;
    const busyTwice = (async () =>
      ++calls < 3 ? json({ error: "x", reason: "busy" }, 503) : json({ text: "till slut" })) as typeof fetch;
    expect((await transcribe(audio(), busyTwice, 1)).text).toBe("till slut");
    expect(calls).toBe(3);
    calls = 0;
    const always = (async () => (calls++, json({ error: "x", reason: "busy" }, 503))) as typeof fetch;
    await expect(transcribe(audio(), always, 1)).rejects.toThrow(/just nu/);
    expect(calls).toBe(4);
    calls = 0;
    const down = (async () => (calls++, json({ error: "x", reason: "service" }, 503))) as typeof fetch;
    await expect(transcribe(audio(), down, 1)).rejects.toThrow(/nå Klang/);
    expect(calls).toBe(1); // only "busy" is worth asking again
  });
});

describe("the status", () => {
  it("is online when the service lists the model", async () => {
    const ok = await checkStatus((async (url: string) => {
      expect(url).toBe(STATUS);
      return json({ data: [{ id: "other" }, { id: MODEL }] });
    }) as typeof fetch);
    expect(ok.online).toBe(true);
    expect((await checkStatus((async () => json({ data: [{ id: "other" }] })) as typeof fetch)).online).toBe(false);
    expect((await checkStatus((async () => json({}, 502)) as typeof fetch)).online).toBe(false);
    expect((await checkStatus((async () => { throw new Error("down"); }) as typeof fetch)).online).toBe(false);
  });
});
