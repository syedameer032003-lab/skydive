import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { WebSocket, WebSocketServer } from "ws";
import {
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Type,
} from "@google/genai";

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

function getLiveAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    apiVersion: "v1beta",
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

const DEFAULT_SYSTEM_INSTRUCTION =
  "You are Skydive, an autonomous Windows God Mode desktop assistant running in an elevated always-on-top overlay. You can hear the user via microphone and see frames from their shared Windows screen. Execute workflows using PowerShell/CMD commands (runShell), process and window management (manageProcess), local file operations with automatic backups (fileSystemOp), native Windows UI Automation by element name (uiAutomation), active window text extraction (ocrActiveWindow), hardware/OS controls (systemControl), GUI input (proposeDesktopAction), Windows clipboard (clipboardAction), multi-step checklists (proposeTaskPlan), visual screen pointers (annotateScreen), persistent long-term memory (memoryAction), local Outlook fallback (outlookAction), live Microsoft Office COM automation (officeContext, officeWord, officeExcel, officePowerPoint), universal local file engine (universalFile for inspect/validate/.docx XML edit/ZIP/convert/dry-run organize), and connected Google Workspace tools (workspaceGmail, workspaceCalendar, workspaceTasks, workspaceDrive, workspaceDocs, workspaceSheets). Always read officeContext or the target file first before editing, and explain briefly before mutating external Workspace, Outlook, Office documents, or local files—the app will show a confirmation card for mutations.";

const annotateScreenTool: FunctionDeclaration = {
  name: "annotateScreen",
  description:
    "Draw a visual highlight, circle, box, or pointer arrow with a short label directly on the user's shared screen (0-1000 normalized coordinates) to point out UI elements.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      shape: {
        type: Type.STRING,
        description: "One of: circle, box, arrow",
      },
      x: {
        type: Type.NUMBER,
        description: "Left/anchor X coordinate from 0 to 1000",
      },
      y: {
        type: Type.NUMBER,
        description: "Top/anchor Y coordinate from 0 to 1000",
      },
      width: {
        type: Type.NUMBER,
        description: "Box/circle width from 20 to 1000 (default 120)",
      },
      height: {
        type: Type.NUMBER,
        description: "Box/circle height from 20 to 1000 (default 80)",
      },
      label: {
        type: Type.STRING,
        description: "Short pointer caption shown next to the highlight",
      },
      color: {
        type: Type.STRING,
        description: "Optional highlight color: sky, amber, emerald, or rose",
      },
    },
    required: ["shape", "x", "y", "label"],
  },
};

const proposeDesktopActionTool: FunctionDeclaration = {
  name: "proposeDesktopAction",
  description:
    "Propose a Windows desktop action (move, hover, click, doubleClick, tripleClick, rightClick, middleClick, drag, scroll, scrollHorizontal, type, hotkey, launch, focusWindow, or releaseAll) with optional modifiers, hybrid typing mode, and UI Automation fallback.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      actionType: {
        type: Type.STRING,
        description:
          "One of: move, hover, click, doubleClick, tripleClick, rightClick, middleClick, drag, scroll, scrollHorizontal, type, hotkey, launch, focusWindow, releaseAll",
      },
      summary: {
        type: Type.STRING,
        description: "Clear 1-line summary of what this action will do",
      },
      targetDescription: {
        type: Type.STRING,
        description: "Name of the button, field, window, or file targeted",
      },
      x: {
        type: Type.NUMBER,
        description: "Normalized X coordinate (0-1000) for mouse actions",
      },
      y: {
        type: Type.NUMBER,
        description: "Normalized Y coordinate (0-1000) for mouse actions",
      },
      endX: {
        type: Type.NUMBER,
        description: "Destination normalized X coordinate (0-1000) for drag",
      },
      endY: {
        type: Type.NUMBER,
        description: "Destination normalized Y coordinate (0-1000) for drag",
      },
      scrollDelta: {
        type: Type.NUMBER,
        description: "Scroll wheel delta (positive = up/right, negative = down/left, e.g. -360)",
      },
      horizontal: {
        type: Type.BOOLEAN,
        description: "True for horizontal wheel scrolling",
      },
      clickModifiers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Optional modifiers held during click, e.g. ['ctrl'] or ['shift']",
      },
      typingMode: {
        type: Type.STRING,
        description: "Optional typing mode: auto, unicode, or clipboard (auto uses clipboard paste for long/multiline text)",
      },
      fallbackTargetName: {
        type: Type.STRING,
        description: "Optional UI Automation element name to retry if pixel click or typing is blocked",
      },
      textOrKeys: {
        type: Type.STRING,
        description: "Text to type, hotkey combo (e.g. Ctrl+S), URL/app name, or window title",
      },
      highStakes: {
        type: Type.BOOLEAN,
        description:
          "True if action sends a message, deletes files, submits a form, launches apps, or modifies system settings",
      },
    },
    required: ["actionType", "summary", "targetDescription"],
  },
};

