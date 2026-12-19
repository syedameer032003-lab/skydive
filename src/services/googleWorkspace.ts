import { getApp, getApps, initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";
import type {
  FreeBusySlot,
  GmailAttachmentInfo,
  GmailFullMessage,
  WorkspaceAccountHint,
  WorkspaceToolName,
} from "../types/skydive";

export const WORKSPACE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/tasks",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

export const DEFAULT_GOOGLE_LOGIN_HINT = "syedameer032003@gmail.com";
const ACCOUNT_HINTS_STORAGE_KEY = "skydive.workspace.accountHints";

function buildProvider(loginHint?: string): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    p.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: "select_account",
  };
  if (loginHint && loginHint.trim()) {
    params.login_hint = loginHint.trim();
  }
  p.setCustomParameters(params);
  return p;
}

export function loadWorkspaceAccountHints(): WorkspaceAccountHint[] {
  try {
    const raw = localStorage.getItem(ACCOUNT_HINTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceAccountHint[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((h) => h && typeof h.email === "string" && h.email.includes("@"));
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [
    {
      email: DEFAULT_GOOGLE_LOGIN_HINT,
      label: "Primary",
      addedAt: new Date().toISOString(),
    },
  ];
}

export function saveWorkspaceAccountHints(hints: WorkspaceAccountHint[]): void {
  try {
    // Only email hint labels are persisted; OAuth access tokens stay strictly in memory.
    const clean = hints
      .filter((h) => h && typeof h.email === "string" && h.email.includes("@"))
      .map((h) => ({
        email: h.email.trim().toLowerCase(),
        label: h.label?.trim() || undefined,
        addedAt: h.addedAt || new Date().toISOString(),
      }));
    localStorage.setItem(ACCOUNT_HINTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage errors
  }
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setOnWorkspaceUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

export function initWorkspaceAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleWorkspaceSignIn(loginHint?: string): Promise<{
  user: User;
  accessToken: string;
} | null> {
  try {
    isSigningIn = true;
    const provider = buildProvider(loginHint ?? DEFAULT_GOOGLE_LOGIN_HINT);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Failed to obtain Google Workspace access token.");
    }
    cachedAccessToken = credential.accessToken;
    if (result.user.email) {
      const existing = loadWorkspaceAccountHints();
      const emailLower = result.user.email.toLowerCase();
      if (!existing.some((h) => h.email.toLowerCase() === emailLower)) {
        saveWorkspaceAccountHints([
          ...existing,
          { email: emailLower, addedAt: new Date().toISOString() },
        ]);
      }
    }
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

export async function workspaceLogout(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

async function wsFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error("Not signed in to Google Workspace.");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    cachedAccessToken = null;
    onUnauthorizedCallback?.();
    throw new Error("Google Workspace session expired. Please sign in again.");
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let message = `Workspace API error (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      if (errText) message = `${message}: ${errText.slice(0, 200)}`;
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as unknown as T;
  return (await res.json()) as T;
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeBase64Url(input: string): string {
  return encodeBase64Utf8(input).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlToUtf8(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildRawMimeMessage(opts: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string;
}): string {
  const safeTo = opts.to.replace(/[\r\n]/g, " ").trim();
  const safeSubject = opts.subject.replace(/[\r\n]/g, " ").trim();
  const headers = [
    `To: ${safeTo}`,
    `Subject: =?UTF-8?B?${encodeBase64Utf8(safeSubject)}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  if (opts.inReplyTo) {
    headers.push(`In-Reply-To: ${opts.inReplyTo.replace(/[\r\n]/g, "").trim()}`);
  }
  if (opts.references) {
    headers.push(`References: ${opts.references.replace(/[\r\n]/g, " ").trim()}`);
  }
  return encodeBase64Url(`${headers.join("\r\n")}\r\n\r\n${opts.body}`);
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
}

export interface CalendarListEntry {
  id: string;
  summary: string;
  primary?: boolean;
}

export interface CalendarEventItem {
  id: string;
  calendarId: string;
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  htmlLink?: string;
  attendees?: string[];
  recurrence?: string[];
}

export interface GoogleTaskItem {
  id: string;
  taskListId: string;
  title: string;
  notes?: string;
  due?: string;
  status: "needsAction" | "completed";
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

function getHeaderValue(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string
): string {
  const hit = (headers || []).find((h) => h.name?.toLowerCase() === name.toLowerCase());
  return hit?.value || "";
}

interface GmailPayloadNode {
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPayloadNode[];
}

function extractGmailBodyAndAttachments(node: GmailPayloadNode | undefined): {
  plain: string;
  html: string;
  attachments: GmailAttachmentInfo[];
} {
  let plain = "";
  let html = "";
  const attachments: GmailAttachmentInfo[] = [];
  if (!node) return { plain, html, attachments };

  const visit = (p: GmailPayloadNode) => {
    if (p.filename && p.body?.attachmentId) {
      attachments.push({
        filename: p.filename,
        mimeType: p.mimeType || "application/octet-stream",
        attachmentId: p.body.attachmentId,
        size: p.body.size || 0,
      });
    } else if (p.body?.data) {
      if (p.mimeType === "text/plain" && !plain) {
        plain = decodeBase64UrlToUtf8(p.body.data);
      } else if (p.mimeType === "text/html" && !html) {
        html = decodeBase64UrlToUtf8(p.body.data);
      }
    }
    if (Array.isArray(p.parts)) {
      for (const child of p.parts) visit(child);
    }
  };
  visit(node);
  return { plain, html, attachments };
}

export async function listGmailMessages(
  query = "",
  maxResults = 12
): Promise<GmailMessageSummary[]> {
  const limit = Math.max(1, Math.min(30, Number(maxResults) || 12));
  const q = new URLSearchParams({
    maxResults: String(limit),
  });
  if (query.trim()) q.set("q", query.trim());

  const list = await wsFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${q.toString()}`
  );
  const refs = list.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, limit).map(async (ref) => {
      const msg = await wsFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        labelIds?: string[];
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          ref.id
        )}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`
      );
      const headers = msg.payload?.headers;
      return {
        id: msg.id,
        threadId: msg.threadId,
        from: getHeaderValue(headers, "From") || "Unknown sender",
        to: getHeaderValue(headers, "To"),
        subject: getHeaderValue(headers, "Subject") || "(No subject)",
        date: getHeaderValue(headers, "Date"),
        snippet: msg.snippet || "",
        unread: Boolean(msg.labelIds?.includes("UNREAD")),
      } satisfies GmailMessageSummary;
    })
  );

  return details;
}

export async function getGmailMessageFull(id: string): Promise<GmailFullMessage> {
  const msg = await wsFetch<{
    id: string;
    threadId: string;
    snippet?: string;
    payload?: GmailPayloadNode;
  }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`
  );
  const headers = msg.payload?.headers;
  const extracted = extractGmailBodyAndAttachments(msg.payload);
  const bodyText = extracted.plain.trim() || stripHtmlTags(extracted.html) || msg.snippet || "";
  return {
    id: msg.id,
    threadId: msg.threadId,
    messageIdHeader: getHeaderValue(headers, "Message-ID") || undefined,
    referencesHeader: getHeaderValue(headers, "References") || undefined,
    from: getHeaderValue(headers, "From") || "Unknown sender",
    to: getHeaderValue(headers, "To"),
    subject: getHeaderValue(headers, "Subject") || "(No subject)",
    date: getHeaderValue(headers, "Date"),
    bodyText,
    attachments: extracted.attachments,
  };
}

export async function downloadGmailAttachment(
  messageId: string,
  attachmentId: string,
  filename: string,
  mimeType = "application/octet-stream"
): Promise<void> {
  const res = await wsFetch<{ data?: string }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      messageId
    )}/attachments/${encodeURIComponent(attachmentId)}`
  );
  if (!res.data) throw new Error("Attachment payload was empty.");
  const base64 = res.data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeName =
    String(filename || "attachment")
      .replace(/[\\/:*?"<>|\r\n\0]/g, "_")
      .trim() || "attachment";
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function sendGmailMessage(opts: {
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
}): Promise<{ id: string; threadId: string }> {
  const raw = buildRawMimeMessage({
    to: opts.to,
    subject: opts.subject,
    body: opts.body,
    inReplyTo: opts.inReplyTo,
    references: opts.references,
  });
  const payload: Record<string, string> = { raw };
  if (opts.threadId) payload.threadId = opts.threadId;
  return wsFetch<{ id: string; threadId: string }>(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function replyToGmailThread(opts: {
  originalMessage: GmailFullMessage;
  body: string;
}): Promise<{ id: string; threadId: string }> {
  const orig = opts.originalMessage;
  const replySubject = orig.subject.toLowerCase().startsWith("re:")
    ? orig.subject
    : `Re: ${orig.subject}`;
  const refs = [orig.referencesHeader, orig.messageIdHeader].filter(Boolean).join(" ").trim();
  const extractAddr = (raw: string) => {
    const m = raw.match(/<([^>]+)>/);
    return m ? m[1] : raw.trim();
  };
  return sendGmailMessage({
    to: extractAddr(orig.from),
    subject: replySubject,
    body: opts.body,
    threadId: orig.threadId,
    inReplyTo: orig.messageIdHeader,
    references: refs || undefined,
  });
}

export async function createGmailDraft(opts: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const raw = buildRawMimeMessage({
    to: opts.to,
    subject: opts.subject,
    body: opts.body,
  });
  return wsFetch<{ id: string }>(
    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
    {
      method: "POST",
      body: JSON.stringify({ message: { raw } }),
    }
  );
}

export async function trashGmailMessage(id: string): Promise<void> {
  await wsFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}/trash`,
    { method: "POST" }
  );
}

export async function listCalendars(): Promise<CalendarListEntry[]> {
  const data = await wsFetch<{ items?: Array<{ id: string; summary: string; primary?: boolean }> }>(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=20"
  );
  return (data.items || []).map((c) => ({
    id: c.id,
    summary: c.summary,
    primary: Boolean(c.primary),
  }));
}

export async function listCalendarEvents(opts: {
  calendarId?: string;
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
} = {}): Promise<CalendarEventItem[]> {
  const calendarId = opts.calendarId || "primary";
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const q = new URLSearchParams({
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(Math.max(1, Math.min(30, opts.maxResults ?? 15))),
    timeMin: opts.timeMin || now.toISOString(),
    timeMax: opts.timeMax || weekAhead.toISOString(),
  });
  const data = await wsFetch<{
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      attendees?: Array<{ email?: string }>;
      recurrence?: string[];
    }>;
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events?${q.toString()}`
  );
  return (data.items || []).map((ev) => ({
    id: ev.id,
    calendarId,
    summary: ev.summary || "(Untitled event)",
    description: ev.description,
    location: ev.location,
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    htmlLink: ev.htmlLink,
    attendees: (ev.attendees || []).map((a) => a.email || "").filter(Boolean),
    recurrence: ev.recurrence,
  }));
}

export async function findFreeSlots(opts: {
  timeMinIso: string;
  timeMaxIso: string;
  durationMinutes: number;
  calendarIds?: string[];
  workdayStartHour?: number;
  workdayEndHour?: number;
}): Promise<FreeBusySlot[]> {
  const ids =
    opts.calendarIds && opts.calendarIds.length > 0 ? opts.calendarIds : ["primary"];
  const busyIntervals: Array<{ start: number; end: number }> = [];

  try {
    const fb = await wsFetch<{
      calendars?: Record<string, { busy?: Array<{ start: string; end: string }> }>;
    }>("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      body: JSON.stringify({
        timeMin: opts.timeMinIso,
        timeMax: opts.timeMaxIso,
        items: ids.map((id) => ({ id })),
      }),
    });
    for (const cal of Object.values(fb.calendars || {})) {
      for (const b of cal.busy || []) {
        const s = Date.parse(b.start);
        const e = Date.parse(b.end);
        if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) {
          busyIntervals.push({ start: s, end: e });
        }
      }
    }
  } catch {
    // Fallback to querying events on each calendar if freeBusy fails
    for (const id of ids) {
      const evs = await listCalendarEvents({
        calendarId: id,
        timeMin: opts.timeMinIso,
        timeMax: opts.timeMaxIso,
        maxResults: 30,
      }).catch(() => []);
      for (const ev of evs) {
        const s = Date.parse(ev.start);
        const e = Date.parse(ev.end);
        if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) {
          busyIntervals.push({ start: s, end: e });
        }
      }
    }
  }

  busyIntervals.sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const iv of busyIntervals) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end) {
      last.end = Math.max(last.end, iv.end);
    } else {
      merged.push({ ...iv });
    }
  }

  const minMs = Date.parse(opts.timeMinIso);
  const maxMs = Date.parse(opts.timeMaxIso);
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs) || maxMs <= minMs) {
    return [];
  }
  const durationMinutes = Math.max(15, Number(opts.durationMinutes) || 30);
  const durMs = durationMinutes * 60 * 1000;
  const startHr = Math.max(0, Math.min(22, opts.workdayStartHour ?? 9));
  const endHr = Math.max(startHr + 1, Math.min(24, opts.workdayEndHour ?? 18));

  const slots: FreeBusySlot[] = [];
  let cursor = Math.max(minMs, Date.now());
  // Align cursor to next 15-minute mark
  cursor = Math.ceil(cursor / (15 * 60 * 1000)) * (15 * 60 * 1000);

  while (cursor + durMs <= maxMs && slots.length < 8) {
    const dStart = new Date(cursor);
    const dEnd = new Date(cursor + durMs);
    const hStart = dStart.getHours() + dStart.getMinutes() / 60;
    const hEnd = dEnd.getHours() + dEnd.getMinutes() / 60;
    const sameDay = dStart.toDateString() === dEnd.toDateString();

    if (!sameDay || hStart < startHr || hEnd > endHr) {
      const next = new Date(dStart);
      if (hStart >= endHr || !sameDay) {
        next.setDate(next.getDate() + 1);
      }
      next.setHours(startHr, 0, 0, 0);
      cursor = next.getTime();
      continue;
    }

    const conflict = merged.find((b) => cursor < b.end && cursor + durMs > b.start);
    if (conflict) {
      cursor = Math.ceil(conflict.end / (15 * 60 * 1000)) * (15 * 60 * 1000);
      continue;
    }

    slots.push({
      start: new Date(cursor).toISOString(),
      end: new Date(cursor + durMs).toISOString(),
      durationMinutes: Math.max(15, opts.durationMinutes || 30),
    });
    cursor += durMs;
  }

  return slots;
}

