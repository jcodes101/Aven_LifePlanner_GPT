$ErrorActionPreference="Stop"
Push-Location $PSScriptRoot
try {
    $py=(Resolve-Path 'ml/.venv/Scripts/python.exe').Path
    $root=(Resolve-Path 'ml/private/scale/run-10k').Path
    $meta=Get-Content -Raw -LiteralPath "$root/dataset.json" | ConvertFrom-Json
    if ($meta.splits.train.n -ne 10000){throw 'Selection incomplete'}
    if (Test-Path "$root/trainer.pid"){
        $previous=[int](Get-Content "$root/trainer.pid")
        if(Get-Process -Id $previous -ErrorAction SilentlyContinue){throw 'Training job already running'}
    }
    if(Test-Path "$root/pause"){throw 'Remove the pause marker to resume'}
    $stamp=Get-Date -Format yyyyMMdd-HHmmss
    $job=Start-Process -WindowStyle Hidden -PassThru -FilePath $py -WorkingDirectory $PWD.Path -ArgumentList '-u','ml/scale_train.py' -RedirectStandardOutput "$root/$stamp.log" -RedirectStandardError "$root/$stamp.err"
    $job.Id | Set-Content -Encoding ascii "$root/trainer.pid"
    Write-Output "Training process $($job.Id) started. See $root/$stamp.log and $root/$stamp.err"
} finally {Pop-Location}
