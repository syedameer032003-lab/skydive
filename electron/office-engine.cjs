const { spawn } = require("child_process");

/**
 * Persistent warm STA PowerShell worker dedicated to Microsoft Office COM automation
 * (Word, Excel, PowerPoint, Outlook, and File Explorer selection).
 *
 * Uses Base64-encoded JSON over stdin/stdout so user text never gets interpolated
 * directly into PowerShell source code.
 */

let staWorker = null;
let staBuffer = "";
let staReqSeq = 0;
const staPending = new Map();

const WARM_OFFICE_WORKER_SCRIPT = `
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Get-RunningCom([string]$progId) {
  try { return [System.Runtime.InteropServices.Marshal]::GetActiveObject($progId) } catch { return $null }
}

function Get-OrCreateCom([string]$progId, [bool]$visible = $true) {
  $app = Get-RunningCom $progId
  if ($null -eq $app) {
    $app = New-Object -ComObject $progId
    try { $app.Visible = $visible } catch {}
  }
  return $app
}

function Check-ExcelErrors($values) {
  $errors = @()
  if ($null -eq $values) { return $errors }
  $errCodes = @("-2146826281","-2146826246","-2146826252","-2146826259","-2146826265","-2146826273","-2146826288","#REF!","#DIV/0!","#VALUE!","#NAME?","#N/A","#NUM!","#NULL!")
  if ($values -is [System.Array]) {
    $rows = $values.GetLength(0)
    $cols = if ($values.Rank -ge 2) { $values.GetLength(1) } else { 1 }
    for ($r = 1; $r -le $rows; $r++) {
      for ($c = 1; $c -le $cols; $c++) {
        $v = if ($values.Rank -ge 2) { $values.GetValue($r, $c) } else { $values.GetValue($r - 1) }
        if ($null -ne $v) {
          $s = "$v"
          if ($errCodes -contains $s) {
            $errors += "R$($r)C$($c): $s"
          }
        }
      }
    }
  } else {
    $s = "$values"
    if ($errCodes -contains $s) { $errors += $s }
  }
  return $errors
}

function Convert-RangeToRows($val) {
  $rowsOut = @()
  if ($null -eq $val) { return $rowsOut }
  if ($val -is [System.Array] -and $val.Rank -eq 2) {
    $lb0 = $val.GetLowerBound(0); $ub0 = $val.GetUpperBound(0)
    $lb1 = $val.GetLowerBound(1); $ub1 = $val.GetUpperBound(1)
    for ($r = $lb0; $r -le $ub0; $r++) {
      $row = @()
      for ($c = $lb1; $c -le $ub1; $c++) {
        $cell = $val.GetValue($r, $c)
        $row += if ($null -eq $cell) { "" } else { "$cell" }
      }
      $rowsOut += ,$row
    }
  } else {
    $rowsOut += ,@("$val")
  }
  return $rowsOut
}

function Handle-OfficeRequest($req) {
  $target = "$($req.target)"
  $op = "$($req.op)"
  $a = $req.args

  if ($target -eq "context") {
    $ctx = @{ word = $null; excel = $null; powerpoint = $null; explorerSelection = @() }
    $w = Get-RunningCom "Word.Application"
    if ($null -ne $w -and $w.Documents.Count -gt 0) {
      $doc = $w.ActiveDocument
      $selText = ""
      try { $selText = "$($w.Selection.Text)".Trim() } catch {}
      $ctx.word = @{
        document = "$($doc.Name)"
        path = "$($doc.FullName)"
        selection = if ($selText.Length -gt 1200) { $selText.Substring(0, 1200) } else { $selText }
        trackRevisions = [bool]$doc.TrackRevisions
      }
    }
    $ex = Get-RunningCom "Excel.Application"
    if ($null -ne $ex -and $ex.Workbooks.Count -gt 0) {
      $wb = $ex.ActiveWorkbook
      $ws = $ex.ActiveSheet
      $selAddr = ""
      $selRows = @()
      try {
        $rng = $ex.Selection
        $selAddr = "$($rng.Address($false, $false))"
        if ($rng.Cells.Count -le 100) {
          $selRows = Convert-RangeToRows $rng.Value2
        }
      } catch {}
      $ctx.excel = @{
        workbook = "$($wb.Name)"
        path = "$($wb.FullName)"
        sheet = "$($ws.Name)"
        selectedAddress = $selAddr
        selectedPreview = $selRows
      }
    }
    $pp = Get-RunningCom "PowerPoint.Application"
    if ($null -ne $pp -and $pp.Presentations.Count -gt 0) {
      $pres = $pp.ActivePresentation
      $idx = 0
      try { $idx = [int]$pp.ActiveWindow.View.Slide.SlideIndex } catch {}
      $ctx.powerpoint = @{
        presentation = "$($pres.Name)"
        path = "$($pres.FullName)"
        slideCount = [int]$pres.Slides.Count
        activeSlide = $idx
      }
    }
    try {
      $shell = New-Object -ComObject Shell.Application
      $files = @()
      foreach ($win in $shell.Windows()) {
        try {
          if ($win.Document -and $win.Document.SelectedItems) {
            foreach ($it in $win.Document.SelectedItems()) {
              $files += "$($it.Path)"
            }
          }
        } catch {}
      }
      $ctx.explorerSelection = @($files | Select-Object -Unique -First 25)
    } catch {}
    return @{ ok = $true; message = "Captured live Office context."; data = $ctx }
  }

  if ($target -eq "word") {
    if ($op -eq "createDocument") {
      $w = Get-OrCreateCom "Word.Application" $true
      $doc = $w.Documents.Add()
      if ($a.title) {
        $w.Selection.Style = "Heading 1"
        $w.Selection.TypeText("$($a.title)")
        $w.Selection.TypeParagraph()
        $w.Selection.Style = "Normal"
      }
      if ($a.body) { $w.Selection.TypeText("$($a.body)") }
      if ($a.savePath) { $doc.SaveAs2("$($a.savePath)") }
      return @{ ok = $true; message = "Created Word document '$($doc.Name)'." }
    }
    $w = Get-RunningCom "Word.Application"
    if ($null -eq $w -or $w.Documents.Count -eq 0) {
      if ($a.filePath -and (Test-Path "$($a.filePath)")) {
        $w = Get-OrCreateCom "Word.Application" $true
        $doc = $w.Documents.Open("$($a.filePath)")
      } else {
        return @{ ok = $false; message = "No active Word document open. Open a document in Word or provide a file path." }
      }
    } else {
      $doc = $w.ActiveDocument
    }

    if ($op -eq "readDocument") {
      $txt = "$($doc.Content.Text)"
      $capped = if ($txt.Length -gt 8000) { $txt.Substring(0, 8000) } else { $txt }
      return @{
        ok = $true
        message = "Read Word document '$($doc.Name)' ($($doc.Words.Count) words, $($doc.Tables.Count) tables)."
        data = @{
          name = "$($doc.Name)"
          path = "$($doc.FullName)"
          words = [int]$doc.Words.Count
          tables = [int]$doc.Tables.Count
          trackRevisions = [bool]$doc.TrackRevisions
          text = $capped
          truncated = ($txt.Length -gt 8000)
        }
      }
    }
    if ($op -eq "insertText") {
      $text = "$($a.text)"
      if ("$($a.position)" -eq "end") {
        $rng = $doc.Content
        $rng.Collapse(0)
        $rng.InsertAfter($text)
      } else {
        $w.Selection.TypeText($text)
      }
      return @{ ok = $true; message = "Inserted $($text.Length) chars into '$($doc.Name)'." }
    }
    if ($op -eq "replaceText") {
      $find = "$($a.find)"
      $rep = "$($a.replace)"
      $matchCase = [bool]$a.matchCase
      $rng = $doc.Content
      $f = $rng.Find
      $f.ClearFormatting()
      $f.Replacement.ClearFormatting()
      $ok = $f.Execute($find, $matchCase, $false, $false, $false, $false, $true, 1, $false, $rep, 2)
      return @{ ok = $true; message = if ($ok) { "Replaced '$find' in '$($doc.Name)'." } else { "No matches found for '$find'." } }
    }
    if ($op -eq "setTrackChanges") {
      $enabled = [bool]$a.enabled
      $doc.TrackRevisions = $enabled
      return @{ ok = $true; message = "Track Changes set to $enabled on '$($doc.Name)'." }
    }
    if ($op -eq "exportPdf") {
      if ($a.outputPath) {
        $outPath = "$($a.outputPath)"
      } else {
        $rawFull = "$($doc.FullName)"
        if ([System.IO.Path]::IsPathRooted($rawFull)) {
          $outPath = [System.IO.Path]::ChangeExtension($rawFull, ".pdf")
        } else {
          $desk = [Environment]::GetFolderPath('Desktop')
          $base = [System.IO.Path]::ChangeExtension([System.IO.Path]::GetFileName("$($doc.Name)"), ".pdf")
          $outPath = [System.IO.Path]::Combine($desk, $base)
        }
      }
      if (-not $outPath) { return @{ ok = $false; message = "Save the document first or provide an output PDF path." } }
      $doc.ExportAsFixedFormat($outPath, 17)
      return @{ ok = $true; message = "Exported Word PDF to $outPath" }
    }
    return @{ ok = $false; message = "Unknown Word operation: $op" }
  }

  if ($target -eq "excel") {
    $ex = Get-RunningCom "Excel.Application"
    if ($null -eq $ex -or $ex.Workbooks.Count -eq 0) {
      if ($a.filePath -and (Test-Path "$($a.filePath)")) {
        $ex = Get-OrCreateCom "Excel.Application" $true
        $wb = $ex.Workbooks.Open("$($a.filePath)")
      } else {
        return @{ ok = $false; message = "No active Excel workbook open. Open Excel or provide a file path." }
      }
    } else {
      $wb = $ex.ActiveWorkbook
    }
    $sheetName = if ($a.sheet) { "$($a.sheet)" } else { "$($ex.ActiveSheet.Name)" }
    try {
      $ws = $wb.Worksheets.Item($sheetName)
    } catch {
      if ($a.sheet) {
        return @{ ok = $false; message = "Worksheet '$sheetName' was not found in '$($wb.Name)'." }
      }
      $ws = $ex.ActiveSheet
    }

    if ($op -eq "status") {
      $sheets = @()
      foreach ($s in $wb.Worksheets) { $sheets += "$($s.Name)" }
      $selAddr = ""
      try { $selAddr = "$($ex.Selection.Address($false, $false))" } catch {}
      return @{
        ok = $true
        message = "Workbook '$($wb.Name)' active sheet '$($ws.Name)'."
        data = @{ workbook = "$($wb.Name)"; path = "$($wb.FullName)"; activeSheet = "$($ws.Name)"; sheets = $sheets; selectedAddress = $selAddr }
      }
    }
    if ($op -eq "readRange") {
      $addr = if ($a.range) { "$($a.range)" } else { "$($ex.Selection.Address($false, $false))" }
      $rng = $ws.Range($addr)
      $vals = Convert-RangeToRows $rng.Value2
      $forms = Convert-RangeToRows $rng.Formula
      $errs = Check-ExcelErrors $rng.Value2
      return @{
        ok = $true
        message = "Read $sheetName!$addr ($(($vals).Count) rows).$(if ($errs.Count -gt 0) { ' Formula errors: ' + ($errs -join ', ') } else { '' })"
        data = @{ sheet = $sheetName; range = $addr; values = $vals; formulas = $forms; errors = $errs }
      }
    }
    if ($op -eq "writeRange") {
      $addr = "$($a.range)"
      $rows = $a.values
      if (-not $addr -or $null -eq $rows -or $rows.Count -eq 0) {
        return @{ ok = $false; message = "range and non-empty 2D values array are required." }
      }
      $rCount = $rows.Count
      $cCount = 0
      foreach ($r in $rows) { if ($null -ne $r -and $r.Count -gt $cCount) { $cCount = $r.Count } }
      if ($cCount -le 0) {
        return @{ ok = $false; message = "Rows must contain at least one column." }
      }
      $arr = New-Object 'object[,]' $rCount, $cCount
      for ($r = 0; $r -lt $rCount; $r++) {
        for ($c = 0; $c -lt $cCount; $c++) {
          $rowItem = $rows[$r]
          $arr[$r, $c] = if ($null -ne $rowItem -and $c -lt $rowItem.Count) { $rowItem[$c] } else { "" }
        }
      }
      $startCell = $ws.Range($addr).Cells.Item(1, 1)
      $dest = $startCell.Resize($rCount, $cCount)
      $dest.Value2 = $arr
      try { $ws.Calculate() } catch {}
      $errs = Check-ExcelErrors $dest.Value2
      if ($a.autoFit) { try { $dest.EntireColumn.AutoFit() | Out-Null } catch {} }
      $errNote = if ($errs.Count -gt 0) { " WARNING formula errors detected: $($errs -join ', ')" } else { " Verified: 0 formula errors." }
      return @{
        ok = $true
        message = "Wrote $($rCount)x$($cCount) to $sheetName!$($dest.Address($false,$false)).$errNote"
        data = @{ range = "$($dest.Address($false,$false))"; errors = $errs }
      }
    }
    if ($op -eq "formatRange") {
      $addr = if ($a.range) { "$($a.range)" } else { "$($ex.Selection.Address($false, $false))" }
      $rng = $ws.Range($addr)
      if ($null -ne $a.bold) { $rng.Font.Bold = [bool]$a.bold }
      if ($a.numberFormat) { $rng.NumberFormat = "$($a.numberFormat)" }
      if ($a.autoFit) { $rng.EntireColumn.AutoFit() | Out-Null }
      return @{ ok = $true; message = "Formatted $sheetName!$addr." }
    }
    if ($op -eq "createChart") {
      $addr = if ($a.range) { "$($a.range)" } else { "$($ex.Selection.Address($false, $false))" }
      $rng = $ws.Range($addr)
      $ch = $ws.Shapes.AddChart2(-1, 51).Chart
      $ch.SetSourceData($rng)
      if ($a.title) {
        $ch.HasTitle = $true
        $ch.ChartTitle.Text = "$($a.title)"
      }
      return @{ ok = $true; message = "Created chart from $sheetName!$addr." }
    }
    if ($op -eq "exportPdf") {
      if ($a.outputPath) {
        $outPath = "$($a.outputPath)"
      } else {
        $rawFull = "$($wb.FullName)"
        if ([System.IO.Path]::IsPathRooted($rawFull)) {
          $outPath = [System.IO.Path]::ChangeExtension($rawFull, ".pdf")
        } else {
          $desk = [Environment]::GetFolderPath('Desktop')
          $base = [System.IO.Path]::ChangeExtension([System.IO.Path]::GetFileName("$($wb.Name)"), ".pdf")
          $outPath = [System.IO.Path]::Combine($desk, $base)
        }
      }
      if (-not $outPath) { return @{ ok = $false; message = "Save the workbook first or provide an output PDF path." } }
      $ws.ExportAsFixedFormat(0, $outPath)
      return @{ ok = $true; message = "Exported Excel sheet PDF to $outPath" }
    }
    return @{ ok = $false; message = "Unknown Excel operation: $op" }
  }

  if ($target -eq "powerpoint") {
    $pp = Get-RunningCom "PowerPoint.Application"
    if ($null -eq $pp -or $pp.Presentations.Count -eq 0) {
      if ($a.filePath -and (Test-Path "$($a.filePath)")) {
        $pp = Get-OrCreateCom "PowerPoint.Application" $true
        $pres = $pp.Presentations.Open("$($a.filePath)")
      } else {
        return @{ ok = $false; message = "No active PowerPoint presentation open. Open PowerPoint or provide a file path." }
      }
    } else {
      $pres = $pp.ActivePresentation
    }

    if ($op -eq "readSlides") {
      $slidesOut = @()
      foreach ($sl in $pres.Slides) {
        $texts = @()
        foreach ($sh in $sl.Shapes) {
          if ($sh.HasTextFrame -eq -1 -and $sh.TextFrame.HasText -eq -1) {
            $t = "$($sh.TextFrame.TextRange.Text)".Trim()
            if ($t) { $texts += $t }
          }
        }
        $notes = ""
        try { $notes = "$($sl.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text)".Trim() } catch {}
        $slidesOut += @{
          index = [int]$sl.SlideIndex
          title = if ($texts.Count -gt 0) { $texts[0] } else { "(Slide $($sl.SlideIndex))" }
          body = if ($texts.Count -gt 1) { ($texts[1..($texts.Count-1)] -join "\`n") } else { "" }
          notes = $notes
        }
      }
      return @{
        ok = $true
        message = "Read $($slidesOut.Count) slides from '$($pres.Name)'."
        data = @{ name = "$($pres.Name)"; path = "$($pres.FullName)"; slides = $slidesOut }
      }
    }
    if ($op -eq "addSlide") {
      $newIdx = [int]$pres.Slides.Count + 1
      $sl = $pres.Slides.Add($newIdx, 2) # ppLayoutText
      if ($a.title -and $sl.Shapes.HasTitle -eq -1) { $sl.Shapes.Title.TextFrame.TextRange.Text = "$($a.title)" }
      if ($a.body -and $sl.Shapes.Placeholders.Count -ge 2) { $sl.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "$($a.body)" }
      if ($a.notes) {
        try { $sl.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "$($a.notes)" } catch {}
      }
      return @{ ok = $true; message = "Added slide #$newIdx '$($a.title)'." }
    }
    if ($op -eq "updateSlide") {
      $idx = [int]$a.slideIndex
      if ($idx -lt 1 -or $idx -gt $pres.Slides.Count) {
        return @{ ok = $false; message = "Invalid slide index: $idx" }
      }
      $sl = $pres.Slides.Item($idx)
      if ($null -ne $a.title -and $sl.Shapes.HasTitle -eq -1) {
        $sl.Shapes.Title.TextFrame.TextRange.Text = "$($a.title)"
      }
      if ($null -ne $a.body) {
        $updatedBody = $false
        if ($sl.Shapes.Placeholders.Count -ge 2) {
          try {
            $ph2 = $sl.Shapes.Placeholders.Item(2)
            if ($ph2.HasTextFrame -eq -1) {
              $ph2.TextFrame.TextRange.Text = "$($a.body)"
              $updatedBody = $true
            }
          } catch {}
        }
        if (-not $updatedBody) {
          foreach ($sh in $sl.Shapes) {
            if ($sh.HasTextFrame -eq -1 -and (-not ($sl.Shapes.HasTitle -eq -1 -and $sh.Id -eq $sl.Shapes.Title.Id))) {
              $sh.TextFrame.TextRange.Text = "$($a.body)"
              $updatedBody = $true
              break
            }
          }
        }
        if (-not $updatedBody) {
          $tb = $sl.Shapes.AddTextbox(1, 54, 140, 612, 320)
          $tb.TextFrame.TextRange.Text = "$($a.body)"
        }
      }
      if ($null -ne $a.notes) {
        try { $sl.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = "$($a.notes)" } catch {}
      }
      return @{ ok = $true; message = "Updated slide #$idx." }
    }
    if ($op -eq "replaceText") {
      $find = "$($a.find)"
      $rep = "$($a.replace)"
      if (-not $find) {
        return @{ ok = $false; message = "Search text is required." }
      }
      $count = 0
      foreach ($sl in $pres.Slides) {
        foreach ($sh in $sl.Shapes) {
          if ($sh.HasTextFrame -eq -1 -and $sh.TextFrame.HasText -eq -1) {
            $tr = $sh.TextFrame.TextRange
            $old = "$($tr.Text)"
            if ($old.Contains($find)) {
              $tr.Text = $old.Replace($find, $rep)
              $count++
            }
          }
        }
      }
      return @{ ok = $true; message = "Replaced '$find' across $count shape(s)." }
    }
    if ($op -eq "slideShow") {
      $act = "$($a.action)"
      if ($act -eq "start") {
        $pres.SlideShowSettings.Run() | Out-Null
        return @{ ok = $true; message = "Started slide show." }
      }
      $ssw = $null
      try { $ssw = $pres.SlideShowWindow } catch { $ssw = $null }
      if ($null -ne $ssw) {
        if ($act -eq "next") { $ssw.View.Next() }
        elseif ($act -eq "prev") { $ssw.View.Previous() }
        elseif ($act -eq "stop") { $ssw.View.Exit() }
        return @{ ok = $true; message = "Slide show action '$act' executed." }
      }
      return @{ ok = $false; message = "Slide show is not currently running." }
    }
    if ($op -eq "exportPdf") {
      if ($a.outputPath) {
        $outPath = "$($a.outputPath)"
      } else {
        $rawFull = "$($pres.FullName)"
        if ([System.IO.Path]::IsPathRooted($rawFull)) {
          $outPath = [System.IO.Path]::ChangeExtension($rawFull, ".pdf")
        } else {
          $desk = [Environment]::GetFolderPath('Desktop')
          $base = [System.IO.Path]::ChangeExtension([System.IO.Path]::GetFileName("$($pres.Name)"), ".pdf")
          $outPath = [System.IO.Path]::Combine($desk, $base)
        }
      }
      if (-not $outPath) { return @{ ok = $false; message = "Save the presentation first or provide an output PDF path." } }
      $pres.SaveAs($outPath, 32) # ppSaveAsPDF
      return @{ ok = $true; message = "Exported PowerPoint PDF to $outPath" }
    }
    return @{ ok = $false; message = "Unknown PowerPoint operation: $op" }
  }

  return @{ ok = $false; message = "Unknown Office target: $target" }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $reqId = ""
  try {
    $raw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($line.Trim()))
    $req = $raw | ConvertFrom-Json
    $reqId = "$($req.id)"
    $res = Handle-OfficeRequest $req
    $res["id"] = $reqId
    $json = $res | ConvertTo-Json -Depth 6 -Compress
    $b64 = [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json))
    [Console]::Out.WriteLine("SKYDIVE_OFFICE:$b64")
    [Console]::Out.Flush()
  } catch {
    $errObj = @{ id = $reqId; ok = $false; message = $_.Exception.Message }
    $json = $errObj | ConvertTo-Json -Compress
    $b64 = [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json))
    [Console]::Out.WriteLine("SKYDIVE_OFFICE:$b64")
    [Console]::Out.Flush()
  }
}
`;

