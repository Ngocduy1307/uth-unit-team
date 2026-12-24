param(
    [Parameter(Mandatory=$true)][string]$DatabaseName,
    [string]$FlywayPath = "flyway",
    [string]$PgDumpPath = ""
)
$ErrorActionPreference = "Stop"
function Run-Python([string[]]$Arguments) {
    & python @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Failed: python $($Arguments[0]) $($Arguments[1]); stop, inspect error, do not reset DB." }
}
if (!(Test-Path ".env") -or !(Test-Path "db/migration/V28__week9_customer_privacy_and_engine_outputs.sql")) {
    throw "Run from updated DATA_AI directory with existing .env."
}
# API/Backend writers must be stopped beforehand; keep PostgreSQL running.
if (!(Get-Command $FlywayPath -ErrorAction SilentlyContinue)) { throw "Flyway not found; see docs/LOCAL100_DEMO_VI.md for manual migration." }
$prepare = @("-m","scripts.prepare_local_demo","--confirm-local-db",$DatabaseName,"--flyway",$FlywayPath)
if ($PgDumpPath) { $prepare += @("--pg-dump",$PgDumpPath) }
Run-Python $prepare
Run-Python @("-m","scripts.encrypt_customer_names")
Run-Python @("-m","scripts.seed_local_demo","--confirm-local-db",$DatabaseName)
Run-Python @("-m","scripts.verify_local_demo","--confirm-local-db",$DatabaseName)
Write-Host "Local100 ready for UI preview. Start API using existing command. No real scanner or review was simulated."
