import { useEffect, useRef, useState } from "react"
import type { Wllama } from "@wllama/wllama"

import { specialists } from "../config/specialists"
type Turn = { role: "user" | "assistant", content: string }

export function BrowserChat() {
  const engine = useRef<Wllama | null>(null)
  const request = useRef<AbortController | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [mode, setMode] = useState(0)
  const [draft, setDraft] = useState("")
  const [history, setHistory] = useState<Turn[]>([])
  const [reply, setReply] = useState("")
  const [ready, setReady] = useState(false)

  useEffect(() => () => {
    request.current?.abort()
    void engine.current?.exit()
  }, [])

  async function run() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const signal = controller.signal
    setError("")
    try {
      if (!engine.current) {
        setStatus("Loading models…")
        const { start } = await import("../services/browserModel")
        engine.current = await start(signal, setStatus)
        setReady(true)
        return
      }
      const question = draft.trim()
      if (!question) return
      setStatus("Writing…")
      const turns: Turn[] = [...history, { role: "user", content: question }]
      const stream = await engine.current.createChatCompletion({
        messages: [
          { role: "system", content: specialists[mode].instruction },
          ...turns.slice(-3),
        ],
        lora: [{ id: mode, scale: 1 }],
        cache_prompt: false, chat_template_kwargs: { enable_thinking: false },
        temperature: 0, max_tokens: 160, stream: true, abortSignal: signal,
      })
      let answer = ""
      for await (const chunk of stream) {
        answer += chunk.choices[0]?.delta.content ?? ""
        setReply(answer)
      }
      signal.throwIfAborted()
      if (!answer.trim()) throw Error("Empty response")
      setHistory([...turns, { role: "assistant" as const, content: answer.trim() }].slice(-20))
      setDraft("")
    } catch {
      if (!signal.aborted) setError(engine.current
        ? "Aven could not reply. Try a shorter message or clear the chat."
        : "Could not load Aven. Check your connection and available memory, or use Shared Plan below.")
    } finally {
      request.current = null
      setReply("")
      setStatus("")
    }
  }

  return <section className="browser-chat" aria-label="On-device chat">
    <h1>Chat with Aven</h1>
    <p>{ready ? "Qwen3-0.6B runs on this device. Switching specialists clears this chat. Experimental replies can be inaccurate. Check important answers."
      : "Download about 650 MB once to chat on this device. Your browser can cache the model. Shared Plan works without the download."}</p>
    {ready && <>
      <label>Specialist <select disabled={!!status} value={mode} onChange={e => {
        setMode(Number(e.target.value))
        setHistory([])
        setError("")
      }}>{specialists.map(({ name }, id) => <option key={name} value={id}>{name}</option>)}</select></label>
      <button type="button" disabled={!!status} onClick={() => {setHistory([]); setDraft(""); setError("")}}>Clear chat</button>
      {history.map((turn, i) => <div key={i}><b>{turn.role === "user" ? "You" : specialists[mode].name}</b> {turn.content}</div>)}
      {reply && <div><b>{specialists[mode].name}</b> {reply}</div>}
      <textarea aria-label="Message Aven" placeholder="Ask Aven…" maxLength={500} disabled={!!status}
        value={draft} onChange={e => setDraft(e.target.value)} />
    </>}
    {error && <p role="alert">{error}</p>}
    {status ? <><span aria-live="polite">{status}</span><button onClick={() => request.current?.abort()}>Stop</button></>
      : <button disabled={ready && !draft.trim()} onClick={run}>{ready ? "Send" : "Load on-device AI"}</button>}
  </section>
}
