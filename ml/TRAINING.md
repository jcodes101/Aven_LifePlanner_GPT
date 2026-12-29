# Extended local run

The target is 10,000 distinct prompt and assistant response pairs across the four modes. This counts training only. Read ml/private/scale/run-10k/dataset.json for actual counts and SHA-256 values. This is an automatically screened corpus with sampled inspection, not a human-certified coaching dataset. Domain balance is constrained by the sources. Extra General and Life Planning examples fill any gaps in the total. Each record is used once in the pass, with supervised response tokens and the assistant end marker. No private user chat is a training target.

## Monitor from the project root in PowerShell

    $run = 'ml/private/scale/run-10k'
    Get-Content "$run/dataset.json"
    Get-Content "$run/status.json"
    Get-ChildItem "$run/*.log" | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Get-Content -Tail 8

Keep the drive connected and the machine awake. A running job can be paused at the next checkpoint with the following command.

    New-Item -ItemType File "$run/pause"

Check that the trainer PID in trainer.pid has exited before disconnecting the drive. Remove only this marker when ready to resume.

    Remove-Item -LiteralPath "$run/pause"
    .\Start-Training.ps1

Alternatively, run the foreground command if PowerShell script execution is unavailable.

    .\ml\.venv\Scripts\python.exe -u ml\scale_train.py

Do not run two copies. Resume verifies dataset, trainer and adapter hashes. Only load locally created checkpoint files. No model is promoted automatically. A new worker process is required for serving changes. The separate 46-pair run can be tested with $env:AVEN_RUN='coaching-v2' before starting node local.mjs. Clear that variable for the original pilots. During development the small model sometimes repeated its instructions, mishandled typos and promised unlikely outcomes. Test production behavior before relying on it.

## Sources and transformations

- [Stack Exchange public June 2021 archive](https://huggingface.co/datasets/flax-sentence-embeddings/stackexchange_xml/tree/0bea7f6680d8ce12e1bfa6d8762d62ac3d44fd1c). Contributor posts carry [revision-specific CC BY-SA licenses](https://stackoverflow.com/help/licensing). The private manifest records site, owner IDs, post IDs, revision links and licenses for each question and answer. Only Posts.xml is streamed. The pipeline strips HTML and selects the highest scoring eligible child by ParentId, breaking ties by post ID. Votes do not establish correctness.
- [Databricks Dolly](https://huggingface.co/datasets/databricks/databricks-dolly-15k/tree/bdd27f4d94b9c1f951818a7da7fd7aeea5dbff1a), Databricks employees, CC BY-SA 3.0. Context-free instruction and response pairs only.
- [OpenAssistant 1](https://huggingface.co/datasets/OpenAssistant/oasst1) and [OpenAssistant 2](https://huggingface.co/datasets/OpenAssistant/oasst2), Apache 2.0. Human conversation tree IDs, original split exclusions and revisions are retained locally. Official validation trees are excluded from this training run.

Private research use only. Keep raw data, training manifests, attribution identifiers, adapters and checkpoints out of Git. Review license obligations and source attributions before any distribution. No deployment or publication is included.

AI-assisted development. The scripts use fixed topic and exclusion rules, normalized exact matching, shared word triples and sequence similarity for near-duplicate candidates, then a token length limit. These filters can miss near duplicates, stale statements, sensitive details and bad answers. Held-out loss is not a human usefulness rating. User scenarios used to diagnose regressions are never counted as independent evaluation.

The trainer interleaves four separate adapters on frozen Qwen3-0.6B, using rank 8 on query and value projections in the last six layers, CPU FP32, four threads, gradient accumulation of four with final partial batches, and one pass. The first checkpoint per mode covers up to 16 pairs, subsequent ones up to 64. progress.json records the latest completed checkpoint. best holds the lowest measured development loss for each mode. The small development subset only supports screening for obvious regressions. Compare fresh generation before adopting any weights.
