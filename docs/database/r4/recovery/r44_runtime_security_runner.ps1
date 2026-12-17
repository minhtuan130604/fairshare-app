$ErrorActionPreference = 'Stop'

$container = 'supabase_db_fairshare-a1-integration'
$database = 'fairshare_r42_replay'
$logDirectory = Join-Path $env:TEMP ('fairshare-r44-runtime-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $logDirectory
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path
$phaseResults = [ordered]@{
    'target guard' = 'SKIP'
    'sequential security and CAS' = 'SKIP'
    'sequential rollback' = 'SKIP'
    'financial triggers' = 'SKIP'
    'financial rollback' = 'SKIP'
    'lost-update concurrency' = 'SKIP'
    'duplicate-request concurrency' = 'SKIP'
    'concurrency cleanup' = 'SKIP'
    'concurrency cleanup verification' = 'SKIP'
}
$concurrencySetupComplete = $false
$duplicateSetupComplete = $false
$concurrencyCleanupComplete = $false
$activeProcesses = @()

function Start-PsqlFile([string]$Name, [string]$RelativePath, [string[]]$Variables = @()) {
    $sqlPath = Join-Path $repositoryRoot $RelativePath
    if (-not (Test-Path -LiteralPath $sqlPath -PathType Leaf)) { throw "SQL input missing: $RelativePath" }
    $arguments = @('exec', '-i', $container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', $database)
    foreach ($variable in $Variables) { $arguments += @('-v', $variable) }
    $arguments += @('-f', '-')
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = New-Object System.Diagnostics.ProcessStartInfo
    $process.StartInfo.FileName = 'docker.exe'
    $process.StartInfo.Arguments = (($arguments | ForEach-Object { '"' + $_.Replace('"', '\"') + '"' }) -join ' ')
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    if (-not $process.Start()) { throw "Could not start $Name" }
    $outputTask = $process.StandardOutput.ReadToEndAsync()
    $errorTask = $process.StandardError.ReadToEndAsync()
    $bytes = [System.IO.File]::ReadAllBytes($sqlPath)
    $process.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    $process.StandardInput.Close()
    return [pscustomobject]@{
        Name = $Name
        Process = $process
        OutputTask = $outputTask
        ErrorTask = $errorTask
        OutputPath = Join-Path $logDirectory ($Name + '.log')
        ErrorPath = Join-Path $logDirectory ($Name + '.err')
    }
}

function Complete-Psql($Session, [int]$TimeoutMilliseconds = 30000) {
    if (-not $Session.Process.WaitForExit($TimeoutMilliseconds)) {
        $Session.Process.Kill()
        $Session.Process.WaitForExit()
        [System.IO.File]::WriteAllText($Session.OutputPath, $Session.OutputTask.Result)
        [System.IO.File]::WriteAllText($Session.ErrorPath, $Session.ErrorTask.Result)
        throw "$($Session.Name) timed out"
    }
    [System.IO.File]::WriteAllText($Session.OutputPath, $Session.OutputTask.Result)
    [System.IO.File]::WriteAllText($Session.ErrorPath, $Session.ErrorTask.Result)
    if ($Session.Process.ExitCode -ne 0) { throw "$($Session.Name) exited with $($Session.Process.ExitCode)" }
    if (-not (Select-String -Quiet -Path $Session.OutputPath -Pattern 'PASS|pass')) { throw "$($Session.Name) has no PASS marker" }
}

function Invoke-Psql([string]$Name, [string]$RelativePath, [string[]]$Variables = @()) {
    $session = Start-PsqlFile $Name $RelativePath $Variables
    Complete-Psql $session
}

try {
    $state = & docker.exe inspect --format '{{.State.Status}}' $container 2> (Join-Path $logDirectory '00-container.err')
    $inspectExit = $LASTEXITCODE
    [System.IO.File]::WriteAllText((Join-Path $logDirectory '00-container.log'), ($state -join [Environment]::NewLine))
    if ($inspectExit -ne 0 -or ($state -join '').Trim() -ne 'running') { throw 'Docker API unavailable or target container is not running' }

    Invoke-Psql '01-target' 'docs/database/r4/recovery/r44_target_runtime_guard.sql'
    $phaseResults['target guard'] = 'PASS'
    Invoke-Psql '02-sequential' 'docs/database/r4/recovery/r44_runtime_security.sql'
    $phaseResults['sequential security and CAS'] = 'PASS'
    Invoke-Psql '02b-sequential-rollback' 'docs/database/r4/recovery/r44_runtime_rollback_verify.sql'
    $phaseResults['sequential rollback'] = 'PASS'
    Invoke-Psql '03-financial' 'docs/database/r4/recovery/r44_runtime_financial.sql'
    $phaseResults['financial triggers'] = 'PASS'
    Invoke-Psql '03b-financial-rollback' 'docs/database/r4/recovery/r44_financial_rollback_verify.sql'
    $phaseResults['financial rollback'] = 'PASS'

    Invoke-Psql '04-concurrency-setup' 'docs/database/r4/recovery/r44_concurrency_setup.sql'
    $concurrencySetupComplete = $true
    $token = & docker.exe exec $container psql -X -At -v ON_ERROR_STOP=1 -U supabase_admin -d $database -c "SELECT legacy_save_revision_token FROM public.bills WHERE id='r44-concurrent-bill'" 2> (Join-Path $logDirectory '05-concurrency-token.err')
    $tokenExit = $LASTEXITCODE
    [System.IO.File]::WriteAllText((Join-Path $logDirectory '05-concurrency-token.log'), ($token -join [Environment]::NewLine))
    if ($tokenExit -ne 0 -or ($token -join '').Trim() -notmatch '^[0-9a-fA-F-]{36}$') { throw 'Could not read concurrency revision token' }

    $tokenValue = ($token -join '').Trim()
    $sessionA = Start-PsqlFile '06-concurrency-a' 'docs/database/r4/recovery/r44_concurrency_a.sql' @("expected=$tokenValue")
    $activeProcesses += $sessionA
    Start-Sleep -Milliseconds 400
    $sessionB = Start-PsqlFile '07-concurrency-b' 'docs/database/r4/recovery/r44_concurrency_b.sql' @("expected=$tokenValue")
    $activeProcesses += $sessionB
    Complete-Psql $sessionA 20000
    Complete-Psql $sessionB 20000
    $phaseResults['lost-update concurrency'] = 'PASS'

    Invoke-Psql '08-duplicate-setup' 'docs/database/r4/recovery/r44_concurrency_duplicate_setup.sql'
    $duplicateSetupComplete = $true
    $duplicateToken = & docker.exe exec $container psql -X -At -v ON_ERROR_STOP=1 -U supabase_admin -d $database -c "SELECT legacy_save_revision_token FROM public.bills WHERE id='r44-concurrent-replay-bill'" 2> (Join-Path $logDirectory '09-duplicate-token.err')
    $duplicateTokenExit = $LASTEXITCODE
    [System.IO.File]::WriteAllText((Join-Path $logDirectory '09-duplicate-token.log'), ($duplicateToken -join [Environment]::NewLine))
    $duplicateTokenValue = ($duplicateToken -join '').Trim()
    if ($duplicateTokenExit -ne 0 -or $duplicateTokenValue -notmatch '^[0-9a-fA-F-]{36}$') { throw 'Could not read duplicate-request revision token' }
    $sessionC = Start-PsqlFile '10-duplicate-a' 'docs/database/r4/recovery/r44_concurrency_c.sql' @("expected=$duplicateTokenValue")
    $activeProcesses += $sessionC
    Start-Sleep -Milliseconds 400
    $sessionD = Start-PsqlFile '11-duplicate-b' 'docs/database/r4/recovery/r44_concurrency_d.sql' @("expected=$duplicateTokenValue")
    $activeProcesses += $sessionD
    Complete-Psql $sessionC 20000
    Complete-Psql $sessionD 20000
    $phaseResults['duplicate-request concurrency'] = 'PASS'

    Invoke-Psql '12-concurrency-state' 'docs/database/r4/recovery/r44_concurrency_state_assert.sql'
    Invoke-Psql '12-concurrency-cleanup' 'docs/database/r4/recovery/r44_concurrency_cleanup.sql'
    $concurrencyCleanupComplete = $true
    Invoke-Psql '13-concurrency-cleanup-verify' 'docs/database/r4/recovery/r44_concurrency_cleanup_verify.sql'
    $phaseResults['concurrency cleanup verification'] = 'PASS'
    $phaseResults['concurrency cleanup'] = 'PASS'
    if (@($phaseResults.Values | Where-Object { $_ -ne 'PASS' }).Count -gt 0) { throw 'One or more runtime phases did not pass' }
    if (@($phaseResults.Values | Where-Object { $_ -ne 'PASS' }).Count -gt 0) { throw 'One or more phases did not pass' }
    Write-Output 'PASS: all six runtime phases completed'
    exit 0
}
catch {
    $_ | Out-String | Add-Content (Join-Path $logDirectory 'failure.log')
    Write-Output ('FAIL: ' + $_.Exception.Message)
    exit 1
}
finally {
    foreach ($session in $activeProcesses) {
        if (-not $session.Process.HasExited) { $session.Process.Kill() }
    }
    if (($concurrencySetupComplete -or $duplicateSetupComplete) -and -not $concurrencyCleanupComplete) {
        try {
            Invoke-Psql '99-concurrency-cleanup' 'docs/database/r4/recovery/r44_concurrency_cleanup.sql'
            Invoke-Psql '99-concurrency-cleanup-verify' 'docs/database/r4/recovery/r44_concurrency_cleanup_verify.sql'
            $concurrencyCleanupComplete = $true
            $phaseResults['concurrency cleanup'] = 'PASS'
            $phaseResults['concurrency cleanup verification'] = 'PASS'
        }
        catch { $_ | Out-String | Add-Content (Join-Path $logDirectory 'cleanup-failure.log') }
    }
    foreach ($phaseName in $phaseResults.Keys) { Write-Output ($phaseName + ': ' + $phaseResults[$phaseName]) }
    Write-Output ('Runtime logs are in ' + $logDirectory)
}
