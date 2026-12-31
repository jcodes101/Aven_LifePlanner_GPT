import { BrowserChat } from "./BrowserChat"
import { PiArrowUpRight, PiFlowerLotus, PiPlayCircle } from "react-icons/pi"
import { demoVideoUrl } from "../config/runtime"
import { SharedPlan } from "./chat/SharedPlan"
import "./StaticPreview.css"

const walkthrough = "https://github.com/jcodes101/Aven_LifePlanner_GPT#recorded-local-demo"

export function StaticPreview() {
  return (
    <main className="preview">
      <header className="preview-header">
        <span><PiFlowerLotus size={32} aria-hidden /> Aven</span>
        <span>On-device AI</span>
      </header>
      <BrowserChat />
      <aside aria-label="About this preview">
        <p>Shared Plan runs and saves changes in this browser. For the Python version with four
          fine-tuned Qwen3-0.6B LoRA adapters and Stage 1, run <code>node local.mjs --portable</code> after setup.</p>
        <a href={demoVideoUrl || walkthrough} target="_blank" rel="noopener noreferrer">
          {demoVideoUrl ? <><PiPlayCircle aria-hidden /> Watch local demo</> : <>Local walkthrough &amp; setup <PiArrowUpRight aria-hidden /></>}
        </a>
      </aside>
      <h1>Shared Plan</h1>
      <p>Compare a work shift with your study time, or clear the plan to start fresh. Use fictional details on shared devices.</p>
      <SharedPlan preview user="" source="Browser demo" goals={[]} model="" />
    </main>
  )
}
