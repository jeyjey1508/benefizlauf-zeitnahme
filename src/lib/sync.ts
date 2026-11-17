// Anbindung an den Server des Veranstalters: Login, Event/Run-Auswahl, Startzeit und Upload der Zielzeiten.
//
// Die API kennt zwei Streams (Zeiten und Scans) und ordnet sie über die Reihenfolge einander zu.
// - Ein-Gerät-Betrieb: Jeder Scan geht als Zeit-Eintrag UND als Scan-Eintrag mit derselben laufenden Nummer raus.
//   Damit stimmt die Reihenfolge immer überein.
// - Zwei-Handy-Betrieb: Das Zeitnahme-Handy sendet nur Zeiten, das QR-Scan-Handy nur Scans. Der Server ordnet
//   beides über die Reihenfolge zu – die Scans müssen also in der Reihenfolge des Zieleinlaufs erfolgen.
//
// Login-Daten liegen in einem eigenen Speicher (nicht im JSON-Backup). Das Passwort wird nie gespeichert.

import { useSyncExternalStore } from 'react';
import { ApiError, api, fromApiTime, labelOf, normalizeBaseUrl, runsOf, toApiTime } from './api';
import type { ApiRecord, FinishScan, FinishTime, UploadWarning } from './api';
import { getState, roleOf, setState } from './store';
import type { AppState, Scan, TimeEntry } from './types';

const KEY = 'benefizlauf-zeitnahme.server.v1';
const BATCH = 200;

export interface RunRef {
  id: number;
  label: string;
}

export interface StartSync {
  iso: string;
  runIds: number[];
  sentAt?: string;
  error?: string;
}

export interface UploadReport {
  at: string;
  sent: number;
  warnings: UploadWarning[];
  error?: string;
}

export interface ServerState {
  baseUrl: string;
  token: string | null;
  expiresAt: string | null;
  user: string;
  eventId: number | null;
  eventLabel: string;
  runs: RunRef[];
  /** Nächste freie laufende Nummer je Event – bleibt auch nach „Zielzeiten löschen“ erhalten */
  nextNumber: Record<string, number>;
  start: StartSync | null;
  lastUpload: UploadReport | null;
  /** Offene Server-Warnungen je laufender Nummer (z. B. unbekannte Startnummer) */
  warnings: Record<string, UploadWarning>;
}

const initial = (): ServerState => ({
  baseUrl: '',
  token: null,
  expiresAt: null,
  user: '',
  eventId: null,
  eventLabel: '',
  runs: [],
  nextNumber: {},
  start: null,
  lastUpload: null,
  warnings: {},
});

function load(): ServerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initial(), ...(JSON.parse(raw) as ServerState) };
  } catch {
    /* neu beginnen */
  }
  return initial();
}

let server = load();
const listeners = new Set<() => void>();

function setServer(update: (s: ServerState) => ServerState) {
  server = update(server);
  try {
    localStorage.setItem(KEY, JSON.stringify(server));
  } catch {
    /* Speicher voll – Login geht dann beim Neustart verloren, Messdaten nicht */
  }
  listeners.forEach((l) => l());
}

export const getServer = () => server;
export const useServer = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, getServer);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      server = load();
      listeners.forEach((l) => l());
    }
  });
}

/* ---------------- Status ---------------- */

export const isLoggedIn = (s = server) =>
  !!s.token && (!s.expiresAt || Date.parse(s.expiresAt) > Date.now());

/** Abgelaufen/ungültig: Token weg, Auswahl und Messdaten bleiben */
function dropSession() {
  setServer((s) => ({ ...s, token: null, expiresAt: null }));
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.needsLogin) dropSession();
    throw e;
  }
}

/** Ein Eintrag, der hochgeladen wird: Scan (mit Startnummer) oder Zeitstempel des Zeitnahme-Handys */
type Entry = Scan | TimeEntry;
type Stream = 'scans' | 'times';

const desired = (e: Entry) => (e.deleted ? 'disabled' : 'active');
const isScan = (e: Entry): e is Scan => 'bib' in e;

/**
 * Was dieses Gerät hochlädt: Ein-Gerät-Betrieb → Scans in beide Streams, Zeitnahme-Handy → nur Zeiten,
 * QR-Scan-Handy → nur Scans.
 */
function streamOf(st: AppState): Stream {
  return roleOf(st) === 'zeit' ? 'times' : 'scans';
}

/** Nur auf diesem Gerät erfasste Einträge. Korrekturen passieren in der Web-App des Veranstalters. */
const uploadable = (e: Entry, deviceId: string) => e.device === deviceId && (!isScan(e) || e.source !== 'korrektur');

function needsUpload(e: Entry, deviceId: string, eventId: number | null): boolean {
  if (eventId === null || !uploadable(e, deviceId)) return false;
  if (e.api?.event === eventId) return e.api.sent !== desired(e);
  return !e.deleted;
}

