Push-Location $PSScriptRoot
try {
  npm.cmd run build:server
  if ($LASTEXITCODE) { throw 'API build failed' }
  node local.mjs
} finally { Pop-Location }