export async function createCalendarEvent(opts: {
  summary: string;
  startIso: string;
  endIso: string;
  description?: string;
  location?: string;
  attendees?: string[];
  recurrenceRule?: string;
  calendarId?: string;
}): Promise<CalendarEventItem> {
  const calendarId = opts.calendarId || "primary";
  const body: Record<string, unknown> = {
    summary: opts.summary,
    description: opts.description || undefined,
    location: opts.location || undefined,
    start: { dateTime: opts.startIso },
    end: { dateTime: opts.endIso },
  };
  if (opts.attendees && opts.attendees.length > 0) {
    body.attendees = opts.attendees.map((email) => ({ email: email.trim() })).filter((a) => a.email);
  }
  if (opts.recurrenceRule && opts.recurrenceRule.trim()) {
    const clean = opts.recurrenceRule.trim();
    body.recurrence = [clean.startsWith("RRULE:") ? clean : `RRULE:${clean}`];
  }
  const ev = await wsFetch<{
    id: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    recurrence?: string[];
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return {
    id: ev.id,
    calendarId,
    summary: ev.summary || opts.summary,
    description: ev.description,
    location: ev.location,
    start: ev.start?.dateTime || ev.start?.date || opts.startIso,
    end: ev.end?.dateTime || ev.end?.date || opts.endIso,
    htmlLink: ev.htmlLink,
    recurrence: ev.recurrence,
  };
}

export async function updateCalendarEvent(opts: {
  eventId: string;
  calendarId?: string;
  summary?: string;
  description?: string;
  location?: string;
  startIso?: string;
  endIso?: string;
  attendees?: string[];
  recurrenceRule?: string;
}): Promise<CalendarEventItem> {
  const calendarId = opts.calendarId || "primary";
  const patch: Record<string, unknown> = {};
  if (opts.summary !== undefined) patch.summary = opts.summary;
  if (opts.description !== undefined) patch.description = opts.description;
  if (opts.location !== undefined) patch.location = opts.location;
  if (opts.startIso) patch.start = { dateTime: opts.startIso };
  if (opts.endIso) patch.end = { dateTime: opts.endIso };
  if (opts.attendees) {
    patch.attendees = opts.attendees.map((email) => ({ email: email.trim() })).filter((a) => a.email);
  }
  if (opts.recurrenceRule !== undefined) {
    const clean = opts.recurrenceRule.trim();
    patch.recurrence = clean
      ? [clean.startsWith("RRULE:") ? clean : `RRULE:${clean}`]
      : [];
  }
  const ev = await wsFetch<{
    id: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    attendees?: Array<{ email?: string }>;
    recurrence?: string[];
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(opts.eventId)}`,
    { method: "PATCH", body: JSON.stringify(patch) }
  );
  return {
    id: ev.id,
    calendarId,
    summary: ev.summary || "(Untitled event)",
    description: ev.description,
    location: ev.location,
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    htmlLink: ev.htmlLink,
    attendees: (ev.attendees || []).map((a) => a.email || "").filter(Boolean),
    recurrence: ev.recurrence,
  };
}

export async function deleteCalendarEvent(
  eventId: string,
  calendarId = "primary"
): Promise<void> {
  await wsFetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events/${encodeURIComponent(eventId)}`,
    { method: "DELETE" }
  );
}