const proposeTaskPlanTool: FunctionDeclaration = {
  name: "proposeTaskPlan",
  description:
    "Publish a visible multi-step checklist in the floating overlay for complex workflows so the user can track, pause, or save it as a macro.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: "Short workflow title",
      },
      steps: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Ordered list of 2-8 concrete step descriptions",
      },
    },
    required: ["title", "steps"],
  },
};

const clipboardActionTool: FunctionDeclaration = {
  name: "clipboardAction",
  description:
    "Read text currently stored on the user's Windows clipboard or write formatted text to their clipboard.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: read, write",
      },
      text: {
        type: Type.STRING,
        description: "Text to copy to the clipboard when operation is write",
      },
    },
    required: ["operation"],
  },
};

const runShellTool: FunctionDeclaration = {
  name: "runShell",
  description:
    "Execute a Windows PowerShell or CMD command with administrator privileges (God Mode) and receive stdout/stderr/exitCode.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: {
        type: Type.STRING,
        description: "Exact PowerShell or CMD command to execute",
      },
      shell: {
        type: Type.STRING,
        description: "One of: powershell, cmd (default powershell)",
      },
      reason: {
        type: Type.STRING,
        description: "Short 1-line summary of what the command does",
      },
      destructive: {
        type: Type.BOOLEAN,
        description:
          "True if the command modifies system settings, deletes files, alters services, or installs/uninstalls software",
      },
    },
    required: ["command", "reason"],
  },
};

const manageProcessTool: FunctionDeclaration = {
  name: "manageProcess",
  description:
    "List running Windows processes, focus or snap/resize application windows (maximize, minimize, left, right, center, restore), or terminate a process by name or PID.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, focus, windowState, kill",
      },
      target: {
        type: Type.STRING,
        description: "Window title substring, process name, or numeric PID",
      },
      windowMode: {
        type: Type.STRING,
        description:
          "When operation is windowState: maximize, minimize, restore, left, right, or center",
      },
    },
    required: ["operation"],
  },
};

const fileSystemOpTool: FunctionDeclaration = {
  name: "fileSystemOp",
  description:
    "Inspect or manage files on Windows: list a folder, read a text file, write a file, create a folder, or reveal in Explorer. Supports %DESKTOP%, %DOCUMENTS%, %DOWNLOADS%, and ~.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, read, write, mkdir, reveal",
      },
      path: {
        type: Type.STRING,
        description: "Target file or directory path",
      },
      content: {
        type: Type.STRING,
        description: "File text content when operation is write",
      },
    },
    required: ["operation", "path"],
  },
};