function resetOfficeWorker() {
  if (staWorker) {
    try {
      staWorker.kill();
    } catch {
      // Ignore kill errors
    }
    staWorker = null;
  }
  staBuffer = "";
  for (const entry of staPending.values()) {
    clearTimeout(entry.timer);
    entry.resolve({ ok: false, message: "Office COM worker reset." });
  }
  staPending.clear();
}

function ensureOfficeWorker() {
  if (process.platform !== "win32") return null;
  if (staWorker && !staWorker.killed && staWorker.exitCode === null) return staWorker;

  const encoded = Buffer.from(WARM_OFFICE_WORKER_SCRIPT, "utf16le").toString("base64");
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }
  );

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    staBuffer += chunk;
    const lines = staBuffer.split(/\r?\n/);
    staBuffer = lines.pop() || "";
    for (const line of lines) {
      const idx = line.indexOf("SKYDIVE_OFFICE:");
      if (idx === -1) continue;
      const b64 = line.slice(idx + "SKYDIVE_OFFICE:".length).trim();
      try {
        const json = Buffer.from(b64, "base64").toString("utf8");
        const parsed = JSON.parse(json);
        const pending = staPending.get(String(parsed.id || ""));
        if (pending) {
          clearTimeout(pending.timer);
          staPending.delete(String(parsed.id || ""));
          delete parsed.id;
          pending.resolve(parsed);
        }
      } catch {
        // Ignore malformed frame
      }
    }
  });

  // Drain stderr so COM warnings never fill the pipe buffer and stall the worker
  child.stderr.resume();

  child.on("error", (err) => {
    staWorker = null;
    for (const entry of staPending.values()) {
      clearTimeout(entry.timer);
      entry.resolve({
        ok: false,
        message: err instanceof Error ? err.message : "Failed to start Office COM worker.",
      });
    }
    staPending.clear();
  });

  child.on("exit", () => {
    staWorker = null;
    for (const entry of staPending.values()) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, message: "Office COM worker exited unexpectedly." });
    }
    staPending.clear();
  });

  staWorker = child;
  return staWorker;
}

