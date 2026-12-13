# Update TOC and all fields in a .docx via Word/WPS COM, then save in place.
# Invoked by mdword after md -> docx so the table of contents already has page numbers
# (mdword itself never paginates; only a real layout engine can fill those in).
# NOTE: keep this file ASCII-only - PowerShell 5.1 reads a BOM-less .ps1 as ANSI,
#       so non-ASCII comments would corrupt the script.
param([Parameter(Mandatory = $true)][string]$Path)
$ErrorActionPreference = 'Stop'
$word = $null
$doc = $null
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($Path, $false, $false)
  # 1) main-story fields + TOC; TOC entry count changes page count, so run it twice
  $doc.Fields.Update() | Out-Null
  $doc.Repaginate()
  foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
  $doc.Repaginate()
  foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
  # 2) header/footer fields must come last: Document.Fields does not cover them,
  #    and they must see the final page count or "N pages" stays stale
  foreach ($section in $doc.Sections) {
    for ($i = 1; $i -le $section.Headers.Count; $i++) {
      try { $section.Headers.Item($i).Range.Fields.Update() | Out-Null } catch { }
    }
    for ($i = 1; $i -le $section.Footers.Count; $i++) {
      try { $section.Footers.Item($i).Range.Fields.Update() | Out-Null } catch { }
    }
  }
  $doc.Save()
  Write-Output ('OK pages=' + $doc.ComputeStatistics(2))
}
catch {
  Write-Output ('ERR ' + $_.Exception.Message)
}
finally {
  if ($doc -ne $null) { try { $doc.Close(0) } catch { } }
  if ($word -ne $null) { try { $word.Quit() } catch { } }
}
