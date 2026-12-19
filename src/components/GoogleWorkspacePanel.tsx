import React, { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  LogOut,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  type CalendarEventItem,
  type DriveFileItem,
  type GmailMessageSummary,
  type GoogleTaskItem,
  appendGoogleDocText,
  buildDailyBriefingText,
  completeTask,
  createCalendarEvent,
  createDriveFolder,
  createGmailDraft,
  createGoogleDoc,
  createGoogleSheet,
  createTask,
  deleteCalendarEvent,
  deleteTask,
  downloadGmailAttachment,
  findFreeSlots,
  getGmailMessageFull,
  listCalendarEvents,
  listDriveFiles,
  listGmailMessages,
  listTasks,
  loadWorkspaceAccountHints,
  readGoogleDocText,
  readGoogleSheetRange,
  replyToGmailThread,
  saveWorkspaceAccountHints,
  sendGmailMessage,
  trashGmailMessage,
  updateCalendarEvent,
  uploadDriveFile,
  writeGoogleSheetRange,
} from "../services/googleWorkspace";
import type {
  FreeBusySlot,
  GmailFullMessage,
  WorkspaceAccountHint,
} from "../types/skydive";

interface GoogleWorkspacePanelProps {
  isCheckingAuth: boolean;
  needsAuth: boolean;
  user: User | null;
  isLoggingIn: boolean;
  authNotice: string | null;
  onSignIn: (loginHint?: string) => void;
  onSignOut: () => void;
  onSendBriefingToChat: (text: string) => void;
  onNotify: (title: string, body: string) => void;
}

type WsSubTab = "gmail" | "calendar" | "tasks" | "drive" | "docs" | "outlook";

interface ConfirmState {
  title: string;
  detail: string;
  confirmLabel: string;
  destructive?: boolean;
  run: () => Promise<void>;
}