export async function listTasks(taskListId = "@default"): Promise<GoogleTaskItem[]> {
  const data = await wsFetch<{
    items?: Array<{
      id: string;
      title?: string;
      notes?: string;
      due?: string;
      status?: "needsAction" | "completed";
    }>;
  }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks?maxResults=30&showCompleted=true`
  );
  return (data.items || []).map((t) => ({
    id: t.id,
    taskListId,
    title: t.title || "(Untitled task)",
    notes: t.notes,
    due: t.due,
    status: t.status === "completed" ? "completed" : "needsAction",
  }));
}

export async function createTask(opts: {
  title: string;
  notes?: string;
  due?: string;
  taskListId?: string;
}): Promise<GoogleTaskItem> {
  const taskListId = opts.taskListId || "@default";
  const body: Record<string, string> = { title: opts.title };
  if (opts.notes) body.notes = opts.notes;
  if (opts.due) body.due = opts.due;
  const created = await wsFetch<{
    id: string;
    title?: string;
    notes?: string;
    due?: string;
    status?: "needsAction" | "completed";
  }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return {
    id: created.id,
    taskListId,
    title: created.title || opts.title,
    notes: created.notes,
    due: created.due,
    status: created.status === "completed" ? "completed" : "needsAction",
  };
}

export async function completeTask(
  taskId: string,
  completed: boolean,
  taskListId = "@default"
): Promise<GoogleTaskItem> {
  const updated = await wsFetch<{
    id: string;
    title?: string;
    notes?: string;
    due?: string;
    status?: "needsAction" | "completed";
  }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status: completed ? "completed" : "needsAction" }),
    }
  );
  return {
    id: updated.id,
    taskListId,
    title: updated.title || "(Untitled task)",
    notes: updated.notes,
    due: updated.due,
    status: updated.status === "completed" ? "completed" : "needsAction",
  };
}

export async function deleteTask(
  taskId: string,
  taskListId = "@default"
): Promise<void> {
  await wsFetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks/${encodeURIComponent(taskId)}`,
    { method: "DELETE" }
  );
}

