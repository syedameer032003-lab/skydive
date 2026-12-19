const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

/**
 * Universal local file inspector, validator, converter, headless OpenXML (.docx/.xlsx/.pptx)
 * reader/editor, ZIP archive manager, and dry-run folder organizer.
 */

const CATEGORY_BY_EXT = {
  ".doc": "Documents",
  ".docx": "Documents",
  ".odt": "Documents",
  ".rtf": "Documents",
  ".txt": "Documents",
  ".md": "Documents",
  ".pdf": "PDFs",
  ".xls": "Spreadsheets",
  ".xlsx": "Spreadsheets",
  ".csv": "Spreadsheets",
  ".tsv": "Spreadsheets",
  ".ods": "Spreadsheets",
  ".ppt": "Presentations",
  ".pptx": "Presentations",
  ".odp": "Presentations",
  ".png": "Images",
  ".jpg": "Images",
  ".jpeg": "Images",
  ".webp": "Images",
  ".gif": "Images",
  ".svg": "Images",
  ".bmp": "Images",
  ".mp3": "Audio",
  ".wav": "Audio",
  ".m4a": "Audio",
  ".flac": "Audio",
  ".mp4": "Videos",
  ".mkv": "Videos",
  ".mov": "Videos",
  ".avi": "Videos",
  ".webm": "Videos",
  ".zip": "Archives",
  ".7z": "Archives",
  ".tar": "Archives",
  ".gz": "Archives",
  ".rar": "Archives",
  ".js": "Code",
  ".ts": "Code",
  ".tsx": "Code",
  ".jsx": "Code",
  ".py": "Code",
  ".ps1": "Code",
  ".sql": "Code",
  ".json": "Code",
  ".yaml": "Code",
  ".yml": "Code",
  ".xml": "Code",
  ".html": "Code",
  ".css": "Code",
};

function runCmd(cmd, args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, maxBuffer: 6 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || ""),
          });
          return;
        }
        resolve({ ok: true, stdout: String(stdout || ""), stderr: String(stderr || "") });
      }
    );
  });
}

function runPsEncoded(script, timeoutMs = 20000) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return runCmd(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    timeoutMs
  );
}

async function detectInstalledTools() {
  const check = async (bin) => {
    const cmd = process.platform === "win32" ? "where.exe" : "which";
    const res = await runCmd(cmd, [bin], 4000);
    return res.ok && res.stdout.trim().length > 0;
  };
  const [pandoc, ffmpeg, pdftotext, soffice] = await Promise.all([
    check("pandoc"),
    check("ffmpeg"),
    check("pdftotext"),
    check(process.platform === "win32" ? "soffice.exe" : "soffice"),
  ]);
  return { pandoc, ffmpeg, pdftotext, libreOffice: soffice };
}