export function GoogleWorkspacePanel({
  isCheckingAuth,
  needsAuth,
  user,
  isLoggingIn,
  authNotice,
  onSignIn,
  onSignOut,
  onSendBriefingToChat,
  onNotify,
}: GoogleWorkspacePanelProps) {
  const [subTab, setSubTab] = useState<WsSubTab>("gmail");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Multi-account hints (emails only; OAuth tokens stay strictly in memory)
  const [accountHints, setAccountHints] = useState<WorkspaceAccountHint[]>(() =>
    loadWorkspaceAccountHints()
  );
  const [newHintEmail, setNewHintEmail] = useState("");
  const [showAddAccount, setShowAddAccount] = useState(false);

  // Gmail state
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [mailQuery, setMailQuery] = useState("");
  const [mailTo, setMailTo] = useState("");
  const [mailSubject, setMailSubject] = useState("");
  const [mailBody, setMailBody] = useState("");
  const [selectedMail, setSelectedMail] = useState<GmailFullMessage | null>(null);
  const [replyBody, setReplyBody] = useState("");

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [evSummary, setEvSummary] = useState("");
  const [evStart, setEvStart] = useState("");
  const [evEnd, setEvEnd] = useState("");
  const [evLocation, setEvLocation] = useState("");
  const [evAttendees, setEvAttendees] = useState("");
  const [evRecurrence, setEvRecurrence] = useState("");
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [freeDuration, setFreeDuration] = useState(30);
  const [freeSlots, setFreeSlots] = useState<FreeBusySlot[]>([]);

  // Tasks state
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");

  // Drive state
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [driveQuery, setDriveQuery] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [uploadName, setUploadName] = useState("notes.txt");
  const [uploadText, setUploadText] = useState("");

  // Docs & Sheets state
  const [docTitle, setDocTitle] = useState("");
  const [docInitText, setDocInitText] = useState("");
  const [docIdInput, setDocIdInput] = useState("");
  const [docAppendText, setDocAppendText] = useState("");
  const [docReadPreview, setDocReadPreview] = useState("");
  const [sheetTitle, setSheetTitle] = useState("");
  const [sheetIdInput, setSheetIdInput] = useState("");
  const [sheetRange, setSheetRange] = useState("Sheet1!A1:D10");
  const [sheetCsvInput, setSheetCsvInput] = useState("");
  const [sheetReadPreview, setSheetReadPreview] = useState("");

  // Outlook fallback state (local Windows COM)
  const [outlookOutput, setOutlookOutput] = useState<string>("");
  const [outlookTo, setOutlookTo] = useState("");
  const [outlookSubject, setOutlookSubject] = useState("");
  const [outlookBody, setOutlookBody] = useState("");

  const isElectron = Boolean(window.skydiveDesktop);

  const refreshActiveTab = useCallback(async () => {
    if (needsAuth || subTab === "docs" || subTab === "outlook") return;
    setLoading(true);
    setError(null);
    try {
      if (subTab === "gmail") {
        setMessages(await listGmailMessages(mailQuery, 15));
      } else if (subTab === "calendar") {
        setEvents(await listCalendarEvents({ maxResults: 20 }));
      } else if (subTab === "tasks") {
        setTasks(await listTasks());
      } else if (subTab === "drive") {
        setFiles(await listDriveFiles(driveQuery, 20));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load Google Workspace data.");
    } finally {
      setLoading(false);
    }
  }, [driveQuery, mailQuery, needsAuth, subTab]);

  useEffect(() => {
    if (!needsAuth) {
      void refreshActiveTab();
    }
  }, [needsAuth, refreshActiveTab]);

  const runConfirmed = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    setError(null);
    try {
      await confirmState.run();
      setConfirmState(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleAddAccountHint = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newHintEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes("@")) return;
    if (!accountHints.some((h) => h.email.toLowerCase() === cleaned)) {
      const next = [
        ...accountHints,
        { email: cleaned, addedAt: new Date().toISOString() },
      ];
      setAccountHints(next);
      saveWorkspaceAccountHints(next);
    }
    setNewHintEmail("");
    setShowAddAccount(false);
  };

  const handleRemoveAccountHint = (email: string) => {
    const next = accountHints.filter((h) => h.email !== email);
    setAccountHints(next);
    saveWorkspaceAccountHints(next);
  };

  const handleOpenEmail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const full = await getGmailMessageFull(id);
      setSelectedMail(full);
      setReplyBody("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load full email.");
    } finally {
      setLoading(false);
    }
  };

  const handleFindFreeSlots = async () => {
    setLoading(true);
    setError(null);
    try {
      const now = new Date();
      const threeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      const slots = await findFreeSlots({
        timeMinIso: now.toISOString(),
        timeMaxIso: threeDays.toISOString(),
        durationMinutes: freeDuration,
      });
      setFreeSlots(slots);
      if (slots.length === 0) {
        setStatusMsg("No free slots found in the next 3 days (9am–6pm).");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to check calendar availability.");
    } finally {
      setLoading(false);
    }
  };

  const startEditEvent = (ev: CalendarEventItem) => {
    setEditingEventId(ev.id);
    setEvSummary(ev.summary);
    setEvLocation(ev.location || "");
    setEvAttendees((ev.attendees || []).join(", "));
    setEvRecurrence(ev.recurrence?.[0] || "");
    const toLocalInput = (iso: string) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
        d.getHours()
      )}:${pad(d.getMinutes())}`;
    };
    setEvStart(toLocalInput(ev.start));
    setEvEnd(toLocalInput(ev.end));
  };

  const resetEventForm = () => {
    setEditingEventId(null);
    setEvSummary("");
    setEvStart("");
    setEvEnd("");
    setEvLocation("");
    setEvAttendees("");
    setEvRecurrence("");
  };

  const handleDailyBriefing = async () => {
    setLoading(true);
    setError(null);
    try {
      const b = await buildDailyBriefingText();
      onSendBriefingToChat(b.summary);
      onNotify(
        "Skydive Daily Briefing",
        `${b.unreadCount} unread emails · ${b.todayEventCount} events today · ${b.openTaskCount} open tasks`
      );
      setStatusMsg("Daily briefing sent to Skydive transcript & notification.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to generate briefing.");
    } finally {
      setLoading(false);
    }
  };

  const handleOutlook = async (operation: "listInbox" | "listCalendar" | "draftEmail" | "sendEmail") => {
    if (!window.skydiveDesktop?.outlookAction) {
      setOutlookOutput("Local Outlook COM requires the Skydive Windows desktop app.");
      return;
    }
    setLoading(true);
    try {
      const res = await window.skydiveDesktop.outlookAction({
        operation,
        to: outlookTo,
        subject: outlookSubject,
        body: outlookBody,
        maxResults: 10,
      });
      if (res.items && res.items.length > 0) {
        setOutlookOutput(
          `${res.message}\n\n` +
            res.items.map((it) => JSON.stringify(it)).join("\n")
        );
      } else {
        setOutlookOutput(res.message);
      }
    } finally {
      setLoading(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center text-sm text-slate-400">
        Checking Google Workspace connection...
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="max-w-xl mx-auto px-6 py-12">
        <div className="rounded-xl border border-white/10 bg-[#131924] p-8 text-center space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Connect Google Workspace
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in with Google for live voice and panel control of{" "}
              <span className="text-slate-200 font-medium">
                Gmail, Calendar, Tasks, Drive, Docs &amp; Sheets
              </span>
              . Every send, edit, upload, or deletion always asks for your confirmation first.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-left text-xs text-slate-300">
            <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Gmail threads &amp; replies</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Free-slot &amp; recurring events</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-center gap-2.5">
              <Folder className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Drive folders &amp; uploads</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Google Docs &amp; Sheets</span>
            </div>
          </div>

          {/* Account Hint Selector */}
          <div className="text-left space-y-2 pt-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Saved Account Shortcuts
              </span>
              <button
                type="button"
                onClick={() => setShowAddAccount((v) => !v)}
                className="text-emerald-400 hover:text-emerald-300"
              >
                {showAddAccount ? "Cancel" : "+ Add email"}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {accountHints.map((h) => (
                <button
                  key={h.email}
                  type="button"
                  onClick={() => onSignIn(h.email)}
                  disabled={isLoggingIn}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-200 hover:border-emerald-400/50 hover:bg-emerald-500/10"
                >
                  <span>{h.email}</span>
                </button>
              ))}
            </div>
            {showAddAccount && (
              <form onSubmit={handleAddAccountHint} className="flex gap-2">
                <input
                  type="email"
                  value={newHintEmail}
                  onChange={(e) => setNewHintEmail(e.target.value)}
                  placeholder="secondary@gmail.com"
                  className="flex-1 rounded-lg border border-white/15 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
                >
                  Save
                </button>
              </form>
            )}
          </div>

          {authNotice && (
            <div className="rounded-lg border border-amber-400/35 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-200">
              {authNotice}
            </div>
          )}

          <button
            type="button"
            onClick={() => onSignIn(accountHints[0]?.email)}
            disabled={isLoggingIn}
            className="mx-auto inline-flex items-center gap-3 px-5 py-2.5 rounded-lg bg-white text-slate-900 font-medium text-sm border border-slate-300 hover:bg-slate-100 disabled:opacity-60 transition-colors"
          >
            <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            {isLoggingIn ? "Connecting..." : "Sign in with Google"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Google Workspace Hub
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>
              Connected as{" "}
              <span className="text-slate-200 font-medium">{user?.email || "Google user"}</span>
            </span>
            <span className="text-slate-600">·</span>
            {accountHints.map((h) => (
              <span
                key={h.email}
                className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#131924] px-2 py-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => onSignIn(h.email)}
                  className="text-emerald-300 hover:text-emerald-200"
                  title="Switch to this Google account"
                >
                  {h.email === user?.email ? `● ${h.email}` : `Switch: ${h.email}`}
                </button>
                {accountHints.length > 1 && h.email !== user?.email && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAccountHint(h.email)}
                    className="text-slate-500 hover:text-rose-300"
                    title="Remove shortcut"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
            <button
              type="button"
              onClick={() => setShowAddAccount((v) => !v)}
              className="text-[11px] text-slate-400 hover:text-emerald-300"
            >
              + Account
            </button>
          </div>
          {showAddAccount && (
            <form onSubmit={handleAddAccountHint} className="flex items-center gap-2 pt-1">
              <input
                type="email"
                value={newHintEmail}
                onChange={(e) => setNewHintEmail(e.target.value)}
                placeholder="Add another Gmail address"
                className="w-60 rounded-lg border border-white/15 bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-slate-950"
              >
                Add
              </button>
            </form>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDailyBriefing()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] hover:bg-emerald-400 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Daily Briefing
          </button>
          <button
            type="button"
            onClick={() => void refreshActiveTab()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#131924] border border-white/10 text-slate-300 hover:bg-white/10"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {(
          [
            { id: "gmail", label: "Gmail", icon: Mail },
            { id: "calendar", label: "Calendar", icon: Calendar },
            { id: "tasks", label: "Tasks", icon: CheckCircle2 },
            { id: "drive", label: "Drive", icon: Folder },
            { id: "docs", label: "Docs & Sheets", icon: FileText },
            { id: "outlook", label: "Local Outlook", icon: Mail },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? "bg-emerald-500 text-[#021409] font-semibold"
                  : "bg-[#131924] border border-white/10 text-slate-300 hover:bg-white/10"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-300 underline">
            Dismiss
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-4">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-emerald-300 underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Gmail with full thread reader, attachment downloads & reply */}
      {subTab === "gmail" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Inbox &amp; Search</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void refreshActiveTab();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={mailQuery}
                  onChange={(e) => setMailQuery(e.target.value)}
                  placeholder="Search (e.g. is:unread)"
                  className="w-44 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 text-xs text-slate-200 hover:bg-white/15"
                >
                  Go
                </button>
              </form>
            </div>
            {loading && messages.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">Loading messages...</p>
            ) : messages.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No matching emails found.</p>
            ) : (
              <div className="divide-y divide-white/10 max-h-[420px] overflow-y-auto">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`py-3 px-2 -mx-2 rounded-lg flex items-start justify-between gap-3 cursor-pointer hover:bg-white/5 ${
                      selectedMail?.id === m.id ? "bg-emerald-500/10" : ""
                    }`}
                    onClick={() => void handleOpenEmail(m.id)}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        {m.unread && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                        )}
                        <span className="font-medium text-slate-100 truncate">{m.subject}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{m.from}</p>
                      <p className="text-[11px] text-slate-500 line-clamp-2">{m.snippet}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmState({
                          title: "Move email to Trash?",
                          detail: `"${m.subject}" from ${m.from}`,
                          confirmLabel: "Move to Trash",
                          destructive: true,
                          run: async () => {
                            await trashGmailMessage(m.id);
                            if (selectedMail?.id === m.id) setSelectedMail(null);
                            setStatusMsg(`Moved "${m.subject}" to Trash.`);
                            await refreshActiveTab();
                          },
                        });
                      }}
                      className="p-1.5 text-slate-500 hover:text-rose-400 shrink-0"
                      aria-label="Move to trash"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
            {selectedMail ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-100 truncate">
                      {selectedMail.subject}
                    </h2>
                    <p className="text-[11px] text-slate-400 truncate">{selectedMail.from}</p>
                    <p className="text-[10px] text-slate-500">{selectedMail.date}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMail(null)}
                    className="text-xs text-slate-400 hover:text-slate-100 shrink-0"
                  >
                    New Email
                  </button>
                </div>

                <div className="max-h-[200px] overflow-y-auto rounded-lg border border-white/10 bg-[#0B0F17] p-3 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {selectedMail.bodyText || "(Empty message body)"}
                </div>

                {selectedMail.attachments.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Paperclip className="w-3 h-3" /> Attachments
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedMail.attachments.map((att) => (
                        <button
                          key={att.attachmentId}
                          type="button"
                          onClick={() =>
                            void downloadGmailAttachment(
                              selectedMail.id,
                              att.attachmentId,
                              att.filename,
                              att.mimeType
                            ).catch((err) =>
                              setError(err instanceof Error ? err.message : "Download failed.")
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B0F17] px-2.5 py-1.5 text-[11px] text-emerald-300 hover:border-emerald-400/50"
                        >
                          <Download className="w-3 h-3" />
                          <span>{att.filename}</span>
                          <span className="text-slate-500">
                            ({Math.max(1, Math.round(att.size / 1024))}KB)
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <textarea
                  rows={4}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={`Reply to ${selectedMail.from}...`}
                  className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={!replyBody.trim()}
                  onClick={() =>
                    setConfirmState({
                      title: "Send reply in thread?",
                      detail: `To: ${selectedMail.from}\nRe: ${selectedMail.subject}\n\n${replyBody.slice(0, 240)}`,
                      confirmLabel: "Send Reply",
                      run: async () => {
                        await replyToGmailThread({
                          originalMessage: selectedMail,
                          body: replyBody,
                        });
                        setReplyBody("");
                        setStatusMsg("Reply sent in thread.");
                        await refreshActiveTab();
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] hover:bg-emerald-400 disabled:opacity-40"
                >
                  <Reply className="w-3.5 h-3.5" />
                  Reply in Thread
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">Compose Email</h2>
                <input
                  type="email"
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="Recipient (to@example.com)"
                  className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  placeholder="Subject"
                  className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <textarea
                  rows={7}
                  value={mailBody}
                  onChange={(e) => setMailBody(e.target.value)}
                  placeholder="Write your message..."
                  className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!mailTo.trim() || !mailSubject.trim()}
                    onClick={() =>
                      setConfirmState({
                        title: "Send email now?",
                        detail: `To: ${mailTo}\nSubject: ${mailSubject}\n\n${mailBody.slice(0, 240)}`,
                        confirmLabel: "Send Email",
                        run: async () => {
                          await sendGmailMessage({ to: mailTo, subject: mailSubject, body: mailBody });
                          setMailTo("");
                          setMailSubject("");
                          setMailBody("");
                          setStatusMsg("Email sent.");
                          await refreshActiveTab();
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] hover:bg-emerald-400 disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Email
                  </button>
                  <button
                    type="button"
                    disabled={!mailSubject.trim() && !mailBody.trim()}
                    onClick={() =>
                      setConfirmState({
                        title: "Save Gmail draft?",
                        detail: `To: ${mailTo || "(none)"}\nSubject: ${mailSubject || "(none)"}`,
                        confirmLabel: "Save Draft",
                        run: async () => {
                          await createGmailDraft({ to: mailTo, subject: mailSubject, body: mailBody });
                          setStatusMsg("Draft saved to Gmail.");
                        },
                      })
                    }
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15 disabled:opacity-40"
                  >
                    Save Draft
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Calendar with Free-Slot Finder, Reschedule & Recurrence */}
      {subTab === "calendar" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">Upcoming 7 Days</h2>
                <div className="flex items-center gap-2">
                  <select
                    value={freeDuration}
                    onChange={(e) => setFreeDuration(Number(e.target.value))}
                    className="bg-[#0B0F17] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-slate-200"
                  >
                    <option value={15}>15m</option>
                    <option value={30}>30m</option>
                    <option value={45}>45m</option>
                    <option value={60}>60m</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleFindFreeSlots()}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-white/15"
                  >
                    <Clock className="w-3 h-3" /> Find Open Slots
                  </button>
                </div>
              </div>

              {freeSlots.length > 0 && (
                <div className="rounded-lg border border-emerald-400/30 bg-emerald-950/25 p-3 space-y-1.5">
                  <div className="text-[11px] font-medium text-emerald-200">
                    Suggested open {freeDuration}-minute slots (click to pre-fill):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {freeSlots.map((slot) => (
                      <button
                        key={slot.start}
                        type="button"
                        onClick={() => {
                          const toLocal = (iso: string) => {
                            const d = new Date(iso);
                            const p = (n: number) => String(n).padStart(2, "0");
                            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
                              d.getHours()
                            )}:${p(d.getMinutes())}`;
                          };
                          setEvStart(toLocal(slot.start));
                          setEvEnd(toLocal(slot.end));
                        }}
                        className="rounded border border-emerald-400/30 bg-[#0B0F17] px-2 py-1 text-[10px] font-mono text-emerald-200 hover:bg-emerald-500/20"
                      >
                        {new Date(slot.start).toLocaleString([], {
                          weekday: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {loading && events.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">Loading calendar events...</p>
              ) : events.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No upcoming events found.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-[380px] overflow-y-auto">
                  {events.map((ev) => (
                    <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {ev.summary}
                        </div>
                        <div className="text-[11px] font-mono text-emerald-400">
                          {new Date(ev.start).toLocaleString()}
                        </div>
                        {ev.location && (
                          <div className="text-[11px] text-slate-400 truncate">{ev.location}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditEvent(ev)}
                          className="p-1.5 text-slate-500 hover:text-emerald-300"
                          title="Reschedule / edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: "Delete calendar event?",
                              detail: `"${ev.summary}" on ${new Date(ev.start).toLocaleString()}`,
                              confirmLabel: "Delete Event",
                              destructive: true,
                              run: async () => {
                                await deleteCalendarEvent(ev.id, ev.calendarId);
                                setStatusMsg(`Deleted "${ev.summary}".`);
                                await refreshActiveTab();
                              },
                            })
                          }
                          className="p-1.5 text-slate-500 hover:text-rose-400"
                          aria-label="Delete event"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  {editingEventId ? "Reschedule / Edit Event" : "Schedule New Event"}
                </h2>
                {editingEventId && (
                  <button
                    type="button"
                    onClick={resetEventForm}
                    className="text-xs text-slate-400 hover:text-slate-100"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <input
                type="text"
                value={evSummary}
                onChange={(e) => setEvSummary(e.target.value)}
                placeholder="Event title"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-[11px] text-slate-400 space-y-1">
                  <span>Start</span>
                  <input
                    type="datetime-local"
                    value={evStart}
                    onChange={(e) => setEvStart(e.target.value)}
                    className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>
                <label className="text-[11px] text-slate-400 space-y-1">
                  <span>End</span>
                  <input
                    type="datetime-local"
                    value={evEnd}
                    onChange={(e) => setEvEnd(e.target.value)}
                    className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </label>
              </div>
              <input
                type="text"
                value={evLocation}
                onChange={(e) => setEvLocation(e.target.value)}
                placeholder="Location or meeting link (optional)"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <input
                type="text"
                value={evAttendees}
                onChange={(e) => setEvAttendees(e.target.value)}
                placeholder="Attendees comma-separated (optional)"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <select
                value={evRecurrence}
                onChange={(e) => setEvRecurrence(e.target.value)}
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="">Does not repeat</option>
                <option value="RRULE:FREQ=DAILY">Repeats daily</option>
                <option value="RRULE:FREQ=WEEKLY">Repeats weekly</option>
                <option value="RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">Repeats weekdays</option>
                <option value="RRULE:FREQ=MONTHLY">Repeats monthly</option>
              </select>
              <button
                type="button"
                disabled={!evSummary.trim() || !evStart || !evEnd}
                onClick={() => {
                  const startMs = new Date(evStart).getTime();
                  const endMs = new Date(evEnd).getTime();
                  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
                    setError("Event end time must be after the start time.");
                    return;
                  }
                  const attendees = evAttendees
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  setConfirmState({
                    title: editingEventId ? "Update calendar event?" : "Create Google Calendar event?",
                    detail: `"${evSummary}"\n${new Date(evStart).toLocaleString()} – ${new Date(
                      evEnd
                    ).toLocaleString()}${evRecurrence ? `\n${evRecurrence}` : ""}`,
                    confirmLabel: editingEventId ? "Save Changes" : "Create Event",
                    run: async () => {
                      if (editingEventId) {
                        await updateCalendarEvent({
                          eventId: editingEventId,
                          summary: evSummary.trim(),
                          startIso: new Date(evStart).toISOString(),
                          endIso: new Date(evEnd).toISOString(),
                          location: evLocation.trim() || undefined,
                          attendees,
                          recurrenceRule: evRecurrence,
                        });
                        setStatusMsg("Calendar event updated.");
                      } else {
                        await createCalendarEvent({
                          summary: evSummary.trim(),
                          startIso: new Date(evStart).toISOString(),
                          endIso: new Date(evEnd).toISOString(),
                          location: evLocation.trim() || undefined,
                          attendees,
                          recurrenceRule: evRecurrence || undefined,
                        });
                        setStatusMsg("Event added to Google Calendar.");
                      }
                      resetEventForm();
                      await refreshActiveTab();
                    },
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] hover:bg-emerald-400 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingEventId ? "Update Event" : "Create Event"}
              </button>
            </section>
          </div>
        </div>
      )}

      {/* Tasks */}
      {subTab === "tasks" && (
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-100">Google Tasks</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTaskTitle.trim()) return;
                const title = newTaskTitle.trim();
                setConfirmState({
                  title: "Add Google Task?",
                  detail: title,
                  confirmLabel: "Add Task",
                  run: async () => {
                    await createTask({ title });
                    setNewTaskTitle("");
                    setStatusMsg(`Added task "${title}".`);
                    await refreshActiveTab();
                  },
                });
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="New task title..."
                className="w-60 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <button
                type="submit"
                disabled={!newTaskTitle.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-[#021409] disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
          </div>
          {loading && tasks.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Loading tasks...</p>
          ) : tasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No tasks found.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {tasks.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: t.status === "completed" ? "Reopen task?" : "Mark task complete?",
                        detail: t.title,
                        confirmLabel: t.status === "completed" ? "Reopen" : "Complete",
                        run: async () => {
                          await completeTask(t.id, t.status !== "completed", t.taskListId);
                          await refreshActiveTab();
                        },
                      })
                    }
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                  >
                    {t.status === "completed" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                    <span
                      className={`truncate ${
                        t.status === "completed" ? "line-through text-slate-500" : "text-slate-100"
                      }`}
                    >
                      {t.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: "Delete task?",
                        detail: t.title,
                        confirmLabel: "Delete",
                        destructive: true,
                        run: async () => {
                          await deleteTask(t.id, t.taskListId);
                          await refreshActiveTab();
                        },
                      })
                    }
                    className="p-1 text-slate-500 hover:text-rose-400"
                    aria-label="Delete task"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Drive Read + Create Folder + Upload */}
      {subTab === "drive" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-100">Google Drive Files</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void refreshActiveTab();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={driveQuery}
                  onChange={(e) => setDriveQuery(e.target.value)}
                  placeholder="Search filenames..."
                  className="w-48 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-slate-200 hover:bg-white/15"
                >
                  Search
                </button>
              </form>
            </div>
            {loading && files.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">Loading Drive files...</p>
            ) : files.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No Drive files found.</p>
            ) : (
              <div className="divide-y divide-white/10 max-h-[380px] overflow-y-auto">
                {files.map((f) => (
                  <div key={f.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-100 font-medium truncate">{f.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {f.id} · {f.modifiedTime ? new Date(f.modifiedTime).toLocaleString() : ""}
                      </div>
                    </div>
                    {f.webViewLink && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 shrink-0"
                      >
                        Open
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <FolderPlus className="w-3.5 h-3.5 text-emerald-400" /> Create Folder
              </h3>
              <div className="flex gap-2">
                <input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name"
                  className="flex-1 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={!newFolderName.trim()}
                  onClick={() =>
                    setConfirmState({
                      title: "Create Google Drive folder?",
                      detail: `Folder name: "${newFolderName.trim()}"`,
                      confirmLabel: "Create Folder",
                      run: async () => {
                        await createDriveFolder(newFolderName.trim());
                        setNewFolderName("");
                        setStatusMsg("Folder created in Google Drive.");
                        await refreshActiveTab();
                      },
                    })
                  }
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Create
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-white/10">
              <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-emerald-400" /> Upload Text File
              </h3>
              <input
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
                placeholder="notes.txt"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              />
              <textarea
                rows={4}
                value={uploadText}
                onChange={(e) => setUploadText(e.target.value)}
                placeholder="Paste text or markdown to upload..."
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                disabled={!uploadName.trim() || !uploadText.trim()}
                onClick={() =>
                  setConfirmState({
                    title: "Upload file to Google Drive?",
                    detail: `Filename: ${uploadName.trim()} (${uploadText.length} chars)`,
                    confirmLabel: "Upload",
                    run: async () => {
                      await uploadDriveFile({
                        name: uploadName.trim(),
                        content: uploadText,
                        mimeType: "text/plain",
                      });
                      setUploadText("");
                      setStatusMsg(`Uploaded "${uploadName.trim()}" to Drive.`);
                      await refreshActiveTab();
                    },
                  })
                }
                className="w-full rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
              >
                Upload to Drive
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Docs & Sheets */}
      {subTab === "docs" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400" /> Google Docs
            </h2>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="New Doc title"
              className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <textarea
              rows={3}
              value={docInitText}
              onChange={(e) => setDocInitText(e.target.value)}
              placeholder="Initial content (optional)"
              className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="button"
              disabled={!docTitle.trim()}
              onClick={() =>
                setConfirmState({
                  title: "Create Google Doc?",
                  detail: `Title: "${docTitle.trim()}"`,
                  confirmLabel: "Create Doc",
                  run: async () => {
                    const doc = await createGoogleDoc(docTitle.trim(), docInitText);
                    setDocIdInput(doc.documentId);
                    setDocTitle("");
                    setDocInitText("");
                    setStatusMsg(`Created Doc "${doc.title}" (ID: ${doc.documentId}).`);
                  },
                })
              }
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
            >
              Create Doc
            </button>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <input
                value={docIdInput}
                onChange={(e) => setDocIdInput(e.target.value)}
                placeholder="Document ID to read or append"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
              />
              <textarea
                rows={2}
                value={docAppendText}
                onChange={(e) => setDocAppendText(e.target.value)}
                placeholder="Text to append..."
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!docIdInput.trim()}
                  onClick={async () => {
                    try {
                      const d = await readGoogleDocText(docIdInput.trim());
                      setDocReadPreview(`${d.title}\n\n${d.text}`);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Failed to read Doc.");
                    }
                  }}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                >
                  Read Doc
                </button>
                <button
                  type="button"
                  disabled={!docIdInput.trim() || !docAppendText.trim()}
                  onClick={() =>
                    setConfirmState({
                      title: "Append text to Google Doc?",
                      detail: `Doc ID: ${docIdInput.trim()}\n\n${docAppendText.slice(0, 200)}`,
                      confirmLabel: "Append",
                      run: async () => {
                        await appendGoogleDocText(docIdInput.trim(), docAppendText);
                        setDocAppendText("");
                        setStatusMsg("Text appended to Google Doc.");
                      },
                    })
                  }
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Append Text
                </button>
              </div>
              {docReadPreview && (
                <pre className="max-h-36 overflow-auto rounded-lg bg-[#0B0F17] border border-white/10 p-2.5 text-[11px] text-slate-300 whitespace-pre-wrap">
                  {docReadPreview}
                </pre>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Google Sheets
            </h2>
            <div className="flex gap-2">
              <input
                value={sheetTitle}
                onChange={(e) => setSheetTitle(e.target.value)}
                placeholder="New Sheet title"
                className="flex-1 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="button"
                disabled={!sheetTitle.trim()}
                onClick={() =>
                  setConfirmState({
                    title: "Create Google Sheet?",
                    detail: `Title: "${sheetTitle.trim()}"`,
                    confirmLabel: "Create Sheet",
                    run: async () => {
                      const s = await createGoogleSheet(sheetTitle.trim());
                      setSheetIdInput(s.spreadsheetId);
                      setSheetTitle("");
                      setStatusMsg(`Created Sheet "${s.title}" (ID: ${s.spreadsheetId}).`);
                    },
                  })
                }
                className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"
              >
                Create
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <input
                value={sheetIdInput}
                onChange={(e) => setSheetIdInput(e.target.value)}
                placeholder="Spreadsheet ID"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
              />
              <input
                value={sheetRange}
                onChange={(e) => setSheetRange(e.target.value)}
                placeholder="Sheet1!A1:D10"
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-mono"
              />
              <textarea
                rows={3}
                value={sheetCsvInput}
                onChange={(e) => setSheetCsvInput(e.target.value)}
                placeholder={"CSV rows to write, e.g.\nName,Status\nLaunch,Ready"}
                className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!sheetIdInput.trim()}
                  onClick={async () => {
                    try {
                      const data = await readGoogleSheetRange(sheetIdInput.trim(), sheetRange);
                      setSheetReadPreview(
                        data.values.map((r) => r.join(" | ")).join("\n") || "(empty range)"
                      );
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Failed to read Sheet.");
                    }
                  }}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                >
                  Read Range
                </button>
                <button
                  type="button"
                  disabled={!sheetIdInput.trim() || !sheetCsvInput.trim()}
                  onClick={() => {
                    const parseRow = (line: string) => {
                      const out: string[] = [];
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
                        } else if (ch === "," && !inQuotes) {
                          out.push(cur.trim());
                          cur = "";
                        } else {
                          cur += ch;
                        }
                      }
                      out.push(cur.trim());
                      return out;
                    };
                    const rows = sheetCsvInput
                      .split(/\r?\n/)
                      .filter((l) => l.trim().length > 0)
                      .map(parseRow);
                    setConfirmState({
                      title: "Write rows to Google Sheet?",
                      detail: `Range: ${sheetRange}\nRows: ${rows.length}`,
                      confirmLabel: "Write Cells",
                      run: async () => {
                        const updated = await writeGoogleSheetRange(
                          sheetIdInput.trim(),
                          sheetRange,
                          rows
                        );
                        setStatusMsg(`Updated ${updated} cells in ${sheetRange}.`);
                      },
                    });
                  }}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Write Range
                </button>
              </div>
              {sheetReadPreview && (
                <pre className="max-h-36 overflow-auto rounded-lg bg-[#0B0F17] border border-white/10 p-2.5 text-[11px] font-mono text-slate-300 whitespace-pre-wrap">
                  {sheetReadPreview}
                </pre>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Local Windows Outlook COM Fallback */}
      {subTab === "outlook" && (
        <section className="rounded-xl border border-white/10 bg-[#131924] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-100">
              Local Microsoft Outlook Fallback (Windows COM)
            </h2>
            <p className="text-xs text-slate-400">
              {isElectron
                ? "Reads or drafts email directly against your locally installed desktop Outlook app without Google OAuth."
                : "Available inside the packaged Windows desktop app (.exe) when Microsoft Outlook is installed."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleOutlook("listInbox")}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/15"
            >
              Read Outlook Inbox
            </button>
            <button
              type="button"
              onClick={() => void handleOutlook("listCalendar")}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/15"
            >
              Read Outlook Calendar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={outlookTo}
              onChange={(e) => setOutlookTo(e.target.value)}
              placeholder="Recipient email"
              className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
            <input
              value={outlookSubject}
              onChange={(e) => setOutlookSubject(e.target.value)}
              placeholder="Subject"
              className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <textarea
            rows={3}
            value={outlookBody}
            onChange={(e) => setOutlookBody(e.target.value)}
            placeholder="Message body..."
            className="w-full bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-slate-100"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!outlookSubject.trim()}
              onClick={() => void handleOutlook("draftEmail")}
              className="rounded-lg bg-white/10 px-3.5 py-1.5 text-xs text-slate-200 disabled:opacity-40"
            >
              Save Outlook Draft
            </button>
            <button
              type="button"
              disabled={!outlookTo.trim() || !outlookSubject.trim()}
              onClick={() =>
                setConfirmState({
                  title: "Send via local Outlook?",
                  detail: `To: ${outlookTo}\nSubject: ${outlookSubject}`,
                  confirmLabel: "Send via Outlook",
                  run: async () => {
                    await handleOutlook("sendEmail");
                  },
                })
              }
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
            >
              Send via Outlook
            </button>
          </div>
          {outlookOutput && (
            <pre className="max-h-48 overflow-auto rounded-lg bg-[#0B0F17] border border-white/10 p-3 text-[11px] font-mono text-slate-300 whitespace-pre-wrap">
              {outlookOutput}
            </pre>
          )}
        </section>
      )}

      {/* Mandatory Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-xl border border-white/15 bg-[#131924] p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">{confirmState.title}</h3>
            <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed bg-[#0B0F17] border border-white/10 rounded-lg p-3">
              {confirmState.detail}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-white/10 text-slate-200 hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void runConfirmed()}
                className={`px-4 py-2 rounded-lg text-xs font-semibold ${
                  confirmState.destructive
                    ? "bg-rose-500 text-white hover:bg-rose-400"
                    : "bg-emerald-500 text-[#021409] hover:bg-emerald-400"
                }`}
              >
                {confirmBusy ? "Working..." : confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
