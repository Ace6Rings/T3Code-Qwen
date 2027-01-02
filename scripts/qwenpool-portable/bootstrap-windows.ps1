# SPDX-License-Identifier: MIT; Ace6Rings / AI-assisted build workflow.
[CmdletBinding()] param(
  [switch]$Fetch,[switch]$CheckOnly,[switch]$Help,[string]$WorkDir,[string]$ToolArchiveDir
)
$ErrorActionPreference='Stop'
if ($Help) { Write-Output 'Usage: build.cmd [-Fetch] [-CheckOnly] [-WorkDir <absolute-path>] [-ToolArchiveDir <archive-directory>]. Default offline. Source bundles only.'; return }
if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'Install Microsoft PowerShell 7+ from its official publisher.' }
$repo=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
if (-not $WorkDir) { $WorkDir=$repo+'.local-build' }
$root=[IO.Path]::GetFullPath($WorkDir)
if ($root -ne $WorkDir -or $root -notmatch '^[A-Za-z]:\\' -or $root -eq [IO.Path]::GetPathRoot($root) -or $root -eq $repo -or $root.StartsWith($repo+'\',[StringComparison]::OrdinalIgnoreCase) -or $repo.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) {
  throw 'Use a separate canonical absolute work directory; default is a sibling of the checkout.'
}
function Assert-DirChain([string]$Dir) {
  while ($Dir) {
    $i=Get-Item -LiteralPath $Dir
    if (-not $i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Redirected work directory refused.' }
    $up=Split-Path -Parent $Dir
    if (-not $up -or $up -eq $Dir) { break }
    $Dir=$up
  }
}
function Assert-Ordinary([string]$File) {
  $i=Get-Item -LiteralPath $File
  if ($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw ('Non-ordinary file refused: '+$i.Name) }
}
function Assert-Private([string]$Dir) {
  $acl=Get-Acl -LiteralPath $Dir
  $sidType=[Security.Principal.SecurityIdentifier]
  $current=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($acl.GetOwner($sidType).Value -ne $current) { throw 'Build cache must be owned by the current Windows account. Choose a fresh private work directory.' }
  $raw=[Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(),0)
  if (-not ($raw.ControlFlags -band [Security.AccessControl.ControlFlags]::DiscretionaryAclPresent) -or $null -eq $raw.DiscretionaryAcl -or $raw.DiscretionaryAcl.Count -eq 0 -or -not $acl.AreAccessRulesCanonical) { throw 'Build cache must have a non-null canonical DACL; choose a fresh private directory.' }
  foreach ($ace in $raw.DiscretionaryAcl) {
    if ($ace -isnot [Security.AccessControl.CommonAce] -or $ace.IsCallback) { throw 'Build cache has an unsupported ACL entry; choose a fresh private directory.' }
  }
  $allowed=@($current,'S-1-5-18','S-1-5-32-544')
  $ownerAllow=$false
  foreach ($rule in $acl.GetAccessRules($true,$true,$sidType)) {
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow) { continue }
    if ($rule.IdentityReference.Value -eq $current -and -not ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::WriteData) -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::ReadData)) { $ownerAllow=$true }
    if ($rule.IdentityReference.Value -in $allowed) { continue }
    if ($rule.IdentityReference.Value -eq 'S-1-3-0' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)) { continue }
    throw 'Build cache has access grants to another principal. Choose a fresh private directory; no ACL changes were made.'
  }
  if (-not $ownerAllow) { throw 'Build cache lacks an ordinary allow for the current account. Choose a fresh private directory.' }
}
function Create-Dir([string]$Dir) {
  Assert-DirChain (Split-Path -Parent $Dir)
  if (-not (Test-Path -LiteralPath $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
  Assert-DirChain $Dir; Assert-Private $Dir
}
function Write-New([string]$File,[string]$Content) {
  $s=[IO.File]::Open($File,[IO.FileMode]::CreateNew)
  try { $b=[Text.Encoding]::UTF8.GetBytes($Content); $s.Write($b) } finally { $s.Dispose() }
}
$lock=Join-Path $repo 'pnpm-lock.yaml'
$lockSha='5FDE457EBF1AEC0A8FFCF6C55D2ACEDD7E3020FAFD1F4B0938A27C5ECCFA59EE'
Assert-Ordinary $lock
if ((Get-FileHash -LiteralPath $lock).Hash -ne $lockSha) { throw 'Frozen lock changed; this bootstrap must be updated and requalified before use.' }
$marker=Join-Path $root 'bootstrap-owner.json'
$markerText=ConvertTo-Json -Compress ([ordered]@{schema=1;repo=$repo;lock=$lockSha})
if (Test-Path -LiteralPath $root) {
  Assert-DirChain $root; Assert-Private $root
  if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { throw 'Existing work directory has no bootstrap marker. Choose a fresh private work directory.' }
  Assert-Ordinary $marker
  if ([IO.File]::ReadAllText($marker) -ne $markerText) { throw 'Work directory belongs to another checkout or lock.' }
} else { Create-Dir $root; Write-New $marker $markerText }
$cache=Join-Path $root 'tools'; Create-Dir $cache
if ($ToolArchiveDir) {
  $archiveDir=(Resolve-Path -LiteralPath $ToolArchiveDir).Path
  Assert-DirChain $archiveDir
} else { $archiveDir=$cache }
$nodeName='node-v26.15.1-win-x64.zip'
$pnpmName='pnpm-exe-win32-x64-12.26.0.tgz'
$nodeSha='D2547F11D5F9B9D227C73AE32CE7C47EA9ACFDF1FE77421268909C5E0C37DE1E'
$pnpmIntegrity='p0x3aUOh+4BHLQvvE8DTpCzOYWe9tWdbiqtUwljCSfkXk/OeWTKDlCqzTd3rxAsZhDQkTIULWeMitJZqkWGt6g=='
function Match-Digest([string]$File,[string]$Algorithm,[string]$Expected) {
  Assert-Ordinary $File
  if ($Algorithm -eq 'SHA256') { return ((Get-FileHash -LiteralPath $File).Hash -eq $Expected) }
  $stream=[IO.File]::OpenRead($File); $sha=[Security.Cryptography.SHA512]::Create()
  try { return ([Convert]::ToBase64String($sha.ComputeHash($stream)) -ceq $Expected) } finally { $stream.Dispose(); $sha.Dispose() }
}
function Get-Archive([string]$Name,[string]$Url,[string]$Algorithm,[string]$Expected) {
  $candidate=Join-Path $archiveDir $Name
  if (-not (Test-Path -LiteralPath $candidate)) {
    if (-not $Fetch) { throw "Missing $Name. Re-run with -Fetch to download pinned tools and locked dependencies, or supply -ToolArchiveDir." }
    if ($archiveDir -ne $cache) { throw 'External archive directory is read-only to this bootstrap; supply the missing archive or omit -ToolArchiveDir.' }
    $part=Join-Path $cache ('.download-'+[Guid]::NewGuid().ToString('N'))
    try {
      Invoke-WebRequest -Uri $Url -OutFile $part -ErrorAction Stop -TimeoutSec 120
      if (-not (Match-Digest $part $Algorithm $Expected)) { throw "Downloaded digest mismatch: $Name" }
      [IO.File]::Move($part,$candidate)
    } finally { if (Test-Path -LiteralPath $part) { Assert-Ordinary $part; Remove-Item -LiteralPath $part } }
  }
  if (-not (Match-Digest $candidate $Algorithm $Expected)) { throw "Pinned archive digest mismatch: $Name" }
  return $candidate
}
$nodeArchive=Get-Archive $nodeName 'https://nodejs.org/dist/v26.15.1/node-v26.15.1-win-x64.zip' 'SHA256' $nodeSha
$pnpmArchive=Get-Archive $pnpmName 'https://registry.npmjs.org/@pnpm/exe.win32-x64/-/exe.win32-x64-12.26.0.tgz' 'SHA512' $pnpmIntegrity
$nodeDir=Join-Path $cache ('node-v26.15.1-win-x64'); Create-Dir $nodeDir
$pnpmDir=Join-Path $cache 'pnpm-12.26.0-native'; Create-Dir $pnpmDir
$node=Join-Path $nodeDir 'node.exe'; $pnpm=Join-Path $pnpmDir 'pnpm.exe'
$nodeBinSha='B1ACE379282A421FDD144E7B4B6870BEC23DABA268F8919E3405B307D7C5500E'
$pnpmBinSha='A121FBE80676CC0C336895792A7A5903C97AD5721BDEF048821966552C3282B9'
function Install-Member([string]$Target,[string]$Expected,[scriptblock]$Extract) {
  if (-not (Test-Path -LiteralPath $Target)) {
    $tmp=Join-Path (Split-Path -Parent $Target) ('.extract-'+[Guid]::NewGuid().ToString('N'))
    try {
      & $Extract $tmp
      if (-not (Match-Digest $tmp 'SHA256' $Expected)) { throw 'Extracted executable digest mismatch.' }
      [IO.File]::Move($tmp,$Target)
    } finally { if (Test-Path -LiteralPath $tmp) { Assert-Ordinary $tmp; Remove-Item -LiteralPath $tmp } }
  }
  if (-not (Match-Digest $Target 'SHA256' $Expected)) { throw 'Existing tool executable digest mismatch; use a new work directory.' }
}
Install-Member $node $nodeBinSha {
  param($Temp)
  $zip=[IO.Compression.ZipFile]::OpenRead($nodeArchive)
  try {
    $members=@($zip.Entries|Where-Object FullName -CEQ 'node-v26.15.1-win-x64/node.exe')
    if ($members.Count -ne 1) { throw 'Pinned ZIP member missing or duplicated.' }
    $input=$members[0].Open(); $output=[IO.File]::Open($Temp,[IO.FileMode]::CreateNew)
    try { $input.CopyTo($output) } finally { $output.Dispose(); $input.Dispose() }
  } finally { $zip.Dispose() }
}
Install-Member $pnpm $pnpmBinSha {
  param($Temp)
  $tar=Join-Path $env:SystemRoot 'System32\tar.exe'
  if (-not (Test-Path -LiteralPath $tar -PathType Leaf)) { throw 'Windows system tar.exe missing; install the official Windows tar feature.' }
  $psi=[Diagnostics.ProcessStartInfo]::new()
  $psi.FileName=$tar; $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true; $psi.RedirectStandardOutput=$true; $psi.RedirectStandardError=$true
  foreach ($arg in @('-xzOf',$pnpmArchive,'package/pnpm.exe')) { $psi.ArgumentList.Add($arg) }
  $proc=[Diagnostics.Process]::Start($psi); $err=$proc.StandardError.ReadToEndAsync()
  $output=[IO.File]::Open($Temp,[IO.FileMode]::CreateNew)
  try { $proc.StandardOutput.BaseStream.CopyTo($output) } finally { $output.Dispose() }
  $proc.WaitForExit()
  if ($proc.ExitCode -ne 0) { throw ('System tar could not extract the pinned pnpm member: '+$err.GetAwaiter().GetResult()) }
}
$params=@{NodeExe=$node;PnpmExe=$pnpm;BuildRoot=(Join-Path $root 'source')}
if ($Fetch -and -not $CheckOnly) { $params.FetchLockedDependencies=$true }
if ($CheckOnly) { $params.CheckOnly=$true }
& (Join-Path $PSScriptRoot 'build-windows.ps1') @params
if (-not $CheckOnly) {
  $manifest=Join-Path $root ('source-build-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')+'.json')
  $outputs=@()
  foreach($dir in @('apps/web/dist','apps/server/dist','apps/desktop/dist-electron')){
    $path=Join-Path $repo $dir
    if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw ('Expected output missing: '+$dir) }
    $items=@(Get-ChildItem -LiteralPath $path -File -Recurse)
    if (-not $items.Count) { throw ('Expected output empty: '+$dir) }
    $outputs+=@{path=$dir;files=$items.Count}
  }
  $commit=$null; $dirty=$null; $untracked=$null
  $git=Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($git -and (Test-Path -LiteralPath (Join-Path $repo '.git'))) {
    $commit=(& $git.Source -c core.longpaths=true -C $repo rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'Cannot determine Git revision.' }
    $state=@(& $git.Source -c core.longpaths=true -C $repo status --porcelain --untracked-files=no)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot determine tracked source state.' }
    $dirty=[bool]$state.Count
    $extra=@(& $git.Source -c core.longpaths=true -C $repo ls-files --others --exclude-standard)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot determine untracked source state.' }; $untracked=[bool]$extra.Count
  }
  $critical=@()
  foreach($rel in @('apps/web/dist/index.html','apps/server/dist/bin.mjs','apps/desktop/dist-electron/main.cjs','apps/desktop/dist-electron/preload.cjs')){
    $p=Join-Path $repo $rel; Assert-DirChain (Split-Path -Parent $p); Assert-Ordinary $p
    $critical+=@{path=$rel;sha256=(Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant()}
  }
  Write-New $manifest (ConvertTo-Json -Depth 4 ([ordered]@{schema=1;status='source-bundle-only';runtime_qualified=$false;node='26.15.1';pnpm='12.26.0';lock_sha256=$lockSha;source_commit=$commit;tracked_dirty=$dirty;untracked_present=$untracked;outputs=$outputs;critical_files=$critical}))
  Write-Output ('Verified source bundle directories. Build receipt: '+$manifest)
}
Write-Output 'No app, model, provider or installer launched. Packaged runtime remains a separate qualification.'