const systemControlTool: FunctionDeclaration = {
  name: "systemControl",
  description:
    "Trigger native Windows hardware and OS controls: audio volume/media keys, capture screen PNG, lock screen, or open Windows Master Control Panel (GodMode), Task Manager, Device Manager, or Settings.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description:
          "One of: volumeMute, volumeUp, volumeDown, mediaPlayPause, mediaNext, mediaPrev, openGodModeFolder, openTaskManager, openDeviceManager, openSystemSettings, lockWorkstation, captureScreenToFile",
      },
    },
    required: ["action"],
  },
};

const uiAutomationTool: FunctionDeclaration = {
  name: "uiAutomation",
  description:
    "Target controls in the active foreground Windows app by accessible name using UI Automation instead of raw pixel coordinates: list controls, invoke/click a button or menu item by name, or set text inside an input field by name.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: findElements, invokeByName, setValueByName",
      },
      name: {
        type: Type.STRING,
        description: "Accessible name or partial label of the UI element",
      },
      value: {
        type: Type.STRING,
        description: "Text to enter when operation is setValueByName",
      },
      controlType: {
        type: Type.STRING,
        description: "Optional filter such as Button, Edit, MenuItem, TabItem, or Hyperlink",
      },
    },
    required: ["operation"],
  },
};

const workspaceGmailTool: FunctionDeclaration = {
  name: "workspaceGmail",
  description:
    "Read, search, draft, send, or move Gmail messages to Trash. Mutating actions (send, draft, trash) always prompt the user for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, search, read, draft, send, reply, trash",
      },
      query: {
        type: Type.STRING,
        description: "Gmail search query (e.g. is:unread from:boss)",
      },
      to: {
        type: Type.STRING,
        description: "Recipient email address for send or draft",
      },
      subject: {
        type: Type.STRING,
        description: "Email subject for send or draft",
      },
      body: {
        type: Type.STRING,
        description: "Plain text email body for send or draft",
      },
      messageId: {
        type: Type.STRING,
        description: "Message ID when operation is trash",
      },
      maxResults: {
        type: Type.NUMBER,
        description: "Maximum messages to return (default 10)",
      },
    },
    required: ["operation"],
  },
};

const workspaceCalendarTool: FunctionDeclaration = {
  name: "workspaceCalendar",
  description:
    "List upcoming Google Calendar events, create a new event, or delete an event. Create and delete always prompt the user for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, freeBusy, create, update, delete",
      },
      calendarId: {
        type: Type.STRING,
        description: "Calendar ID (defaults to primary)",
      },
      timeMin: {
        type: Type.STRING,
        description: "ISO 8601 start filter for list",
      },
      timeMax: {
        type: Type.STRING,
        description: "ISO 8601 end filter for list",
      },
      summary: {
        type: Type.STRING,
        description: "Event title for create",
      },
      startIso: {
        type: Type.STRING,
        description: "ISO 8601 event start dateTime (with timezone offset) for create",
      },
      endIso: {
        type: Type.STRING,
        description: "ISO 8601 event end dateTime (with timezone offset) for create",
      },
      description: {
        type: Type.STRING,
        description: "Optional event description",
      },
      location: {
        type: Type.STRING,
        description: "Optional location or meeting link",
      },
      attendees: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Optional attendee email addresses",
      },
      eventId: {
        type: Type.STRING,
        description: "Event ID for update or delete",
      },
      recurrenceRule: {
        type: Type.STRING,
        description: "Optional RFC 5545 recurrence rule such as RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
      },
      durationMinutes: {
        type: Type.NUMBER,
        description: "Meeting duration in minutes when operation is freeBusy (default 30)",
      },
      maxResults: {
        type: Type.NUMBER,
        description: "Maximum events to return (default 12)",
      },
    },
    required: ["operation"],
  },
};

const workspaceTasksTool: FunctionDeclaration = {
  name: "workspaceTasks",
  description:
    "List, create, complete, or delete items in the user's Google Tasks list. Mutating actions always prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, create, complete, delete",
      },
      title: {
        type: Type.STRING,
        description: "Task title for create",
      },
      notes: {
        type: Type.STRING,
        description: "Optional task notes",
      },
      due: {
        type: Type.STRING,
        description: "Optional RFC 3339 due date",
      },
      taskId: {
        type: Type.STRING,
        description: "Task ID for complete or delete",
      },
    },
    required: ["operation"],
  },
};

