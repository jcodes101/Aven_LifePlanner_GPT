# Aven local pilots on Windows

For the final 14,000-pair experiment, see [the December 29 results](RESULTS.md) and [the opt-in launcher](SPECIALISTS.md). This page records the earlier pilot.

From the root of the external checkout in PowerShell

```powershell
npm.cmd run build:server
node local.mjs
```

Visit http://127.0.0.1:5173/ after the ready message. Use Ctrl+C before unplugging the drive. The launcher uses 127.0.0.1 on ports 5173, 8787 and 18794. It creates a random per-process credential shared only by the Node API and Python worker. It does not need a .env file. Use a trusted local machine. The simulated profile is not an authentication boundary. This external checkout uses this PC's Python 3.11 packages via a project venv and Node 22.18. It isn't a portable Ubuntu installation.

## Reproduce from source

Start with an empty clone of the feature branch containing these files. Binaries, datasets, caches, actual replies, and local logs are ignored. Initial setup needs internet access. Use the following commands on Windows with Python 3.11 and Node 22 installed.

```powershell
npm.cmd ci
py -3.11 -m venv ml/.venv
$python = '.\ml\.venv\Scripts\python.exe'
& $python -m pip install -r ml/requirements.txt
& $python ml/prepare.py
& $python ml/base.py
& $python -u ml/train.py
& $python ml/train.py --verify
& $python ml/export.py
npm.cmd run build:server
node local.mjs --smoke
```

Use Get-Content ml/private/pilot.log -Tail 15 for the original run. For subsequent runs use `& $python -u ml/train.py | Tee-Object ml/private/pilot.log`. Stop with Ctrl+C. Rerun the same training command to skip completed adapters with matching manifests and restart the interrupted mode. Only whole modes resume. A local port guard prevents overlapping trainers. Use ml/evaluate.py once on a frozen run. It refuses to overwrite evaluation.json. ml/router.py is the independent, narrow routing experiment. Do not use routing scores to estimate generation quality.

## Run record • December 28, 2026

AI-assisted engineering pilot based on fe1045ea390ec9c0cfd11762da45bb96296ad190. CPU FP32 on Ryzen 7 7735HS with four PyTorch threads. No CUDA. One frozen [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca) base and tokenizer. Apache 2.0. The base safetensors SHA-256 is f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b. Greedy decoding and thinking disabled. Each adapter uses 81,920 trainable parameters on q_proj and v_proj in layers 26 and 27, rank 8, alpha 16, dropout 0.05, seed 495, AdamW at 0.0002, batch one, one pass. Only the last human assistant turn and its end token receive loss. A disposable four-step overfit probe went from 2.888 to 2.635. The trainer unloads each adapter without merging before initializing the next. PEFT warned about a retained configuration attribute during rewrapping. Export and worker reloads use fresh base instances.

| Name under ml/private | Intended use | Pairs / updates | Supervised tokens | Fit seconds | Adapter SHA-256 prefix | Maximum first-token logit difference from base |
|---|---|---:|---:|---:|---|---:|
| aven-life | breaking down work | 4 | 973 | 15.98 | 28979a5b3e7c | 0.11688 |
| aven-finance | unit costs and purchasing questions | 2 | 498 | 9.05 | 1eac5c6588aa | 0.04815 |
| aven-wellness | morning routine | 1 | 340 | 6.11 | 0fb1806c0b3a | 0.03156 |
| aven-general | short everyday requests | 6 | 615 | 12.38 | 520c2dc85dd5 | 0.08974 |

All four greedy samples matched their own base-only text on the single verification prompt per mode. Training changed scores. These measurements cannot establish stronger coaching ability. The Finance sample incorrectly ranked $3 below $2. The new TypeScript calculator handles two explicit USD bundles with matching units. Other amounts and claims still need checking. Early live outputs often hit 192 tokens. The later serving instruction requests 65 words. This is experimental software, unsuitable for clinical care, financial recommendations or crisis support. No independent human ratings are available.

Four independent FP32 exports were written to ml/private/merged. Each includes a tokenizer, license, config and provenance.json. Each passed a full next-token logit vector check on one prompt after reload, with absolute tolerance 0.001 and relative tolerance 0.0001. The largest observed absolute difference was 0.0000124. Each source adapter folder contains manifest.json and verification.json with full hashes and actual base and adapted samples.

### Data and limitations

[OpenAssistant OASST1](https://huggingface.co/datasets/OpenAssistant/oasst1/tree/fdf72ae0827c1cda404aff25b6603abec9e3399b), Apache 2.0, contributed by the OpenAssistant community. The filter considered 88,838 rows and retained 17,462 turns before pairing. The private JSONL contains candidate trees, source IDs, licensing and original text. Training uses only the selected IDs in train.py. Original validation trees are reserved for loss evaluation. The training partition uses a deterministic development holdout. Exact normalized collisions are filtered. Near duplicates and topic accuracy across the full pool remain unaudited. Specialist candidate counts are especially limited. Stack Exchange was excluded due to unresolved post attribution and licensing. No student chat history was used.

[CLINC150](https://github.com/clinc/oos-eval/tree/828f8093932c8fe6ca7936c3d2e52903b1c523de) by [Larson et al.](https://aclanthology.org/D19-1131/), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Sixteen intents grouped into four destinations. After deduplication, 1,593 train, 314 dev and 473 test. TF-IDF logistic regression macro F1 was 0.992 on these narrow test groups. Majority 0.101, keyword 0.746. Fixed abstention thresholds accepted 448 of 473, overall macro F1 0.973. The trained router is separate from chat. No specialist classifier or independent human labels were validated.

### Walkthrough

Use a fictional sign-in. Choose a mode manually and ask a fresh question. Correct a time or amount. Inspect Shared plan → Model information for the last reply's model and hash. Repeat across all modes. Allow several minutes for local generation.

Open Shared plan. Set one week, 720 free minutes, zero starting cents, and 8000 target cents. Add study and exercise with 480 and 180 original minutes and explicit zero net cents. Compare 5 and 1 hours at 1600 net cents per hour. A leaves a 240-minute deficit and closes the savings gap. B leaves 6400 cents to save. Apply, undo, and reload. For the estimator, enable learning and log three completed tasks of one kind with original 60 and actual 90. A new 60-minute task of that kind offers 75. The bounded median and shrinkage are design choices. The shared ledger is a capacity preview. It does not solve a calendar or manage recurring protected events.


## Held-out assistant-token loss

General 20 trees, 4,251 tokens, base 1.69459 and adapted 1.69099. Life one candidate, 77 tokens, 1.54122 and 1.53533. Finance one candidate, 156 tokens, 1.50662 and 1.50536. Wellness had no eligible held-out examples. Topic labels are weak. These samples do not support a specialist quality claim.

The initial production API smoke test returned eight replies with matching fingerprints, 6.45 to 51.44 seconds each. Six reached 192 tokens. Life and Finance acknowledged corrections. Wellness kept a five-minute heading after a change to two minutes. General used two sentences when asked for one. The worker blocked outbound socket connects outside loopback. The launcher removed cloud keys and used the local provider. This is not a whole-system network audit. Use node local.mjs --check to test the Vite proxy, overlapping mode requests and the USD comparison. The new instructions differ from the initial smoke run.

Open items include broader audited datasets, specialist routing experiments, mid-mode checkpoint recovery, Colab portability, safety and structured extraction testing, human review, browser layout testing and full calendar integration. Keep the pilots private.
