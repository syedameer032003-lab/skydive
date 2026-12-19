// Automatic speech-to-text & quick-prompt typo normalizer.
// Preserves file paths, URLs, CLI flags, and code-like tokens verbatim.

const PHRASE_FIXES: Array<[RegExp, string]> = [
  [/\bpower\s+shell\b/gi, "PowerShell"],
  [/\bvs\s+code\b/gi, "VS Code"],
  [/\bgit\s+hub\b/gi, "GitHub"],
  [/\bnode\s+js\b/gi, "Node.js"],
  [/\btype\s+script\b/gi, "TypeScript"],
  [/\bjava\s+script\b/gi, "JavaScript"],
  [/\bsky\s+dive\b/gi, "Skydive"],
  [/\bnote\s+pad\b/gi, "Notepad"],
  [/\byou\s+tube\b/gi, "YouTube"],
  [/\bwin\s+unpacked\b/gi, "win-unpacked"],
  [/\bcontrol\s+shift\b/gi, "Ctrl+Shift"],
  [/\bcontrol\s+alt\b/gi, "Ctrl+Alt"],
];

const WORD_FIXES: Record<string, string> = {
  teh: "the",
  adn: "and",
  taht: "that",
  waht: "what",
  wiht: "with",
  htat: "that",
  nad: "and",
  foucussed: "focused",
  focussed: "focused",
  foucssed: "focused",
  premissions: "permissions",
  premission: "permission",
  permisions: "permissions",
  permision: "permission",
  moniter: "monitor",
  monitered: "monitored",
  monitering: "monitoring",
  auomatically: "automatically",
  automatcally: "automatically",
  automaticly: "automatically",
  automaticaly: "automatically",
  strenthen: "strengthen",
  strenghten: "strengthen",
  unnessarily: "unnecessarily",
  unnecesarily: "unnecessarily",
  sapatatw: "separate",
  seperate: "separate",
  inspirted: "inspired",
  mske: "make",
  mkae: "make",
  commnads: "commands",
  comand: "command",
  comands: "commands",
  terminla: "terminal",
  windos: "Windows",
  poweshell: "PowerShell",
  powershel: "PowerShell",
  vscode: "VS Code",
  github: "GitHub",
  becuase: "because",
  beacuse: "because",
  recieve: "receive",
  occured: "occurred",
  definately: "definitely",
  definitly: "definitely",
  enviroment: "environment",
  proccess: "process",
  proces: "process",
  succesfully: "successfully",
  succesful: "successful",
  errror: "error",
  eror: "error",
  erors: "errors",
  im: "I'm",
  dont: "don't",
  cant: "can't",
  wont: "won't",
  didnt: "didn't",
  doesnt: "doesn't",
  isnt: "isn't",
  arent: "aren't",
  shouldnt: "shouldn't",
  wouldnt: "wouldn't",
  couldnt: "couldn't",
  havent: "haven't",
  hasnt: "hasn't",
  wasnt: "wasn't",
  werent: "weren't",
  youre: "you're",
  theyre: "they're",
  thats: "that's",
  whats: "what's",
  wheres: "where's",
  heres: "here's",
  theres: "there's",
};

function matchCase(source: string, replacement: string): string {
  // Preserve explicit brand casing (e.g. PowerShell, GitHub, I'm, VS Code)
  if (/[A-Z]/.test(replacement)) return replacement;
  if (source.length > 1 && source === source.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export function cleanSpeechTranscript(raw: string): string {
  if (!raw || !raw.trim()) return raw;

  let text = raw.replace(/\s+/g, " ");

  // Apply multi-word phrase normalizations first
  for (const [pattern, replacement] of PHRASE_FIXES) {
    text = text.replace(pattern, replacement);
  }

  // Token-wise typo repair (skips paths, URLs, flags, and code-like tokens)
  const tokens = text.split(" ");
  const cleaned = tokens.map((tok) => {
    if (!tok) return tok;
    if (
      tok.includes("\\") ||
      tok.includes("/") ||
      tok.includes("://") ||
      tok.includes("_") ||
      tok.includes("=") ||
      tok.startsWith("-") ||
      /^`.*`$/.test(tok)
    ) {
      return tok;
    }

    const match = tok.match(/^([("'[{]*)(.+?)([)"'\]}.,!?;:]*)$/);
    if (!match) return tok;
    const [, lead, core, trail] = match;
    const lower = core.toLowerCase();

    if (lower === "i") {
      return `${lead}I${trail}`;
    }

    const fix = WORD_FIXES[lower];
    if (fix) {
      return `${lead}${matchCase(core, fix)}${trail}`;
    }

    return tok;
  });

  // Remove immediate duplicate word stutters from speech recognition ("the the" -> "the")
  const deduped: string[] = [];
  for (const tok of cleaned) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.toLowerCase() === tok.toLowerCase() &&
      /^[a-zA-Z']+$/.test(tok)
    ) {
      continue;
    }
    deduped.push(tok);
  }

  return deduped.join(" ");
}