function stripXmlTags(xml) {
  return String(xml || "")
    .replace(/<w:p[^>]*>/g, "\n")
    .replace(/<a:p[^>]*>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseCsvLine(line, delim = ",") {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function validateStructuredContent(ext, content) {
  if (ext === ".json") {
    try {
      const parsed = JSON.parse(content);
      const shape = Array.isArray(parsed)
        ? `Array (${parsed.length} items)`
        : typeof parsed === "object" && parsed !== null
          ? `Object (${Object.keys(parsed).length} keys)`
          : typeof parsed;
      return { valid: true, summary: `Valid JSON — ${shape}` };
    } catch (err) {
      return {
        valid: false,
        summary: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
      };
    }
  }
  if (ext === ".csv" || ext === ".tsv") {
    const delim = ext === ".tsv" ? "\t" : ",";
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { valid: true, summary: "Empty CSV/TSV file." };
    const expectedCols = parseCsvLine(lines[0], delim).length;
    const mismatches = lines.filter((l) => parseCsvLine(l, delim).length !== expectedCols).length;
    return {
      valid: mismatches === 0,
      summary: `${lines.length} rows × ${expectedCols} columns${
        mismatches > 0 ? ` (${mismatches} rows have different column counts)` : " (consistent)"
      }`,
    };
  }
  if (ext === ".xml" || ext === ".svg") {
    const cleaned = String(content || "")
      .replace(/<\?[\s\S]*?\?>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
      .replace(/<![A-Z]+[\s\S]*?>/g, "");
    const opens = (cleaned.match(/<([a-zA-Z0-9_:-]+)(\s[^>]*)?(?<!\/)>/g) || []).length;
    const closes = (cleaned.match(/<\/[a-zA-Z0-9_:-]+>/g) || []).length;
    return {
      valid: opens === closes,
      summary: opens === closes ? `Balanced XML tags (${opens})` : `Tag count mismatch: ${opens} opens vs ${closes} closes`,
    };
  }
  return null;
}

async function readOfficeZipXml(filePath, entryName) {
  if (process.platform === "win32") {
    const pB64 = Buffer.from(filePath, "utf8").toString("base64");
    const eB64 = Buffer.from(entryName, "utf8").toString("base64");
    const ps = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pB64}'))
$en = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${eB64}'))
$zip = [System.IO.Compression.ZipFile]::OpenRead($fp)
try {
  $ent = $zip.GetEntry($en)
  if ($null -eq $ent) { Write-Output ""; exit 0 }
  $sr = New-Object System.IO.StreamReader($ent.Open())
  $txt = $sr.ReadToEnd()
  $sr.Dispose()
  [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($txt))
} finally {
  $zip.Dispose()
}
`;
    const res = await runPsEncoded(ps, 12000);
    if (!res.ok) return { ok: false, message: res.stderr || "Failed to read Office XML." };
    const clean = res.stdout.trim();
    if (!clean) return { ok: true, xml: "" };
    return { ok: true, xml: Buffer.from(clean, "base64").toString("utf8") };
  }
  return { ok: false, message: "Headless OpenXML ZIP inspection requires Windows .NET ZipFile." };
}

async function executeFileEngineAction(payload, helpers) {
  const op = String(payload?.operation || "inspect");
  const resolvePath = helpers.resolvePath;
  const checkBlocked = helpers.checkBlocked;
  const backupFile = helpers.backupFile;

  if (op === "detectTools") {
    const tools = await detectInstalledTools();
    return { ok: true, message: "Detected local conversion CLI tools.", tools };
  }

  const rawPath = String(payload?.path || "").trim();
  if (!rawPath) return { ok: false, message: "A file or folder path is required." };
  const targetPath = resolvePath(rawPath);
  const blocked = checkBlocked("folder", targetPath);
  if (blocked) return { ok: false, message: blocked };

  if (op === "inspect") {
    if (!fs.existsSync(targetPath)) {
      return { ok: false, message: `Path not found: ${targetPath}` };
    }
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(targetPath, { withFileTypes: true }).slice(0, 120);
      return {
        ok: true,
        isDirectory: true,
        path: targetPath,
        message: `Folder with ${entries.length} items shown.`,
        entries: entries.map((e) => ({
          name: e.name,
          isDirectory: e.isDirectory(),
          ext: e.isDirectory() ? "" : path.extname(e.name).toLowerCase(),
        })),
      };
    }

    const ext = path.extname(targetPath).toLowerCase();
    const category = CATEGORY_BY_EXT[ext] || "Other";
    let preview = "";
    let validation = null;
    let truncated = false;

    if (ext === ".docx") {
      const xmlRes = await readOfficeZipXml(targetPath, "word/document.xml");
      if (xmlRes.ok && xmlRes.xml) {
        const text = stripXmlTags(xmlRes.xml);
        preview = text.slice(0, 12000);
        truncated = text.length > 12000;
      } else {
        preview = xmlRes.message || "Could not extract .docx preview.";
      }
    } else if (ext === ".xlsx") {
      const xmlRes = await readOfficeZipXml(targetPath, "xl/sharedStrings.xml");
      if (xmlRes.ok && xmlRes.xml) {
        const text = stripXmlTags(xmlRes.xml);
        preview = text.slice(0, 12000);
        truncated = text.length > 12000;
      } else {
        preview = xmlRes.message || "No shared strings found; open in Excel COM to read cells/formulas.";
      }
    } else if (ext === ".pptx") {
      const xmlRes = await readOfficeZipXml(targetPath, "ppt/slides/slide1.xml");
      if (xmlRes.ok && xmlRes.xml) {
        preview = stripXmlTags(xmlRes.xml).slice(0, 8000);
      } else {
        preview = xmlRes.message || "Open in PowerPoint COM to read all slides.";
      }
    } else if (ext === ".pdf") {
      const pdfRes = await runCmd("pdftotext", [targetPath, "-"], 15000);
      if (pdfRes.ok) {
        preview = pdfRes.stdout.slice(0, 12000);
        truncated = pdfRes.stdout.length > 12000;
      } else {
        preview = "PDF text preview needs `pdftotext` (Poppler) or opening via Word COM on Windows.";
      }
    } else if (ext === ".zip") {
      const listRes = await executeFileEngineAction({ operation: "listArchive", path: targetPath }, helpers);
      preview = (listRes.entries || []).slice(0, 60).join("\n") || listRes.message;
    } else if (
      ["Documents", "Spreadsheets", "Code"].includes(category) ||
      stat.size < 256 * 1024
    ) {
      const cap = 65536;
      const len = Math.min(stat.size, cap);
      const buf = Buffer.alloc(len);
      const fd = fs.openSync(targetPath, "r");
      try {
        fs.readSync(fd, buf, 0, len, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (buf.includes(0)) {
        preview = `Binary ${category} file (${Math.round(stat.size / 1024)} KB).`;
      } else {
        preview = buf.toString("utf8");
        truncated = stat.size > cap;
        validation = validateStructuredContent(ext, preview);
      }
    } else {
      preview = `Binary ${category} file (${Math.round(stat.size / 1024)} KB).`;
    }

    return {
      ok: true,
      path: targetPath,
      name: path.basename(targetPath),
      ext,
      category,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      preview,
      truncated,
      validation,
      message: `Inspected ${path.basename(targetPath)} (${category}).`,
    };
  }

  if (op === "docxFindReplace") {
    if (!fs.existsSync(targetPath) || path.extname(targetPath).toLowerCase() !== ".docx") {
      return { ok: false, message: "Target must be an existing .docx file." };
    }
    const find = String(payload?.find || "");
    const replace = String(payload?.replace ?? "");
    if (!find) return { ok: false, message: "Search text is required." };
    if (process.platform !== "win32") {
      return { ok: false, message: "Headless .docx editing requires Windows PowerShell .NET ZipFile." };
    }
    const backupNote = backupFile(targetPath, "docxFindReplace");
    const pB64 = Buffer.from(targetPath, "utf8").toString("base64");
    const fB64 = Buffer.from(find, "utf8").toString("base64");
    const rB64 = Buffer.from(replace, "utf8").toString("base64");
    const ps = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pB64}'))
$findRaw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${fB64}'))
$repRaw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${rB64}'))
$find = $findRaw.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;')
$rep = $repRaw.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;')
$zip = [System.IO.Compression.ZipFile]::Open($fp, 'Update')
$changed = $false
try {
  $ent = $zip.GetEntry('word/document.xml')
  if ($null -eq $ent) { throw "Invalid docx: missing word/document.xml" }
  $sr = New-Object System.IO.StreamReader($ent.Open())
  $xml = $sr.ReadToEnd(); $sr.Dispose()
  if ($xml.Contains($find)) {
    $xml2 = $xml.Replace($find, $rep)
    $ent.Delete()
    $newEnt = $zip.CreateEntry('word/document.xml')
    $sw = New-Object System.IO.StreamWriter($newEnt.Open(), [System.Text.Encoding]::UTF8)
    $sw.Write($xml2); $sw.Dispose()
    $changed = $true
  }
} finally {
  $zip.Dispose()
}
if ($changed) { Write-Output "REPLACED" } else { Write-Output "NO_MATCH" }
`;
    const res = await runPsEncoded(ps, 15000);
    if (!res.ok) return { ok: false, message: res.stderr || "Headless .docx edit failed." };
    const matched = res.stdout.includes("REPLACED");
    return {
      ok: true,
      message: matched
        ? `Updated text inside ${path.basename(targetPath)}.${backupNote}`
        : `No exact match found for "${find}" inside document XML.`,
    };
  }

  if (op === "listArchive") {
    if (!fs.existsSync(targetPath)) return { ok: false, message: `Archive not found: ${targetPath}` };
    if (process.platform === "win32") {
      const pB64 = Buffer.from(targetPath, "utf8").toString("base64");
      const ps = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pB64}'))
$zip = [System.IO.Compression.ZipFile]::OpenRead($fp)
try { $zip.Entries | Select-Object -First 100 | ForEach-Object { $_.FullName } } finally { $zip.Dispose() }
`;
      const res = await runPsEncoded(ps, 12000);
      if (!res.ok) return { ok: false, message: res.stderr || "Failed to list ZIP archive." };
      const entries = res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      return { ok: true, entries, message: `Archive contains ${entries.length} shown item(s).` };
    }
    return { ok: false, message: "Archive listing requires Windows PowerShell .NET ZipFile." };
  }

  if (op === "extractArchive") {
    if (!fs.existsSync(targetPath)) return { ok: false, message: `Archive not found: ${targetPath}` };
    const destPath = payload?.destination
      ? resolvePath(String(payload.destination))
      : targetPath.replace(/\.zip$/i, "");
    const blockedDest = checkBlocked("folder", destPath);
    if (blockedDest) return { ok: false, message: blockedDest };
    if (process.platform === "win32") {
      const pB64 = Buffer.from(targetPath, "utf8").toString("base64");
      const dB64 = Buffer.from(destPath, "utf8").toString("base64");
      const ps = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pB64}'))
$dp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${dB64}'))
$fullDest = [System.IO.Path]::GetFullPath($dp).TrimEnd('\\') + '\\'
$zip = [System.IO.Compression.ZipFile]::OpenRead($fp)
try {
  foreach ($e in $zip.Entries) {
    $cand = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($fullDest, $e.FullName))
    if (-not $cand.StartsWith($fullDest, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Unsafe archive entry blocked: $($e.FullName)"
    }
  }
} finally {
  $zip.Dispose()
}
Expand-Archive -LiteralPath $fp -DestinationPath $dp -Force
Write-Output "OK"
`;
      const res = await runPsEncoded(ps, 30000);
      if (!res.ok) return { ok: false, message: res.stderr || "Failed to extract archive." };
      return { ok: true, message: `Extracted ${path.basename(targetPath)} to ${destPath}` };
    }
    return { ok: false, message: "Archive extraction requires Windows." };
  }

  if (op === "createArchive") {
    if (!fs.existsSync(targetPath)) return { ok: false, message: `Source not found: ${targetPath}` };
    const destPath = payload?.destination
      ? resolvePath(String(payload.destination))
      : `${targetPath}.zip`;
    const blockedDest = checkBlocked("folder", destPath);
    if (blockedDest) return { ok: false, message: blockedDest };
    if (process.platform === "win32") {
      const pB64 = Buffer.from(targetPath, "utf8").toString("base64");
      const dB64 = Buffer.from(destPath, "utf8").toString("base64");
      const ps = `
$fp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${pB64}'))
$dp = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${dB64}'))
Compress-Archive -LiteralPath $fp -DestinationPath $dp -Force
Write-Output "OK"
`;
      const res = await runPsEncoded(ps, 30000);
      if (!res.ok) return { ok: false, message: res.stderr || "Failed to create archive." };
      return { ok: true, message: `Created archive ${destPath}` };
    }
    return { ok: false, message: "Archive creation requires Windows." };
  }

  if (op === "convertFile") {
    if (!fs.existsSync(targetPath)) return { ok: false, message: `File not found: ${targetPath}` };
    const toExtRaw = String(payload?.toFormat || "").trim().toLowerCase().replace(/^\./, "");
    if (!toExtRaw) return { ok: false, message: "Target format (e.g. pdf, docx, html, csv, json, mp3) is required." };
    if (!/^[a-z0-9]{1,10}$/.test(toExtRaw)) {
      return { ok: false, message: "Invalid target format. Use a plain alphanumeric extension such as pdf, docx, csv, or json." };
    }
    const srcExt = path.extname(targetPath).toLowerCase();
    const outPath = payload?.destination
      ? resolvePath(String(payload.destination))
      : path.join(path.dirname(targetPath), `${path.basename(targetPath, srcExt)}.${toExtRaw}`);
    const blockedOut = checkBlocked("folder", outPath);
    if (blockedOut) return { ok: false, message: blockedOut };

    // Pure Node CSV <-> JSON converter (always available offline)
    const MAX_CONVERT_BYTES = 25 * 1024 * 1024;
    if (srcExt === ".csv" && toExtRaw === "json") {
      const sizeBytes = fs.statSync(targetPath).size;
      if (sizeBytes > MAX_CONVERT_BYTES) {
        return { ok: false, message: "CSV file exceeds the 25 MB in-memory conversion limit." };
      }
      const raw = fs.readFileSync(targetPath, "utf8");
      const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const headers = parseCsvLine(lines[0] || "", ",").map((h) => h.trim());
      const rows = lines.slice(1).map((line) => {
        const cols = parseCsvLine(line, ",");
        const obj = {};
        headers.forEach((h, i) => {
          obj[h || `col${i + 1}`] = (cols[i] || "").trim();
        });
        return obj;
      });
      fs.writeFileSync(outPath, JSON.stringify(rows, null, 2), "utf8");
      return { ok: true, message: `Converted ${rows.length} rows to ${outPath}` };
    }
    if (srcExt === ".json" && toExtRaw === "csv") {
      const sizeBytes = fs.statSync(targetPath).size;
      if (sizeBytes > MAX_CONVERT_BYTES) {
        return { ok: false, message: "JSON file exceeds the 25 MB in-memory conversion limit." };
      }
      let rows;
      try {
        rows = JSON.parse(fs.readFileSync(targetPath, "utf8"));
      } catch (err) {
        return {
          ok: false,
          message: `Invalid JSON file: ${err instanceof Error ? err.message : "parse error"}`,
        };
      }
      if (!Array.isArray(rows) || rows.length === 0) {
        return { ok: false, message: "JSON must be a non-empty array of objects to convert to CSV." };
      }
      const headers = Array.from(
        new Set(rows.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))
      );
      if (headers.length === 0) {
        return { ok: false, message: "JSON array items must be objects with at least one key." };
      }
      const esc = (v) => {
        const s = String(v ?? "");
        return /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [
        headers.map(esc).join(","),
        ...rows.map((r) =>
          headers.map((h) => esc(r && typeof r === "object" ? r[h] : "")).join(",")
        ),
      ].join("\n");
      fs.writeFileSync(outPath, csv, "utf8");
      return { ok: true, message: `Converted JSON to ${outPath}` };
    }

    const tools = await detectInstalledTools();
    if (tools.pandoc && [".md", ".txt", ".html", ".docx", ".rtf"].includes(srcExt)) {
      const res = await runCmd("pandoc", [targetPath, "-o", outPath], 30000);
      return res.ok
        ? { ok: true, message: `Converted via Pandoc to ${outPath}` }
        : { ok: false, message: res.stderr || "Pandoc conversion failed." };
    }
    if (tools.libreOffice && [".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".rtf"].includes(srcExt)) {
      const bin = process.platform === "win32" ? "soffice.exe" : "soffice";
      const outDir = path.dirname(outPath);
      const res = await runCmd(
        bin,
        ["--headless", "--convert-to", toExtRaw, "--outdir", outDir, targetPath],
        45000
      );
      if (!res.ok) {
        return { ok: false, message: res.stderr || "LibreOffice conversion failed." };
      }
      const defaultLoOut = path.join(outDir, `${path.basename(targetPath, srcExt)}.${toExtRaw}`);
      if (defaultLoOut.toLowerCase() !== outPath.toLowerCase() && fs.existsSync(defaultLoOut)) {
        try {
          fs.renameSync(defaultLoOut, outPath);
        } catch {
          return { ok: true, message: `Converted via LibreOffice to ${defaultLoOut}` };
        }
      }
      return { ok: true, message: `Converted via LibreOffice to ${outPath}` };
    }
    if (tools.ffmpeg && [".mp3", ".wav", ".m4a", ".mp4", ".mov", ".mkv", ".webm", ".png", ".jpg", ".webp"].includes(srcExt)) {
      const res = await runCmd("ffmpeg", ["-y", "-i", targetPath, outPath], 60000);
      return res.ok
        ? { ok: true, message: `Converted via FFmpeg to ${outPath}` }
        : { ok: false, message: res.stderr || "FFmpeg conversion failed." };
    }
    return {
      ok: false,
      message: `No converter installed for ${srcExt} -> .${toExtRaw}. Install Pandoc (docs), LibreOffice (Office->PDF), or FFmpeg (media/images). CSV<->JSON works built-in.`,
    };
  }

  if (op === "organizeFolder") {
    if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isDirectory()) {
      return { ok: false, message: `Directory not found: ${targetPath}` };
    }
    const dryRun = payload?.dryRun !== false;
    const entries = fs.readdirSync(targetPath, { withFileTypes: true });
    const plan = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      const category = CATEGORY_BY_EXT[ext] || "Other";
      const from = path.join(targetPath, ent.name);
      const toDir = path.join(targetPath, category);
      const to = path.join(toDir, ent.name);
      plan.push({ file: ent.name, category, from, to });
    }
    if (plan.length === 0) {
      return { ok: true, plan: [], message: "No top-level files to organize in this folder." };
    }
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        plan,
        message: `Dry-run plan: ${plan.length} file(s) would be organized into category subfolders.`,
      };
    }
    let moved = 0;
    const skipped = [];
    for (const item of plan) {
      try {
        fs.mkdirSync(path.dirname(item.to), { recursive: true });
        if (!fs.existsSync(item.to)) {
          fs.renameSync(item.from, item.to);
          moved++;
        } else {
          skipped.push(item.file);
        }
      } catch {
        skipped.push(item.file);
      }
    }
    const skipNote = skipped.length > 0 ? ` (${skipped.length} skipped/locked.)` : "";
    return {
      ok: true,
      dryRun: false,
      plan,
      message: `Organized ${moved} file(s) into category subfolders inside ${targetPath}.${skipNote}`,
    };
  }

  return { ok: false, message: `Unknown file engine operation: ${op}` };
}

module.exports = {
  executeFileEngineAction,
  validateStructuredContent,
  detectInstalledTools,
};