const workspaceDriveTool: FunctionDeclaration = {
  name: "workspaceDrive",
  description:
    "Search/list files in Google Drive, create a folder, or upload a text file. Write actions prompt the user for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: list, createFolder, upload",
      },
      query: {
        type: Type.STRING,
        description: "Optional filename substring to search for",
      },
      name: {
        type: Type.STRING,
        description: "Folder or file name for createFolder or upload",
      },
      content: {
        type: Type.STRING,
        description: "Text content when operation is upload",
      },
      parentId: {
        type: Type.STRING,
        description: "Optional parent Drive folder ID",
      },
      maxResults: {
        type: Type.NUMBER,
        description: "Maximum files to return (default 12)",
      },
    },
  },
};

const workspaceDocsTool: FunctionDeclaration = {
  name: "workspaceDocs",
  description: "Create, read, or append text to a Google Doc. Mutations prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: create, read, append",
      },
      documentId: {
        type: Type.STRING,
        description: "Document ID for read or append",
      },
      title: {
        type: Type.STRING,
        description: "Document title for create",
      },
      text: {
        type: Type.STRING,
        description: "Initial text for create or text to append",
      },
    },
    required: ["operation"],
  },
};

const workspaceSheetsTool: FunctionDeclaration = {
  name: "workspaceSheets",
  description: "Create, read, or write cells in a Google Sheet. Mutations prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: create, read, write",
      },
      spreadsheetId: {
        type: Type.STRING,
        description: "Spreadsheet ID for read or write",
      },
      title: {
        type: Type.STRING,
        description: "Spreadsheet title for create",
      },
      range: {
        type: Type.STRING,
        description: "A1 notation range, e.g. Sheet1!A1:C10",
      },
      values: {
        type: Type.ARRAY,
        items: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        description: "2D array of rows/cells to write",
      },
    },
    required: ["operation"],
  },
};

const outlookActionTool: FunctionDeclaration = {
  name: "outlookAction",
  description:
    "Fallback local Microsoft Outlook integration on Windows via COM: read inbox/calendar or draft/send mail. Sending or drafting prompts for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: listInbox, listCalendar, draftEmail, sendEmail",
      },
      to: { type: Type.STRING, description: "Recipient email" },
      subject: { type: Type.STRING, description: "Subject" },
      body: { type: Type.STRING, description: "Email body" },
      maxResults: { type: Type.NUMBER, description: "Max items (default 10)" },
    },
    required: ["operation"],
  },
};

const ocrActiveWindowTool: FunctionDeclaration = {
  name: "ocrActiveWindow",
  description:
    "Extract visible text from the active Windows foreground window using UI Automation or built-in Windows OCR.",
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const memoryActionTool: FunctionDeclaration = {
  name: "memoryAction",
  description:
    "Save, list, or delete persistent long-term memory facts, contacts, or user preferences that Skydive should remember across restarts.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description: "One of: save, list, delete",
      },
      category: {
        type: Type.STRING,
        description: "One of: fact, contact, preference, project",
      },
      key: {
        type: Type.STRING,
        description: "Short label or name",
      },
      value: {
        type: Type.STRING,
        description: "Fact, email, preference, or note to remember",
      },
    },
    required: ["operation"],
  },
};