function sendOfficeCommand(target, op, args = {}, timeoutMs = 20000) {
  if (process.platform !== "win32") {
    return Promise.resolve({
      ok: false,
      message:
        "Native Microsoft Office COM control (Word, Excel, PowerPoint, Explorer) requires Windows with Office installed.",
    });
  }
  const worker = ensureOfficeWorker();
  if (!worker || !worker.stdin) {
    return Promise.resolve({
      ok: false,
      message: "Could not start the Windows Office COM worker.",
    });
  }
  const id = `off-${++staReqSeq}-${Date.now()}`;
  const payload = Buffer.from(
    JSON.stringify({ id, target, op, args }),
    "utf8"
  ).toString("base64");

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      staPending.delete(id);
      resolve({
        ok: false,
        message: `Office COM request (${target}.${op}) timed out after ${Math.round(
          timeoutMs / 1000
        )}s.`,
      });
    }, timeoutMs);
    staPending.set(id, { resolve, timer });
    try {
      worker.stdin.write(`${payload}\n`);
    } catch (err) {
      clearTimeout(timer);
      staPending.delete(id);
      resolve({
        ok: false,
        message: err instanceof Error ? err.message : "Failed to send Office COM request.",
      });
    }
  });
}

module.exports = {
  sendOfficeCommand,
  resetOfficeWorker,
};
