# Financiality and Wellness continuation

This is a separate CPU run after the four-adapter 10,000-pair run. Keep the drive attached and the machine awake. This release leaves the app on its previous adapters. No automatic promotion, cloud inference or publication is enabled.

| Adapter | Initial pass | Additional training | Total trained | New dev | New test |
| --- | ---: | ---: | ---: | ---: | ---: |
| aven-finance | 36 | 2,000 | 2,036 | 32 | 32 |
| aven-wellness | 267 | 2,000 | 2,267 | 32 | 32 |

The new training split has 382,660 supervised tokens including end markers. Its SHA-256 is a19902dd5bde3044fd6e8ae74763434b254fa9488fc2184cbf4cc65afc70e69e. The longest full sequence has 645 tokens. The original General and Life Planning counts stay at 4,825 and 4,872. Both runs finished on December 29. The [verified results](RESULTS.md) cover 14,000 training examples.

## Follow the jobs in PowerShell

From the project root on the external disk, run

    $root = 'ml/private/scale'
    Get-Content "$root/run-10k/status.json"
    Get-Content "$root/specialists-v1/queue.json"
    Get-Content "$root/specialists-v1/status.json" -ErrorAction SilentlyContinue

The last file appears when the specialist trainer initializes. The waiting process uses Python's standard library, checks the parent every 45 seconds and requires all four adapters to finish and the shared trainer lock to be free. A stale parent changes the queue state to check_parent. Resume the initial job with Start-Training.ps1 if interrupted. Both processes exit on shutdown. Place a file named pause in the specialist directory for a graceful pause during waiting or at the next completed training block. Wait for process exit before unplugging. After a restart, remove only an intentional pause marker and run the following from the root. Do not launch a duplicate queue.

    .\ml\.venv\Scripts\python.exe ml\balance_queue.py --check
    .\ml\.venv\Scripts\python.exe -u ml\balance_queue.py

A second run resumes only when the parent, scripts, adapter weights, splits and checkpoint state match. A failed check should be investigated in the private error log. Preserve the active snapshots. The second run uses the final 36 and 267 pair adapters from this parent with a fresh AdamW schedule peaking at 0.00004. All other LoRA dimensions follow the parent. It alternates up to 64 examples per adapter after a first block of 16, accumulates four gradients per update and targets 500 additional optimizer steps each. The frozen base is local Qwen3-0.6B. Only the final assistant reply and its end token carry loss. The worker blocks Python outbound socket requests and removes cloud keys.

The final phase reloads weights and measures response-token loss on the two new test sets against the base and original adapters. Each of the four adapters gets an offline greedy generation probe alongside the base. Look for test-*.json and generation-*.json under specialists-v1. Probe text can coincide even when logits differ. The four direct probes verified offline generation and revealed quality issues. Use fresh prompts, multi-turn revisions and manual safety review before considering a switch.

## Opt-in app launch

After the queue finishes, review the local generation and loss reports. With the previous server stopped and its ports free, use the project root on the external drive.

    npm.cmd run build:server
    node local.mjs --expanded --smoke
    node local.mjs --expanded

The smoke command sends local two-turn probes and exits. The expanded option checks run identity, final checkpoint hashes, compatible configurations and matching offline probes for all four adapters. Missing or incomplete artifacts stop startup. This check cannot assess helpfulness. The ordinary launcher continues to use the previous models. The test_balance_load.py script checks real checkpoint import against an unallocated base architecture while training runs. It does not perform generation.

## Sources and limits

- [OpenAI grade-school-math training split](https://github.com/openai/grade-school-math/tree/3101c7d5072418e28b9008a6636bde82a006892c), [MIT](https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/LICENSE). Human-authored math problems. The code checks calculator annotations and the final numeric result with a bounded arithmetic parser. It removes calculator markup and the repeated final marker. The parser cannot establish whether a human interpreted a word problem correctly. The official test split is excluded.
- [June 2021 Stack Exchange archive](https://huggingface.co/datasets/flax-sentence-embeddings/stackexchange_xml/tree/0bea7f6680d8ce12e1bfa6d8762d62ac3d44fd1c). Each selected question and answer keeps its own [CC BY-SA version](https://stackoverflow.com/help/licensing), author link, post ID, post URL, date and score privately. Join by ParentId and use the highest-scoring eligible answer by a different author, breaking ties by lower ID. Strip markup and normalize whitespace. Votes alone do not verify accuracy. Preserve attribution and check sharing obligations before any distribution.
- The training mix is 1,993 worked money problems and 7 budgeting posts for Financiality. Wellness has 1,628 meal-preparation posts, 34 movement posts, 237 activity or time problems and 101 portion problems. This is single-turn data. It gives little coverage of personal coaching, debt, sleep or changing constraints. Weak topic rules, arithmetic checks, title review and automated exclusion lists can miss off-topic, unsafe, stale or incorrect statements. Do not infer advice quality from the counts.
- All records and adapters are private. No student chat was used. Exclusions cover prior run groups, earlier dialogue texts, normalized number-masked matches and shared word triples with approximate Dice similarity. Near-duplicate detection is heuristic. No split is reviewed for tuning after assignment. The holdouts use the training source distributions and are too narrow for clinical, financial or broad conversational claims.

## Rebuild for research

Use a separate working copy with the frozen precursor files, a local tokenizer, Windows tar.exe with 7z support, Node 22 and the project Python environment. Run from the repository root. Never overwrite the live splits.

    .\ml\.venv\Scripts\python.exe ml\balance_sources.py
    node ml/balance_math.cjs
    node ml/balance_collect.cjs
    .\ml\.venv\Scripts\python.exe ml\balance_build.py
    .\ml\.venv\Scripts\python.exe ml\test_balance.py

The build checks file hashes and split identity, preserves private per-row provenance, uses seed 495, validates the actual tokenizer template and fails on an occupied destination. The manifest includes each split hash and topic totals. Only code and this guide belong in source control.
