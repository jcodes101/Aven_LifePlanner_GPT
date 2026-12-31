# Run and evaluate the four December 29 adapters

This is an opt-in Windows CPU setup for the 14,000-pair release on `main` (study snapshot `dec30` at `4c7daee`). It loads a frozen Qwen3-0.6B model and selects one of four LoRA adapters per request. It does not launch training, require Gemini, read example records or restore optimizer state. The existing pilot launcher and the training workflow remain available.

## Set up a clean checkout

Use Python 3.11 with the Windows Python launcher and Node 22.9 or later with npm. Use an ordinary writable project folder. Keep the ZIP outside the web project, next to the checkout, or pass its full path. This release requires the private ZIP from the project owner. The browser uses public GGUF conversions of these four adapters with a quantized base. The Python installer still requires the original archive.

```powershell
git clone --branch main --single-branch https://github.com/jcodes101/Aven_LifePlanner_GPT.git
Set-Location Aven_LifePlanner_GPT
.\Setup-Aven.cmd --archive "..\Aven-Adapters-Dec29-v1.zip"
node local.mjs --portable
```

Visit [the portable app](http://127.0.0.1:5174/) when the terminal reports it is ready. The API and worker listen only on loopback ports 8788 and 18796. The earlier app uses 5173. The local profile is for demos. Use fictional details only. Press Ctrl+C in the launching terminal to stop a foreground session. Stop the portable session before starting another command that uses its ports.

- ZIP size is 3,949,668 bytes. Its SHA-256 is `3e49362dfa0e7f3897fe723686f363548eb2d97fb783f1438b66506e9b8b6d54`. Check with `Get-FileHash -Algorithm SHA256 -LiteralPath <path>`. The installer validates each expected member against digest and size pins in the code. Keep this ZIP private. It contains model weights and configuration only, plus a manifest and a notice.
- The first setup downloads six pinned Qwen files (about 1.51 GB in total) and any missing software dependencies. It can also copy a complete verified base with `--base-from "X:\path\to\Qwen3-0.6B"`. A matching existing base is reused. Alternatively, pass `--use-base "C:\path\to\Qwen3-0.6B"` to reuse a verified folder in place. This writes only a private path for the portable launcher, which rechecks every file at startup. Keep that folder available. To change it, repeat setup with another verified folder. The training code never consults this setting. An incomplete or changed installation is rejected. Use a fresh folder to recover without overwriting prior files.
- Setup uses the research Python environment only if all inference dependencies already match. Otherwise it creates a separate environment under `ml/private/portable-v1/venv`. It installs npm dependencies only if `node_modules` is absent, builds the server, loads all four adapters, and compares their 96 tensors to the files. Subsequent launches need no network. Run `.\Setup-Aven.cmd --offline` to repeat the installation checks using local files.
- The original research checkout can recreate this release using `.\ml\.venv\Scripts\python.exe ml\portable.py export`. Export checks the completed run identities and offline generation reports. It copies exactly four final safetensors files, replaces machine-specific base paths in the exported configs, and omits training records, sample outputs and credentials. The ZIP is written beside the checkout. Existing files must match. See [the run record](RESULTS.md) and [source and license notes](SPECIALISTS.md).

## Test installation separately from answer quality

Run the following one at a time from the project root. Each command exits when finished. CPU generation can take several minutes.

| Command | What it checks |
| --- | --- |
| `py -3.11 ml\test_portable.py -v` | Installer behavior on small file fixtures, including tampering, missing files, traversal and offline reuse. No training or generation. |
| `node local.mjs --portable --smoke` | Two real local API turns per mode. Each response must be nonempty and use the expected adapter fingerprint. Read both turns to check whether the response was useful. |
| `node local.mjs --portable --check` | The UI proxy, blocking access to the private manifest, a two-pack comparison through the application calculator and a changed time constraint. |
| `node local.mjs --portable --compare` | Four paired generations without the app's prompts, retries or deterministic calculator. The same Qwen model answers each prompt with its adapter disabled and enabled, using identical system instructions, greedy decoding and a 160-token cap. |

The comparison writes a timestamped folder under `ml/private/portable-v1`. Inspect `answers.json`, score the unlabeled A and B replies in `ratings.csv`, then reveal the trained reply for each question in `key.json`. Each question is randomized independently. Either position can repeat. Record any output cut off at the token limit.

### Test prompts of your own

For a stronger study, prepare unseen questions before looking at outputs. A useful starting point is ten questions per mode. Keep them in a private UTF-8 file such as `ml/private/questions.json`. This example illustrates the format. Treat published examples as practice.

```json
[
  {"mode":"default","question":"I have two hours this weekend to test a tutoring idea. What should I do first?"},
  {"mode":"lifePlanning","question":"Split 40 minutes between planning and reviewing a presentation. Give exact durations."},
  {"mode":"financiality","question":"Which has a lower unit cost, $15 for 5 pens or $16 for 8 pens? Show both prices."},
  {"mode":"wellness","question":"Give two quiet seated activities that fit into six minutes total."}
]
```

```powershell
node local.mjs --portable --compare --cases ml/private/questions.json
```

Use 1 to 100 questions per file. The comparison uses direct model output. Do not include private information or rely on it for sensitive decisions. Give each response one point for each of the following, up to four.

1. **Correct** — Facts and calculations check out. No invented personal details or promises.
2. **Complete** — It answers every part of the question.
3. **Respects constraints** — Durations add up. Costs and stated preferences are respected.
4. **Actionable** — It gives a usable next step or asks for genuinely missing information.

Count wins, ties and losses for the trained version within each mode. Record critical errors separately even when other scores are high. A second independent reviewer can help distinguish consistent preferences from one person's taste. Keep failed cases in the denominator. The four built-in questions alone are a diagnostic exercise.

### Check the full app

Start `node local.mjs --portable`. Start a new chat for each mode and keep a correction in the same chat. In Shared plan, check Model information against the fingerprint in [the run record](RESULTS.md).

- General should offer a concrete way to test demand after a vague business goal and a misspelled follow-up. A promise to help later is a failure.
- Life Planning should revise a 45-minute plan down to 15 minutes and supply steps totaling 15 minutes.
- Financiality should calculate both prices and select the cheaper pack. The application adds a deterministic calculator for explicit comparable bundles. Report calculator results separately from the raw model test.
- Wellness should remove standing or walking activities when asked to keep a revision seated. Check the time budget again.

## What the experiment shows

Training changed how the shared model predicts answers for different modes. In the [December 29 evaluation](RESULTS.md), the Financiality and Wellness adapters reduced average loss relative to the base on 32 held-out examples each. The first pass included only 70 multi-turn examples. General and Life Planning had small development subsets. Lower loss is evidence about predicting reference wording, not a percentage increase in intelligence or user satisfaction.

The portable comparison exposed useful counterexamples. Both versions split 35 minutes correctly. Financiality gave a formula without calculating the two prices, while the base reached both prices before hitting the cap. Wellness suggested walking despite a seated-only constraint. The General response missed the intended customer perspective. The eight-turn API smoke test also produced an echoed savings question. These are reasons to measure constraint handling and follow-ups independently before promoting the adapters.

Offline operation comes from the local runtime. The separate contribution of fine-tuning is testable domain adaptation at a small storage cost. Aven can change or compare one adapter without replacing the other three or copying the full base per mode.
