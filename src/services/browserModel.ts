import { specialists } from "../config/specialists"
import { Wllama, LogLevel } from "@wllama/wllama"
import wasm from "@wllama/wllama/esm/wasm/wllama.wasm?url"

const base = "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf"


async function download(url: string, size: number, signal: AbortSignal, progress?: (percent: number) => void) {
  const cache = await window.caches?.open("aven-qwen-v2").catch(() => null)
  // Chrome can reject one large cache entry. Store bounded pieces and only
  // reuse a complete set from the same immutable release.
  const chunkSize = 16 * 1024 * 1024
  const key = (offset: number) => url + (url.includes("?") ? "&" : "?") + "part=" + offset
  if (cache) {
    const pieces: Blob[] = []
    for (let offset = 0; offset < size; offset += chunkSize) {
      signal.throwIfAborted()
      const hit = await cache.match(key(offset)).catch(() => undefined)
      const piece = await hit?.blob().catch(() => undefined)
      if (!piece || piece.size !== Math.min(chunkSize, size - offset)) break
      pieces.push(piece)
    }
    if (pieces.length === Math.ceil(size / chunkSize)) return new Blob(pieces)
  }
  const response = await fetch(url, { signal, credentials: "omit" })
  if (!response.ok || !response.body) throw Error("Download failed")
  const reader = response.body.getReader()
  const parts: BlobPart[] = []
  let bytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    bytes += value.length
    progress?.(Math.floor(100 * bytes / size))
  }
  if (bytes !== size) throw Error("Incomplete model")
  const file = new Blob(parts)
  if (cache) {
    for (let offset = 0; offset < size; offset += chunkSize) {
      signal.throwIfAborted()
      try {
        await cache.put(key(offset), new Response(file.slice(offset, offset + chunkSize)))
      } catch {
        break // Storage is optional. The downloaded model can still run.
      }
    }
  }
  return file
}

export async function start(signal: AbortSignal, status: (text: string) => void) {
  const adapters = await Promise.all(specialists.map(async ({ file: name }) => ({
    blob: await download(new URL(import.meta.env.BASE_URL + "models/aven-" + name + ".gguf?v=dec29", location.origin).href, 984896, signal),
    scale: 0,
  })))
  const model = await download(base, 639446688, signal, percent => status("Downloading Qwen " + percent + "%"))
  status("Starting AvenÃ¢â‚¬Â¦")
  const engine = new Wllama({ default: wasm })
  try {
    signal.throwIfAborted()
    await engine.loadModel([model], {
      log_level: LogLevel.WARN, n_ctx: 2048, n_threads: 1, n_gpu_layers: 0, reasoning: false,
      lora_adapters: adapters, lora_init_without_apply: true,
    })
    signal.throwIfAborted()
    return engine
  } catch (error) {
    await engine.exit().catch(() => {})
    throw error
  }
}