export async function listDriveFiles(
  query = "",
  pageSize = 15
): Promise<DriveFileItem[]> {
  const escaped = query.trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = new URLSearchParams({
    pageSize: String(Math.max(1, Math.min(30, pageSize))),
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
    orderBy: "modifiedTime desc",
  });
  if (escaped) {
    q.set("q", `trashed = false and name contains '${escaped}'`);
  } else {
    q.set("q", "trashed = false");
  }
  const data = await wsFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${q.toString()}`
  );
  return data.files || [];
}

export async function createDriveFolder(
  name: string,
  parentId?: string
): Promise<DriveFileItem> {
  const body: Record<string, unknown> = {
    name: name.trim(),
    mimeType: "application/vnd.google-apps.folder",
  };
  if (parentId) body.parents = [parentId];
  return wsFetch<DriveFileItem>(
    "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink",
    { method: "POST", body: JSON.stringify(body) }
  );
}

export async function uploadDriveFile(opts: {
  name: string;
  content: string | Blob;
  mimeType?: string;
  parentId?: string;
}): Promise<DriveFileItem> {
  const token = cachedAccessToken;
  if (!token) throw new Error("Not signed in to Google Workspace.");
  const metadata: Record<string, unknown> = {
    name: opts.name.trim(),
    mimeType: opts.mimeType || "text/plain",
  };
  if (opts.parentId) metadata.parents = [opts.parentId];
  const form = new FormData();
  form.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" })
  );
  const contentBlob =
    opts.content instanceof Blob
      ? opts.content
      : new Blob([opts.content], { type: opts.mimeType || "text/plain" });
  form.append("file", contentBlob);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    onUnauthorizedCallback?.();
    throw new Error("Google Workspace session expired. Please sign in again.");
  }
  if (!res.ok) {
    throw new Error(`Drive upload failed (${res.status}).`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function createGoogleDoc(
  title: string,
  initialText = ""
): Promise<{ documentId: string; title: string; url: string }> {
  const created = await wsFetch<{ documentId: string; title: string }>(
    "https://docs.googleapis.com/v1/documents",
    { method: "POST", body: JSON.stringify({ title: title.trim() || "Untitled Doc" }) }
  );
  if (initialText.trim()) {
    await appendGoogleDocText(created.documentId, initialText);
  }
  return {
    documentId: created.documentId,
    title: created.title,
    url: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

export async function appendGoogleDocText(
  documentId: string,
  text: string
): Promise<void> {
  await wsFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              endOfSegmentLocation: {},
              text: text.endsWith("\n") ? text : `${text}\n`,
            },
          },
        ],
      }),
    }
  );
}

export async function readGoogleDocText(documentId: string): Promise<{
  title: string;
  text: string;
}> {
  const doc = await wsFetch<{
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    };
  }>(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`);
  const chunks: string[] = [];
  for (const el of doc.body?.content || []) {
    for (const run of el.paragraph?.elements || []) {
      if (run.textRun?.content) chunks.push(run.textRun.content);
    }
  }
  return { title: doc.title || "Untitled Doc", text: chunks.join("").trim() };
}

