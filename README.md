# Aven

[Try Shared Plan on GitHub Pages](https://jcodes101.github.io/Aven_LifePlanner_GPT/) · [Recorded local demo](#recorded-local-demo) · [Portable setup](ml/PORTABLE.md) · [Training results](ml/RESULTS.md) · [Stage 1 checks](docs/STAGE1.md)

Aven helps compare commitments, free time and savings. The browser computes plan totals. The portable app adds offline chat in General, Financiality, Life Planning and Wellness. Each mode selects one of four fine-tuned LoRA adapters on the same frozen Qwen3-0.6B base. Adapter training and evaluation are ongoing.

## Browser chat and Shared Plan

Open the [browser app](https://jcodes101.github.io/Aven_LifePlanner_GPT/) without signing in. The sample week leaves 210 minutes after a 90-minute study session. Try a two-hour shift paying $15 per hour. You have 90 minutes left and need another $20 to meet the savings goal. The four-hour option reaches the goal but runs 30 minutes over budget.

- Edit a task, set its duration and net amount, or add a prerequisite. Enter money in cents and expenses as negative amounts. Blank amounts are unknown.
- Apply a shift, undo the change, export the plan as JSON or clear it to start fresh.
- Changes stay in this browser. They do not sync between devices. Use fictional information on a shared computer.

Choose **Load on-device AI** to download [Qwen3-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/tree/23749fefcc72300e3a2ad315e1317431b06b590a) from Hugging Face and four public Aven adapters from Pages. The first load transfers about 650 MB. Browser storage limits and eviction may require another download. The planner works without loading AI.

When the API URL is empty, the production build runs inference in a WebAssembly worker on the CPU using [wllama](https://github.com/ngxson/wllama). Use a recent desktop browser with sufficient memory. Chat messages remain in memory in the tab. Switching modes or refreshing clears them. Each reply uses the previous exchange and the new message. The browser does not pass planner entries to chat or run the Python Stage 1 checks. Experimental answers can be irrelevant or incorrect.

### Browser model provenance

Only the four Dec 29 inference adapters are released as GGUF. The archive, original training files, evaluation data and checkpoints remain private. The files in public/models contain the original float32 LoRA matrices for the query and value projections of layers 22–27, rank 8 and alpha 16. To reproduce with Python, numpy and gguf 0.19.0, run `python ml/browser_export.py PATH_TO_INSTALLED_ADAPTERS` against the installed portable adapters. The exporter checks the release hashes before conversion. The base model is separate and uses the [Qwen Apache 2.0 license](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/blob/23749fefcc72300e3a2ad315e1317431b06b590a/LICENSE).

Training sources include Stack Exchange contributors (revision-specific CC BY-SA), Databricks Dolly (CC BY-SA 3.0), OpenAssistant (Apache 2.0) and OpenAI grade-school math (MIT). See [initial training sources](ml/TRAINING.md#sources-and-transformations) and [specialist sources](ml/SPECIALISTS.md#sources-and-limits) for attribution, transformations and limitations.

## Recorded local demo

The recording is pending. To follow the same steps with a portable installation, open [Aven locally](http://127.0.0.1:5174/) and use a fictional profile.

1. In Financiality, compare $15 for five pens with $16 for eight. Check the app's unit prices separately from the model explanation.
2. In Life Planning, ask for a 45-minute study plan. Change the limit to 15 minutes in the same chat and check the total.
3. Open **Shared plan** and **Model information** to see the last adapter. Use the [Stage 1 guide](docs/STAGE1.md) to compare the same prompt with verification off and on.

To publish a recording, add a public, reviewed clip as `public/demo.mp4` or set `DEMO_VIDEO_URL` in `src/config/runtime.ts` to its hosted URL. Replace this paragraph and the pending notice with a link to the published video. The next build points the preview button directly to it.

## Local setup

Start from `main`. The [dec30 branch](https://github.com/jcodes101/Aven_LifePlanner_GPT/tree/dec30) preserves the December 30 study snapshot at [`4c7daee`](https://github.com/jcodes101/Aven_LifePlanner_GPT/commit/4c7daeed1a2ce3a4f1b034b79cac948047e22e05).

```bash
git clone --branch main https://github.com/jcodes101/Aven_LifePlanner_GPT.git
cd Aven_LifePlanner_GPT
npm ci
```

### Portable chat on Windows

Use Node.js 22.12 or later in the 22.x line, Python 3.11 and the private adapter archive supplied separately by the team. Keep the archive outside the checkout. First setup downloads the pinned base model and dependencies. Later sessions can run offline.

```powershell
.\Setup-Aven.cmd --archive "..\Aven-Adapters-Dec29-v1.zip"
node local.mjs --portable
```

Open [the local app](http://127.0.0.1:5174/). The Node API listens on loopback port 8788 and the authenticated Python worker on port 18796. Do not expose those ports. Settings, Recent Chats and Shared Plan use browser storage. Sign-in is simulated. See [portable setup and model checks](ml/PORTABLE.md) for details.

The [training report](ml/RESULTS.md) measures reference-token loss. The [Stage 1 comparison](docs/STAGE1.md) holds the adapters fixed and changes application checks, calculations and retry behavior. These are separate evaluations.

### Develop and test

```bash
npm run dev
npm test
npm run build
npm run preview
```

Development uses Vite's local API proxy. For a browser-only preview, build with an empty `VITE_AVEN_API_URL` and run `npm run preview`. To use an optional hosted provider, see [server configuration](docs/LIFE_PLANNING_AI_AND_RECENT_CHATS.md#local-development). Keep keys on the server.

## Deployment

[Deploy to GitHub Pages](.github/workflows/deploy.yml) runs on pushes to `main` and manual dispatch. It installs locked dependencies, runs `npm run build` and publishes only `dist`. In Actions, Vite uses `/Aven_LifePlanner_GPT/` as its base. Keep the repository variable `VITE_AVEN_API_URL` empty for the browser demo. A configured public API URL enables the chat interface instead. Never put credentials in a Vite variable or in `public/`.

## License

This project does not include an open-source license.