export interface SyncCounts {
  pending: number;
  synced: number;
  /** Einträge, die nicht automatisch übertragen werden (Korrekturen, andere Geräte) */
  local: number;
}

export function syncCounts(st: AppState, eventId: number | null): SyncCounts {
  const c: SyncCounts = { pending: 0, synced: 0, local: 0 };
  const list: Entry[] = streamOf(st) === 'times' ? st.times : st.scans;
  for (const e of list) {
    if (!uploadable(e, st.deviceId)) {
      if (!e.deleted) c.local++;
    } else if (needsUpload(e, st.deviceId, eventId)) c.pending++;
    else if (!e.deleted && e.api?.event === eventId) c.synced++;
  }
  return c;
}

/* ---------------- Verbindung & Login ---------------- */

export function setBaseUrl(raw: string) {
  const baseUrl = normalizeBaseUrl(raw);
  if (baseUrl === server.baseUrl) return;
  // Anderer Server → alte Session und Auswahl passen nicht mehr
  setServer((s) => ({ ...initial(), baseUrl, nextNumber: s.nextNumber }));
}

export async function login(email: string, password: string) {
  const s = await api.login(server.baseUrl, email.trim(), password);
  let user = email.trim();
  try {
    user = labelOf(await api.me(server.baseUrl, s.session_token), user);
  } catch {
    /* Anzeige-Name ist nicht wichtig */
  }
  setServer((st) => ({ ...st, token: s.session_token, expiresAt: fromApiTime(s.expires_at), user }));
}

/** Abmelden: Token lokal löschen, Messdaten bleiben. Server-Widerruf nur, wenn online. */
export async function logout() {
  const { baseUrl, token } = server;
  dropSession();
  if (token) await api.logout(baseUrl, token).catch(() => undefined);
}

export const loadEvents = () => guard(() => api.events(server.baseUrl, server.token!));

export async function loadRuns(eventId: number): Promise<ApiRecord[]> {
  const ev = await guard(() => api.event(server.baseUrl, server.token!, eventId));
  return runsOf(ev);
}

export function selectEvent(eventId: number | null, eventLabel = '') {
  setServer((s) =>
    s.eventId === eventId ? { ...s, eventLabel } : { ...s, eventId, eventLabel, runs: [], start: null, warnings: {} },
  );
}

export function selectRuns(runs: RunRef[]) {
  setServer((s) => ({ ...s, runs }));
}

/* ---------------- Startzeit ---------------- */

/** Startzeit für die gewählten Runs vormerken und sofort senden (falls möglich). */
export function queueStartTime(iso: string | null) {
  if (!iso || !server.runs.length) {
    setServer((s) => ({ ...s, start: null }));
    return Promise.resolve();
  }
  setServer((s) => ({ ...s, start: { iso, runIds: s.runs.map((r) => r.id) } }));
  return sendStartTime().catch(() => undefined);
}

let startBusy = false;

/** Vorgemerkte Startzeit senden. Wirft bei Fehler; der Fehler steht auch in server.start.error. */
export async function sendStartTime() {
  const job = server.start;
  if (!job || job.sentAt || startBusy || !isLoggedIn()) return;
  startBusy = true;
  try {
    for (const runId of job.runIds) await guard(() => api.setStartTime(server.baseUrl, server.token!, runId, job.iso));
    setServer((s) => (s.start?.iso === job.iso ? { ...s, start: { ...job, sentAt: new Date().toISOString() } } : s));
  } catch (e) {
    setServer((s) => (s.start?.iso === job.iso ? { ...s, start: { ...job, error: (e as Error).message } } : s));
    throw e;
  } finally {
    startBusy = false;
  }
}

/** Startzeit des ersten gewählten Runs vom Server lesen */
export async function fetchStartTime(): Promise<string | null> {
  const run = server.runs[0];
  if (!run) return null;
  const r = await guard(() => api.run(server.baseUrl, server.token!, run.id));
  return fromApiTime(r.start_time as string | undefined);
}

/* ---------------- Zielzeiten hochladen ---------------- */

const listOf = (st: AppState, stream: Stream): Entry[] => (stream === 'times' ? st.times : st.scans);

function patchList(stream: Stream, fn: (e: Entry) => Entry) {
  setState((st) =>
    stream === 'times'
      ? { ...st, times: st.times.map((e) => fn(e) as TimeEntry) }
      : { ...st, scans: st.scans.map((e) => fn(e) as Scan) },
  );
}