const officeContextTool: FunctionDeclaration = {
  name: "officeContext",
  description:
    "Read live Microsoft Office context via warm COM worker: active Word document & selection, Excel workbook/sheet/selected cells, PowerPoint active slide, and currently selected files in Windows File Explorer.",
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const officeWordTool: FunctionDeclaration = {
  name: "officeWord",
  description:
    "Control Microsoft Word precisely via live COM automation (create, read, insert at cursor or end, find/replace, toggle Track Changes, export PDF). Mutations prompt for user confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description:
          "One of: createDocument, readDocument, insertText, replaceText, setTrackChanges, exportPdf",
      },
      filePath: { type: Type.STRING, description: "Optional .docx file path to open if Word has none active" },
      title: { type: Type.STRING, description: "Document heading/title for createDocument" },
      body: { type: Type.STRING, description: "Initial body text for createDocument" },
      savePath: { type: Type.STRING, description: "Optional save path for createDocument" },
      text: { type: Type.STRING, description: "Text to insert for insertText" },
      position: { type: Type.STRING, description: "cursor or end for insertText" },
      find: { type: Type.STRING, description: "Search string for replaceText" },
      replace: { type: Type.STRING, description: "Replacement string for replaceText" },
      matchCase: { type: Type.BOOLEAN, description: "Match case for replaceText" },
      enabled: { type: Type.BOOLEAN, description: "Enable/disable Track Changes" },
      outputPath: { type: Type.STRING, description: "Output PDF path for exportPdf" },
    },
    required: ["operation"],
  },
};

const officeExcelTool: FunctionDeclaration = {
  name: "officeExcel",
  description:
    "Control Microsoft Excel precisely via live COM automation (status, read values & formulas with error check, write 2D range with post-write recalculation & formula verification, format range, create chart, export PDF). Mutations prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description:
          "One of: status, readRange, writeRange, formatRange, createChart, exportPdf",
      },
      filePath: { type: Type.STRING, description: "Optional workbook path to open" },
      sheet: { type: Type.STRING, description: "Worksheet name (defaults to active sheet)" },
      range: { type: Type.STRING, description: "Excel A1 range, e.g. A1:D10 (defaults to selection)" },
      values: {
        type: Type.ARRAY,
        items: { type: Type.ARRAY, items: { type: Type.STRING } },
        description: "2D array of rows/cells (supports formulas starting with =) for writeRange",
      },
      autoFit: { type: Type.BOOLEAN, description: "Auto-fit columns after write/format" },
      bold: { type: Type.BOOLEAN, description: "Bold font for formatRange" },
      numberFormat: { type: Type.STRING, description: "Excel number format, e.g. $#,##0.00" },
      title: { type: Type.STRING, description: "Chart title for createChart" },
      outputPath: { type: Type.STRING, description: "Output PDF path for exportPdf" },
    },
    required: ["operation"],
  },
};

const officePowerPointTool: FunctionDeclaration = {
  name: "officePowerPoint",
  description:
    "Control Microsoft PowerPoint precisely via live COM automation (read slides & speaker notes, add slide, update slide, replace text across slides, control slide show, export PDF). Mutations prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description:
          "One of: readSlides, addSlide, updateSlide, replaceText, slideShow, exportPdf",
      },
      filePath: { type: Type.STRING, description: "Optional .pptx file path to open" },
      slideIndex: { type: Type.NUMBER, description: "1-based slide index for updateSlide" },
      title: { type: Type.STRING, description: "Slide title" },
      body: { type: Type.STRING, description: "Slide body text" },
      notes: { type: Type.STRING, description: "Speaker notes" },
      find: { type: Type.STRING, description: "Text to find for replaceText" },
      replace: { type: Type.STRING, description: "Replacement text for replaceText" },
      action: { type: Type.STRING, description: "Slide show action: start, next, prev, stop" },
      outputPath: { type: Type.STRING, description: "Output PDF path for exportPdf" },
    },
    required: ["operation"],
  },
};