export async function createGoogleSheet(
  title: string
): Promise<{ spreadsheetId: string; title: string; url: string }> {
  const created = await wsFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
  }>("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    body: JSON.stringify({
      properties: { title: title.trim() || "Untitled Sheet" },
    }),
  });
  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    url:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };
}

export async function readGoogleSheetRange(
  spreadsheetId: string,
  range = "Sheet1!A1:F20"
): Promise<{ range: string; values: string[][] }> {
  const data = await wsFetch<{ range?: string; values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`
  );
  return { range: data.range || range, values: data.values || [] };
}

export async function writeGoogleSheetRange(
  spreadsheetId: string,
  range: string,
  values: string[][]
): Promise<number> {
  const data = await wsFetch<{ updatedCells?: number }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      body: JSON.stringify({ values }),
    }
  );
  return data.updatedCells || 0;
}

export function isMutatingWorkspaceCall(
  toolName: WorkspaceToolName,
  args: Record<string, unknown>
): boolean {
  const op = String(args.operation || "").toLowerCase();
  if (toolName === "workspaceGmail") {
    return op === "send" || op === "reply" || op === "trash" || op === "draft";
  }
  if (toolName === "workspaceCalendar") {
    return op === "create" || op === "update" || op === "delete";
  }
  if (toolName === "workspaceTasks") {
    return op === "create" || op === "complete" || op === "delete";
  }
  if (toolName === "workspaceDrive") {
    return op === "createfolder" || op === "upload";
  }
  if (toolName === "workspaceDocs") {
    return op === "create" || op === "append";
  }
  if (toolName === "workspaceSheets") {
    return op === "create" || op === "write";
  }
  if (toolName === "outlookAction") {
    return op === "sendemail" || op === "draftemail";
  }
  if (toolName === "officeWord") {
    return (
      op === "createdocument" ||
      op === "inserttext" ||
      op === "replacetext" ||
      op === "settrackchanges" ||
      op === "exportpdf"
    );
  }
  if (toolName === "officeExcel") {
    return (
      op === "writerange" ||
      op === "formatrange" ||
      op === "createchart" ||
      op === "exportpdf"
    );
  }
  if (toolName === "officePowerPoint") {
    return (
      op === "addslide" ||
      op === "updateslide" ||
      op === "replacetext" ||
      op === "exportpdf"
    );
  }
  if (toolName === "universalFile") {
    if (op === "organizefolder") {
      return args.dryRun === false;
    }
    return (
      op === "docxfindreplace" ||
      op === "extractarchive" ||
      op === "createarchive" ||
      op === "convertfile"
    );
  }
  return false;
}

export function summarizeWorkspaceCall(
  toolName: WorkspaceToolName,
  args: Record<string, unknown>
): { summary: string; target: string } {
  const op = String(args.operation || "").toLowerCase();
  if (toolName === "workspaceGmail") {
    if (op === "send") {
      return {
        summary: `Send email to ${String(args.to || "recipient")}: "${String(args.subject || "")}"`,
        target: String(args.to || "Gmail"),
      };
    }
    if (op === "reply") {
      return {
        summary: `Reply to email thread (${String(args.messageId || "latest")})`,
        target: "Gmail Thread",
      };
    }
    if (op === "draft") {
      return {
        summary: `Save Gmail draft to ${String(args.to || "recipient")}: "${String(args.subject || "")}"`,
        target: "Gmail Drafts",
      };
    }
    if (op === "trash") {
      return {
        summary: `Move email ${String(args.messageId || "")} to Trash`,
        target: "Gmail Trash",
      };
    }
    return { summary: `Search Gmail: ${String(args.query || "inbox")}`, target: "Gmail" };
  }
  if (toolName === "workspaceCalendar") {
    if (op === "create") {
      return {
        summary: `Create event "${String(args.summary || "New Event")}" (${String(args.startIso || "")})`,
        target: String(args.calendarId || "Primary Calendar"),
      };
    }
    if (op === "update") {
      return {
        summary: `Reschedule/update calendar event ${String(args.eventId || "")}`,
        target: String(args.calendarId || "Primary Calendar"),
      };
    }
    if (op === "delete") {
      return {
        summary: `Delete calendar event ${String(args.eventId || "")}`,
        target: String(args.calendarId || "Primary Calendar"),
      };
    }
    if (op === "freebusy") {
      return { summary: "Check open calendar slots", target: "Google Calendar" };
    }
    return { summary: "Check upcoming Google Calendar events", target: "Google Calendar" };
  }
  if (toolName === "workspaceTasks") {
    if (op === "create") {
      return { summary: `Create task: "${String(args.title || "")}"`, target: "Google Tasks" };
    }
    if (op === "complete") {
      return { summary: `Mark task ${String(args.taskId || "")} complete`, target: "Google Tasks" };
    }
    if (op === "delete") {
      return { summary: `Delete task ${String(args.taskId || "")}`, target: "Google Tasks" };
    }
    return { summary: "List Google Tasks", target: "Google Tasks" };
  }
  if (toolName === "workspaceDrive") {
    if (op === "createfolder") {
      return { summary: `Create Drive folder "${String(args.name || "New Folder")}"`, target: "Google Drive" };
    }
    if (op === "upload") {
      return { summary: `Upload "${String(args.name || "file.txt")}" to Drive`, target: "Google Drive" };
    }
    return {
      summary: `Search Google Drive: ${String(args.query || "recent files")}`,
      target: "Google Drive",
    };
  }
  if (toolName === "workspaceDocs") {
    if (op === "create") {
      return { summary: `Create Google Doc "${String(args.title || "Untitled")}"`, target: "Google Docs" };
    }
    if (op === "append") {
      return { summary: `Append text to Google Doc ${String(args.documentId || "")}`, target: "Google Docs" };
    }
    return { summary: `Read Google Doc ${String(args.documentId || "")}`, target: "Google Docs" };
  }
  if (toolName === "workspaceSheets") {
    if (op === "create") {
      return { summary: `Create Google Sheet "${String(args.title || "Untitled")}"`, target: "Google Sheets" };
    }
    if (op === "write") {
      return { summary: `Write cells ${String(args.range || "")} in Sheet ${String(args.spreadsheetId || "")}`, target: "Google Sheets" };
    }
    return { summary: `Read Google Sheet ${String(args.spreadsheetId || "")}`, target: "Google Sheets" };
  }
  if (toolName === "outlookAction") {
    if (op === "sendemail") {
      return { summary: `Send Outlook email to ${String(args.to || "")}`, target: "Local Outlook" };
    }
    return { summary: `Run local Outlook action: ${op}`, target: "Local Outlook" };
  }
  if (toolName === "ocrActiveWindow") {
    return { summary: "Extract text from active window via OCR", target: "Active Window" };
  }
  if (toolName === "officeContext") {
    return {
      summary: "Read live Word, Excel, PowerPoint, and File Explorer selection",
      target: "Microsoft Office",
    };
  }
  if (toolName === "officeWord") {
    return {
      summary: `Word: ${op}${args.filePath ? ` (${String(args.filePath)})` : ""}`,
      target: "Microsoft Word",
    };
  }
  if (toolName === "officeExcel") {
    const loc = `${args.sheet ? `${String(args.sheet)}!` : ""}${String(args.range || "selection")}`;
    return {
      summary: `Excel: ${op} on ${loc}`,
      target: "Microsoft Excel",
    };
  }
  if (toolName === "officePowerPoint") {
    return {
      summary: `PowerPoint: ${op}${args.slideIndex ? ` slide ${String(args.slideIndex)}` : ""}`,
      target: "Microsoft PowerPoint",
    };
  }
  if (toolName === "universalFile") {
    return {
      summary: `File engine: ${op}${args.path ? ` on ${String(args.path)}` : ""}`,
      target: "Local File Engine",
    };
  }
  return { summary: `Memory: ${op}`, target: "Long-Term Memory" };
}

export async function executeWorkspaceTool(
  toolName: WorkspaceToolName,
  args: Record<string, unknown>
): Promise<{ ok: boolean; message: string }> {
  if (!cachedAccessToken) {
    return {
      ok: false,
      message:
        "Google Workspace is not connected yet. Open the Google tab and click Sign in with Google first.",
    };
  }
  try {
    const op = String(args.operation || "list").toLowerCase();
    if (toolName === "workspaceGmail") {
      if (op === "list" || op === "search") {
        const msgs = await listGmailMessages(String(args.query || ""), Number(args.maxResults || 10));
        if (msgs.length === 0) return { ok: true, message: "No matching Gmail messages found." };
        return {
          ok: true,
          message: msgs
            .map(
              (m) =>
                `[${m.unread ? "UNREAD" : "READ"}] id=${m.id} | From: ${m.from} | Subject: ${m.subject} | ${m.snippet.slice(0, 120)}`
            )
            .join("\n"),
        };
      }
      if (op === "read") {
        const id = String(args.messageId || "").trim();
        if (!id) return { ok: false, message: "messageId is required to read an email." };
        const full = await getGmailMessageFull(id);
        const att =
          full.attachments.length > 0
            ? `\nAttachments: ${full.attachments.map((a) => `${a.filename} (${a.size}B)`).join(", ")}`
            : "";
        return {
          ok: true,
          message: `From: ${full.from}\nSubject: ${full.subject}\nDate: ${full.date}\n\n${full.bodyText.slice(0, 3500)}${att}`,
        };
      }
      if (op === "send") {
        const to = String(args.to || "").trim();
        const subject = String(args.subject || "").trim();
        const body = String(args.body || "");
        if (!to || !subject) return { ok: false, message: "Email recipient and subject are required." };
        const sent = await sendGmailMessage({ to, subject, body });
        return { ok: true, message: `Email sent to ${to} (id: ${sent.id}).` };
      }
      if (op === "reply") {
        const id = String(args.messageId || "").trim();
        const body = String(args.body || "");
        if (!id || !body) return { ok: false, message: "messageId and body are required to reply." };
        const orig = await getGmailMessageFull(id);
        const sent = await replyToGmailThread({ originalMessage: orig, body });
        return { ok: true, message: `Replied in thread ${sent.threadId} (id: ${sent.id}).` };
      }
      if (op === "draft") {
        const draft = await createGmailDraft({
          to: String(args.to || ""),
          subject: String(args.subject || ""),
          body: String(args.body || ""),
        });
        return { ok: true, message: `Saved Gmail draft (id: ${draft.id}).` };
      }
      if (op === "trash") {
        const id = String(args.messageId || "").trim();
        if (!id) return { ok: false, message: "messageId is required to trash an email." };
        await trashGmailMessage(id);
        return { ok: true, message: `Moved email ${id} to Trash.` };
      }
      return { ok: false, message: `Unknown Gmail operation: ${op}` };
    }

    if (toolName === "workspaceCalendar") {
      if (op === "list") {
        const events = await listCalendarEvents({
          calendarId: typeof args.calendarId === "string" ? args.calendarId : "primary",
          timeMin: typeof args.timeMin === "string" ? args.timeMin : undefined,
          timeMax: typeof args.timeMax === "string" ? args.timeMax : undefined,
          maxResults: Number(args.maxResults || 12),
        });
        if (events.length === 0) return { ok: true, message: "No upcoming calendar events found." };
        return {
          ok: true,
          message: events
            .map((e) => `id=${e.id} | ${e.start} -> ${e.end} | ${e.summary}${e.location ? ` @ ${e.location}` : ""}`)
            .join("\n"),
        };
      }
      if (op === "freebusy") {
        const now = new Date();
        const timeMinIso =
          typeof args.timeMin === "string" ? args.timeMin : now.toISOString();
        const timeMaxIso =
          typeof args.timeMax === "string"
            ? args.timeMax
            : new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
        const durationMinutes = Number(args.durationMinutes || 30);
        const slots = await findFreeSlots({ timeMinIso, timeMaxIso, durationMinutes });
        if (slots.length === 0) return { ok: true, message: "No open slots found in that window." };
        return {
          ok: true,
          message: slots
            .map((s) => `${new Date(s.start).toLocaleString()} -> ${new Date(s.end).toLocaleTimeString()}`)
            .join("\n"),
        };
      }
      if (op === "create") {
        const summary = String(args.summary || "").trim();
        const startIso = String(args.startIso || "").trim();
        const endIso = String(args.endIso || "").trim();
        if (!summary || !startIso || !endIso) {
          return { ok: false, message: "summary, startIso, and endIso are required." };
        }
        const ev = await createCalendarEvent({
          summary,
          startIso,
          endIso,
          description: typeof args.description === "string" ? args.description : undefined,
          location: typeof args.location === "string" ? args.location : undefined,
          attendees: Array.isArray(args.attendees) ? args.attendees.map(String) : undefined,
          recurrenceRule: typeof args.recurrenceRule === "string" ? args.recurrenceRule : undefined,
          calendarId: typeof args.calendarId === "string" ? args.calendarId : "primary",
        });
        return { ok: true, message: `Created calendar event "${ev.summary}" (${ev.start}).` };
      }
      if (op === "update") {
        const eventId = String(args.eventId || "").trim();
        if (!eventId) return { ok: false, message: "eventId is required." };
        const ev = await updateCalendarEvent({
          eventId,
          calendarId: typeof args.calendarId === "string" ? args.calendarId : "primary",
          summary: typeof args.summary === "string" ? args.summary : undefined,
          description: typeof args.description === "string" ? args.description : undefined,
          location: typeof args.location === "string" ? args.location : undefined,
          startIso: typeof args.startIso === "string" ? args.startIso : undefined,
          endIso: typeof args.endIso === "string" ? args.endIso : undefined,
          attendees: Array.isArray(args.attendees) ? args.attendees.map(String) : undefined,
          recurrenceRule: typeof args.recurrenceRule === "string" ? args.recurrenceRule : undefined,
        });
        return { ok: true, message: `Updated event "${ev.summary}" (${ev.start}).` };
      }
      if (op === "delete") {
        const eventId = String(args.eventId || "").trim();
        if (!eventId) return { ok: false, message: "eventId is required." };
        await deleteCalendarEvent(
          eventId,
          typeof args.calendarId === "string" ? args.calendarId : "primary"
        );
        return { ok: true, message: `Deleted calendar event ${eventId}.` };
      }
      return { ok: false, message: `Unknown Calendar operation: ${op}` };
    }

    if (toolName === "workspaceTasks") {
      if (op === "list") {
        const tasks = await listTasks();
        if (tasks.length === 0) return { ok: true, message: "Your Google Tasks list is empty." };
        return {
          ok: true,
          message: tasks
            .map((t) => `[${t.status === "completed" ? "DONE" : "OPEN"}] id=${t.id} | ${t.title}${t.due ? ` (due ${t.due.slice(0, 10)})` : ""}`)
            .join("\n"),
        };
      }
      if (op === "create") {
        const title = String(args.title || "").trim();
        if (!title) return { ok: false, message: "Task title is required." };
        const t = await createTask({
          title,
          notes: typeof args.notes === "string" ? args.notes : undefined,
          due: typeof args.due === "string" ? args.due : undefined,
        });
        return { ok: true, message: `Created task "${t.title}".` };
      }
      if (op === "complete") {
        const taskId = String(args.taskId || "").trim();
        if (!taskId) return { ok: false, message: "taskId is required." };
        const t = await completeTask(taskId, true);
        return { ok: true, message: `Marked task "${t.title}" completed.` };
      }
      if (op === "delete") {
        const taskId = String(args.taskId || "").trim();
        if (!taskId) return { ok: false, message: "taskId is required." };
        await deleteTask(taskId);
        return { ok: true, message: `Deleted task ${taskId}.` };
      }
      return { ok: false, message: `Unknown Tasks operation: ${op}` };
    }

    if (toolName === "workspaceDrive") {
      if (op === "createfolder") {
        const name = String(args.name || "").trim();
        if (!name) return { ok: false, message: "Folder name is required." };
        const f = await createDriveFolder(
          name,
          typeof args.parentId === "string" ? args.parentId : undefined
        );
        return { ok: true, message: `Created Drive folder "${f.name}" (id: ${f.id}).` };
      }
      if (op === "upload") {
        const name = String(args.name || "").trim();
        const content = String(args.content || "");
        if (!name) return { ok: false, message: "File name is required." };
        const f = await uploadDriveFile({
          name,
          content,
          mimeType: typeof args.mimeType === "string" ? args.mimeType : "text/plain",
          parentId: typeof args.parentId === "string" ? args.parentId : undefined,
        });
        return { ok: true, message: `Uploaded "${f.name}" to Google Drive (${f.webViewLink || f.id}).` };
      }
      if (!op || op === "list" || op === "search") {
        const files = await listDriveFiles(String(args.query || ""), Number(args.maxResults || 12));
        if (files.length === 0) return { ok: true, message: "No matching Google Drive files found." };
        return {
          ok: true,
          message: files
            .map((f) => `id=${f.id} | ${f.name} (${f.mimeType})${f.webViewLink ? ` - ${f.webViewLink}` : ""}`)
            .join("\n"),
        };
      }
      return { ok: false, message: `Unsupported Drive operation: ${String(args.operation || "")}` };
    }

    if (toolName === "workspaceDocs") {
      if (op === "create") {
        const doc = await createGoogleDoc(
          String(args.title || "Untitled Doc"),
          typeof args.text === "string" ? args.text : ""
        );
        return { ok: true, message: `Created Google Doc "${doc.title}" (${doc.url}).` };
      }
      if (op === "append") {
        const id = String(args.documentId || "").trim();
        const text = String(args.text || "");
        if (!id || !text) return { ok: false, message: "documentId and text are required." };
        await appendGoogleDocText(id, text);
        return { ok: true, message: `Appended text to Google Doc ${id}.` };
      }
      if (op === "read") {
        const id = String(args.documentId || "").trim();
        if (!id) return { ok: false, message: "documentId is required." };
        const doc = await readGoogleDocText(id);
        return { ok: true, message: `${doc.title}:\n\n${doc.text.slice(0, 3500)}` };
      }
      return { ok: false, message: `Unknown Docs operation: ${op}` };
    }

    if (toolName === "workspaceSheets") {
      if (op === "create") {
        const sheet = await createGoogleSheet(String(args.title || "Untitled Sheet"));
        return { ok: true, message: `Created Google Sheet "${sheet.title}" (${sheet.url}).` };
      }
      if (op === "read") {
        const id = String(args.spreadsheetId || "").trim();
        if (!id) return { ok: false, message: "spreadsheetId is required." };
        const data = await readGoogleSheetRange(
          id,
          typeof args.range === "string" ? args.range : "Sheet1!A1:F20"
        );
        const formatted = data.values.map((r) => r.join(" | ")).join("\n");
        return { ok: true, message: `${data.range}:\n${formatted || "(empty)"}` };
      }
      if (op === "write") {
        const id = String(args.spreadsheetId || "").trim();
        const range = String(args.range || "Sheet1!A1").trim();
        const values = Array.isArray(args.values)
          ? (args.values as unknown[]).map((row) =>
              Array.isArray(row) ? row.map((v) => String(v ?? "")) : [String(row ?? "")]
            )
          : [];
        if (!id || values.length === 0) {
          return { ok: false, message: "spreadsheetId and non-empty values array are required." };
        }
        const cells = await writeGoogleSheetRange(id, range, values);
        return { ok: true, message: `Updated ${cells} cells in ${range}.` };
      }
      return { ok: false, message: `Unknown Sheets operation: ${op}` };
    }

    return { ok: false, message: `Unknown Workspace tool: ${toolName}` };
  } catch (err: unknown) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Google Workspace request failed.",
    };
  }
}

export async function buildDailyBriefingText(): Promise<{
  summary: string;
  unreadCount: number;
  todayEventCount: number;
  openTaskCount: number;
}> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const [unreadMsgs, todayEvents, allTasks] = await Promise.all([
    listGmailMessages("is:unread", 8).catch(() => []),
    listCalendarEvents({
      timeMin: startOfDay.toISOString(),
      timeMax: endOfDay.toISOString(),
      maxResults: 12,
    }).catch(() => []),
    listTasks().catch(() => []),
  ]);
  const openTasks = allTasks.filter((t) => t.status === "needsAction");

  const lines: string[] = [
    `Daily Briefing (${new Date().toLocaleDateString()})`,
    `Unread emails: ${unreadMsgs.length}`,
    ...unreadMsgs.slice(0, 4).map((m) => `  • ${m.from}: ${m.subject}`),
    `Today's events: ${todayEvents.length}`,
    ...todayEvents.slice(0, 4).map((e) => `  • ${e.start.slice(11, 16) || "All day"} — ${e.summary}`),
    `Open tasks: ${openTasks.length}`,
    ...openTasks.slice(0, 4).map((t) => `  • ${t.title}`),
  ];

  return {
    summary: lines.join("\n"),
    unreadCount: unreadMsgs.length,
    todayEventCount: todayEvents.length,
    openTaskCount: openTasks.length,
  };
}