/** Laufende Nummern vergeben (in Reihenfolge der Zielzeit). Werden gespeichert, bevor etwas gesendet wird. */
function assignNumbers(eventId: number, stream: Stream) {
  const st = getState();
  const all = [...st.scans, ...st.times];
  const todo = listOf(st, stream)
    .filter((e) => uploadable(e, st.deviceId) && !e.deleted && e.api?.event !== eventId)
    .sort((a, b) => a.ts.localeCompare(b.ts));
  if (!todo.length) return;

  // Ein Zähler je Event für alle Einträge dieses Geräts – Nummern wiederholen sich nie, auch nach Rollenwechsel
  const used = all.filter((e) => e.api?.event === eventId).map((e) => e.api!.number);
  let next = Math.max(server.nextNumber[eventId] ?? 0, used.length ? Math.max(...used) + 1 : 0);
  const numbers = new Map<string, number>();
  for (const e of todo) numbers.set(e.id, next++);

  patchList(stream, (e) => (numbers.has(e.id) ? { ...e, api: { event: eventId, number: numbers.get(e.id)! } } : e));
  setServer((s) => ({ ...s, nextNumber: { ...s.nextNumber, [eventId]: next } }));
}

let uploadBusy = false;
export const isUploading = () => uploadBusy;

const timeRow = (e: Entry): FinishTime => ({ number: e.api!.number, time: toApiTime(e.ts), disabled: !!e.deleted });
const scanRow = (e: Scan): FinishScan => ({
  number: e.api!.number,
  raw_value: e.bib,
  scan_time: toApiTime(e.ts),
  disabled: !!e.deleted,
});

/**
 * Messdaten hochladen. mode "pending": nur neue und geänderte, "all": alle dieses Geräts erneut.
 * Übermittelte Nummern ersetzen die Einträge auf dem Server, mehrfaches Senden ist also unschädlich.
 */
export async function uploadScans(mode: 'pending' | 'all' = 'pending'): Promise<UploadReport> {
  const eventId = server.eventId;
  if (eventId === null) throw new ApiError('Bitte zuerst eine Veranstaltung wählen.', -1);
  if (!isLoggedIn()) throw new ApiError('Bitte zuerst anmelden.', 401);
  if (uploadBusy) throw new ApiError('Upload läuft bereits.', -1);
  uploadBusy = true;

  const report: UploadReport = { at: new Date().toISOString(), sent: 0, warnings: [] };
  try {
    // Ausstehende Startzeit zuerst – ohne sie kann der Server keine Laufzeiten berechnen
    await sendStartTime().catch(() => undefined);

    const stream = streamOf(getState());
    const role = roleOf(getState());
    assignNumbers(eventId, stream);
    const st = getState();
    const batch = listOf(st, stream).filter(
      (e) =>
        e.api?.event === eventId &&
        uploadable(e, st.deviceId) &&
        (mode === 'all' ? e.api.sent !== undefined || !e.deleted : needsUpload(e, st.deviceId, eventId)),
    );

    for (let i = 0; i < batch.length; i += BATCH) {
      const part = batch.slice(i, i + BATCH);
      const scans = part.filter(isScan);
      const sendTimes = role !== 'scan';
      const sendScans = role !== 'zeit';

      const t = sendTimes ? await guard(() => api.finishTimes(server.baseUrl, server.token!, eventId, part.map(timeRow))) : null;
      const s = sendScans ? await guard(() => api.finishScans(server.baseUrl, server.token!, eventId, scans.map(scanRow))) : null;
      const accepted = (r: typeof t) => new Set(r?.accepted_numbers ?? []);
      const tOk = accepted(t);
      const sOk = accepted(s);
      const ok = new Set(
        part.map((e) => e.api!.number).filter((n) => (!sendTimes || tOk.has(n)) && (!sendScans || sOk.has(n))),
      );
      const fresh = [...(t?.warnings ?? []), ...(s?.warnings ?? [])];
      report.warnings.push(...fresh);

      // Bestätigten Zustand merken (den Zustand, der gesendet wurde – nicht einen inzwischen geänderten)
      const sentState = new Map(part.map((e) => [e.id, desired(e)] as const));
      patchList(stream, (e) =>
        sentState.has(e.id) && e.api && ok.has(e.api.number) ? { ...e, api: { ...e.api, sent: sentState.get(e.id) } } : e,
      );
      report.sent += ok.size;
      setServer((sv) => {
        const warnings = { ...sv.warnings };
        for (const n of ok) delete warnings[n];
        for (const w of fresh) warnings[w.number] = w;
        return { ...sv, warnings };
      });
    }
  } catch (e) {
    report.error = (e as Error).message;
    throw Object.assign(e as Error, { report });
  } finally {
    uploadBusy = false;
    setServer((s) => ({ ...s, lastUpload: report }));
  }
  return report;
}

// Ausstehende Startzeit nachsenden, sobald wieder Netz da ist
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void sendStartTime().catch(() => undefined));
}