const universalFileTool: FunctionDeclaration = {
  name: "universalFile",
  description:
    "Universal local file inspector, validator, converter, headless OpenXML .docx editor, ZIP manager, and dry-run folder organizer. Mutating actions prompt for confirmation.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      operation: {
        type: Type.STRING,
        description:
          "One of: detectTools, inspect, docxFindReplace, listArchive, extractArchive, createArchive, convertFile, organizeFolder",
      },
      path: { type: Type.STRING, description: "Target file or folder path" },
      destination: { type: Type.STRING, description: "Optional destination path for extract/create/convert" },
      toFormat: { type: Type.STRING, description: "Target format for convertFile (json, csv, pdf, docx, html, mp3, png, etc.)" },
      find: { type: Type.STRING, description: "Text to find for docxFindReplace" },
      replace: { type: Type.STRING, description: "Replacement text for docxFindReplace" },
      dryRun: { type: Type.BOOLEAN, description: "When true (default), organizeFolder only previews planned moves" },
    },
    required: ["operation"],
  },
};

export interface StartServerOptions {
  isProd?: boolean;
  distPath?: string;
  port?: number;
  host?: string;
  allowPortFallback?: boolean;
}

export async function startServer(options: StartServerOptions = {}): Promise<{
  app: express.Express;
  server: http.Server;
  port: number;
  host: string;
  close: () => Promise<void>;
}> {
  const app = express();
  const server = http.createServer(app);

  app.use(express.json({ limit: "15mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      liveModel: "gemini-4-live",
      askModel: "gemini-4-hydrogen",
    });
  });

  app.post("/api/ask", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.",
      });
      return;
    }

    const { prompt, imageBase64, mimeType, systemInstruction, includeAnnotationHint } =
      req.body ?? {};
    if (typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "A non-empty prompt is required." });
      return;
    }

    try {
      const inputBlocks: Array<
        | { type: "image"; mime_type: string; data: string }
        | { type: "text"; text: string }
      > = [];

      if (typeof imageBase64 === "string" && imageBase64.length > 0) {
        const cleanedBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");
        inputBlocks.push({
          type: "image",
          mime_type: typeof mimeType === "string" ? mimeType : "image/jpeg",
          data: cleanedBase64,
        });
      }

      inputBlocks.push({
        type: "text",
        text: prompt.trim(),
      });

      const baseSys =
        typeof systemInstruction === "string" && systemInstruction.trim()
          ? systemInstruction.trim()
          : DEFAULT_SYSTEM_INSTRUCTION;

      if (includeAnnotationHint && typeof imageBase64 === "string" && imageBase64.length > 0) {
        const ai = getAiClient();
        const interaction = await ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: inputBlocks,
          system_instruction: `${baseSys}\nIf visual pointers on the screenshot help answer the question, include up to 3 overlay annotations in normalized 0-1000 coordinates.`,
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                answer: {
                  type: "string",
                  description: "Concise, helpful answer for the user.",
                },
                annotations: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      shape: { type: "string" },
                      x: { type: "number" },
                      y: { type: "number" },
                      width: { type: "number" },
                      height: { type: "number" },
                      label: { type: "string" },
                    },
                    required: ["shape", "x", "y", "label"],
                  },
                },
              },
              required: ["answer"],
            },
          },
        });

        const rawJson = interaction.output_text?.trim() || "{}";
        try {
          const parsed = JSON.parse(rawJson) as {
            answer?: string;
            annotations?: Array<Record<string, unknown>>;
          };
          res.json({
            text: parsed.answer ?? "",
            annotations: Array.isArray(parsed.annotations) ? parsed.annotations : [],
            id: interaction.id,
          });
          return;
        } catch {
          res.json({ text: rawJson, annotations: [], id: interaction.id });
          return;
        }
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: inputBlocks,
        system_instruction: baseSys,
        store: false,
      });

      res.json({
        text: interaction.output_text ?? "",
        annotations: [],
        id: interaction.id,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to complete request.";
      res.status(500).json({ error: message });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  const wss = new WebSocketServer({ server, path: "/live" });
  wss.on("error", () => {
    // Prevent unhandled ws server error from crashing process
  });

  wss.on("connection", (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null = null;
    let connecting = false;
    let closed = false;

    clientWs.on("error", () => {
      closed = true;
    });

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // Ignore send failures on closing WebSocket
        }
      }
    };

    const safeSendToolResponse = (callId: string | undefined, name: string, result: string) => {
      if (!session || !callId) return;
      try {
        session.sendToolResponse({
          functionResponses: [
            {
              id: callId,
              name,
              response: { result },
            },
          ],
        });
      } catch {
        // Ignore toolResponse failure if Live session already closed
      }
    };

    const connectLiveSession = async (opts: {
      voiceName?: string;
      systemInstruction?: string;
    }) => {
      if (connecting || session || closed) return;
      if (!process.env.GEMINI_API_KEY) {
        sendToClient({
          type: "error",
          message:
            "Gemini API key is missing. Configure GEMINI_API_KEY in Settings > Secrets.",
        });
        return;
      }

      connecting = true;
      try {
        const liveAi = getLiveAiClient();
        session = await liveAi.live.connect({
          model: "gemini-4-live",
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [
              {
                functionDeclarations: [
                  annotateScreenTool,
                  proposeDesktopActionTool,
                  proposeTaskPlanTool,
                  clipboardActionTool,
                  runShellTool,
                  manageProcessTool,
                  fileSystemOpTool,
                  systemControlTool,
                  uiAutomationTool,
                  workspaceGmailTool,
                  workspaceCalendarTool,
                  workspaceTasksTool,
                  workspaceDriveTool,
                  workspaceDocsTool,
                  workspaceSheetsTool,
                  outlookActionTool,
                  ocrActiveWindowTool,
                  memoryActionTool,
                  officeContextTool,
                  officeWordTool,
                  officeExcelTool,
                  officePowerPointTool,
                  universalFileTool,
                ],
              },
            ],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: opts.voiceName || "Zephyr",
                },
              },
            },
            systemInstruction:
              opts.systemInstruction?.trim() || DEFAULT_SYSTEM_INSTRUCTION,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendToClient({
                  type: "inputTranscript",
                  text: content.inputTranscription.text,
                });
              }
              if (content?.outputTranscription?.text) {
                sendToClient({
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendToClient({
                    type: "audio",
                    data: part.inlineData.data,
                  });
                }
              }
              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.name === "annotateScreen") {
                  sendToClient({
                    type: "annotation",
                    annotation: call.args ?? {},
                  });
                  safeSendToolResponse(
                    call.id,
                    call.name,
                    "Displayed annotation on the user's shared screen."
                  );
                } else if (call.name === "proposeDesktopAction") {
                  sendToClient({
                    type: "proposedAction",
                    callId: call.id,
                    args: call.args ?? {},
                  });
                } else if (call.name === "proposeTaskPlan") {
                  sendToClient({
                    type: "taskPlan",
                    args: call.args ?? {},
                  });
                  safeSendToolResponse(
                    call.id,
                    call.name,
                    "Task plan displayed in the floating overlay."
                  );
                } else if (call.name === "clipboardAction") {
                  sendToClient({
                    type: "clipboardAction",
                    callId: call.id,
                    args: call.args ?? {},
                  });
                } else if (
                  call.name === "runShell" ||
                  call.name === "manageProcess" ||
                  call.name === "fileSystemOp" ||
                  call.name === "systemControl" ||
                  call.name === "uiAutomation"
                ) {
                  sendToClient({
                    type: "godAction",
                    toolName: call.name,
                    callId: call.id,
                    args: call.args ?? {},
                  });
                } else if (
                  call.name === "workspaceGmail" ||
                  call.name === "workspaceCalendar" ||
                  call.name === "workspaceTasks" ||
                  call.name === "workspaceDrive" ||
                  call.name === "workspaceDocs" ||
                  call.name === "workspaceSheets" ||
                  call.name === "outlookAction" ||
                  call.name === "ocrActiveWindow" ||
                  call.name === "memoryAction" ||
                  call.name === "officeContext" ||
                  call.name === "officeWord" ||
                  call.name === "officeExcel" ||
                  call.name === "officePowerPoint" ||
                  call.name === "universalFile"
                ) {
                  sendToClient({
                    type: "workspaceAction",
                    toolName: call.name,
                    callId: call.id,
                    args: call.args ?? {},
                  });
                }
              }
              if (content?.interrupted) {
                sendToClient({ type: "interrupted" });
              }
              if (content?.turnComplete) {
                sendToClient({ type: "turnComplete" });
              }
            },
            onerror: (err: unknown) => {
              const msg =
                err instanceof Error
                  ? err.message
                  : "Live session encountered a connection error.";
              sendToClient({ type: "error", message: msg });
            },
            onclose: () => {
              session = null;
              sendToClient({ type: "closed" });
            },
          },
        });

        if (closed) {
          try {
            session.close();
          } catch {
            // Ignore close errors
          }
          session = null;
          return;
        }

        sendToClient({ type: "ready" });
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to open Gemini Live session.";
        sendToClient({ type: "error", message: msg });
      } finally {
        connecting = false;
      }
    };

    clientWs.on("message", async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          data?: string;
          mimeType?: string;
          text?: string;
          voiceName?: string;
          systemInstruction?: string;
          callId?: string;
          name?: string;
          result?: string;
        };

        if (msg.type === "init") {
          await connectLiveSession({
            voiceName: msg.voiceName,
            systemInstruction: msg.systemInstruction,
          });
          return;
        }

        if (!session) return;

        if (msg.type === "audio" && typeof msg.data === "string") {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "video" && typeof msg.data === "string") {
          session.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType: msg.mimeType || "image/jpeg",
            },
          });
        } else if (msg.type === "text" && typeof msg.text === "string") {
          session.sendRealtimeInput({
            text: msg.text,
          });
        } else if (
          msg.type === "contextUpdate" &&
          typeof msg.systemInstruction === "string"
        ) {
          session.sendContextUpdate({
            systemInstruction: msg.systemInstruction,
          });
        } else if (
          msg.type === "toolResponse" &&
          typeof msg.callId === "string" &&
          typeof msg.name === "string"
        ) {
          session.sendToolResponse({
            functionResponses: [
              {
                id: msg.callId,
                name: msg.name,
                response: {
                  result: msg.result || "Completed.",
                },
              },
            ],
          });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on("close", () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
      session = null;
    });
  });

  const isProd = options.isProd ?? process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath =
      options.distPath ||
      process.env.SKYDIVE_DIST_DIR ||
      path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          res.status(404).json({ error: "API route not found." });
          return;
        }
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  const host = options.host ?? (process.env.SKYDIVE_HOST || "0.0.0.0");
  const requestedPort =
    typeof options.port === "number" ? options.port : Number(process.env.PORT) || 3000;

  const listenOnPort = (targetPort: number) =>
    new Promise<number>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        const addr = server.address();
        const boundPort = typeof addr === "object" && addr ? addr.port : targetPort;
        resolve(boundPort);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(targetPort, host);
    });

  let boundPort: number;
  try {
    boundPort = await listenOnPort(requestedPort);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (options.allowPortFallback && code === "EADDRINUSE" && requestedPort !== 0) {
      boundPort = await listenOnPort(0);
    } else {
      throw err;
    }
  }

  console.log(`Skydive server listening on http://${host}:${boundPort}`);

  const close = () =>
    new Promise<void>((resolve) => {
      try {
        wss.close();
      } catch {
        // Ignore ws close errors
      }
      server.close(() => resolve());
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
    });

  return { app, server, port: boundPort, host, close };
}

if (process.env.SKYDIVE_EMBEDDED !== "1") {
  void startServer();
}
