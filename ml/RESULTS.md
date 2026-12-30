# Aven local training results, December 29, 2026

The two training runs finished on a Windows CPU. All four adapters generated text with outbound Python socket connections blocked. Each used the same frozen Qwen3-0.6B base. The trained adapters remain experimental. The tests revealed incomplete answers and missed time constraints.

The repository contains source code, aggregate measurements and launch instructions. A fresh clone needs a local base model, tokenizer and trained adapter directories. Private training records, generated replies, optimizer states, authentication details and model weights are excluded from Git.

## Completed training

| Local adapter | Initial pairs | Additional pairs | Total pairs | Optimizer steps | Supervised tokens | Final weight SHA-256 prefix |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| aven-general | 4,825 | 0 | 4,825 | 1,207 | 472,251 | 23736307bacb |
| aven-life | 4,872 | 0 | 4,872 | 1,218 | 652,939 | 7cdfa82dd627 |
| aven-finance | 36 | 2,000 | 2,036 | 509 | 184,947 | 8ac851ac89eb |
| aven-wellness | 267 | 2,000 | 2,267 | 567 | 234,694 | e43dbc6bd8b6 |
| **Total** | **10,000** | **4,000** | **14,000** | **3,501** | **1,544,831** | |

The counts exclude earlier pilots and held-out examples. The first run logged 43,126 seconds of training blocks and the second logged 12,478 seconds, including checkpoint work. Verification finished at 7:36 a.m. Eastern on December 29. The CPU used four PyTorch threads and FP32. Each adapter has 245,760 trainable parameters. LoRA targets the query and value projections in layers 22 through 27 with rank 8, alpha 16 and dropout 0.05. The training seed was 495.

The [base model and tokenizer](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca) use revision `c1899de289a04d12100db370d81485cdf75e47ca`. The base weight SHA-256 is `f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b`.

## Evaluation

The metric is mean cross entropy over the supervised assistant tokens. Lower values indicate that the model assigned greater probability to the reference responses. Development subsets were used during training, so their results are exploratory. Only the two specialists have these independent test results.

| Adapter | Evaluation split | Examples | Base | Before continuation | Final |
| --- | --- | ---: | ---: | ---: | ---: |
| General | Development subset | 6 | 2.2931 | — | 1.9837 |
| Life Planning | Development subset | 6 | 3.2847 | — | 2.8942 |
| Financiality | Additional test | 32 | 1.4262 | 1.4111 | 0.9125 |
| Wellness | Additional test | 32 | 3.1365 | 2.9359 | 2.7934 |

One fixed diagnostic prompt per mode was run with greedy decoding and a 96-token cap. All four outputs differed from the base with their adapters disabled. The generation reports matched the saved checkpoint hashes. These probes establish local generation only.

| Adapter | Observed limitation |
| --- | --- |
| General | Invented a reason for declining an invitation. |
| Life Planning | Assumed a study duration and left the requested schedule unfinished. |
| Financiality | Calculated one unit price but omitted the second option and conclusion. |
| Wellness | Used the full time budget on one step and proposed further activities. The probe reached its generation limit. |

The first pass included 70 multi-turn records. The supplement was single-turn and concentrated on financial arithmetic and meal preparation. The results do not establish better coaching, safety or conversational memory. Keep the expanded set opt-in pending broader evaluation.

## Local verification

With the matching local artifacts installed, run these commands from the project root in PowerShell.

```powershell
.\ml\.venv\Scripts\python.exe ml\expanded.py
.\ml\.venv\Scripts\python.exe ml\test_balance.py
.\ml\.venv\Scripts\python.exe ml\test_balance_load.py
npm.cmd run build:server
node local.mjs --expanded --smoke
```

The smoke command needs the local app ports free. Use `node local.mjs --expanded` to launch the experimental set. The regular launcher retains the earlier pilots. See the [pilot setup](README.md), [first training run](TRAINING.md) and [specialist continuation](SPECIALISTS.md) for sources, licensing, training and restart details.

The first training split has SHA-256 `4b4be3fbb22ee9ee7c7ca09bae1f8d6b4d4ea8cea5ae9cca231d48e9895444bf`. The continuation split has SHA-256 `a19902dd5bde3044fd6e8ae74763434b254fa9488fc2184cbf4cc65afc70e69e`. The private run directories under `ml/private/scale` are `run-10k` and `specialists-v1`. Each mode's `progress.json` records its checkpoint path, full digest and optimizer state digest. The four `generation-*.json` reports and two `test-*.json` reports live in the continuation directory.
