export type Distance = '3.0' | '5.7';
export type Discipline = 'Lauf' | 'Walk';
export type FieldId = '3.0-Lauf' | '3.0-Walk' | '5.7-Lauf' | '5.7-Walk';

/** Manuell gesetzter Status. "auto" = gewertet, wenn gescannt, sonst DNS. */
export type ManualStatus = 'auto' | 'DNS' | 'DNF' | 'DSQ';
export type ResultStatus = 'gewertet' | 'DNS' | 'DNF' | 'DSQ';

export interface Participant {
  bib: string;
  firstName: string;
  lastName: string;
  distance: Distance;
  discipline: Discipline;
  team: string;
  status: ManualStatus;
}

export type ScanSource = 'kamera' | 'manuell' | 'korrektur';

export interface Scan {
  id: string;
  bib: string;
  /** Zielzeitpunkt als ISO-Zeitstempel */
  ts: string;
  /** Bruttozeit in Sekunden zum Zeitpunkt des Scans */
  elapsedSec: number;
  device: string;
  source: ScanSource;
  /** Gelöschte Scans bleiben als Markierung erhalten, damit das Zusammenführen sie nicht zurückholt. */
  deleted?: boolean;
  /** Server-Upload: Event, laufende Nummer (bleibt fest) und zuletzt bestätigter Zustand */
  api?: ScanApiState;
}

export interface ScanApiState {
  event: number;
  number: number;
  sent?: 'active' | 'disabled';
}

export type ScanOutcome = 'ok' | 'saved_unknown' | 'duplicate' | 'unknown' | 'early' | 'nostart' | 'empty' | 'invalid';

/** Aufgabe des Geräts im Ziel: ein Gerät für alles, oder zwei Handys (Zeitnahme + QR-Scan) wie in der Server-API */
export type DeviceRole = 'single' | 'zeit' | 'scan';

/** Zeitstempel vom Zeitnahme-Handy (ohne Startnummer – die liefert das Scan-Handy) */
export interface TimeEntry {
  id: string;
  /** Zielzeitpunkt als ISO-Zeitstempel */
  ts: string;
  device: string;
  deleted?: boolean;
  api?: ScanApiState;
}

export interface ScanEvent {
  id: string;
  at: string;
  outcome: ScanOutcome;
  input: string;
  scanId?: string;
  message: string;
}

export interface Settings {
  eventName: string;
  startTime: string | null;
  deviceName: string;
  /** Fehlt bei älteren Daten → 'single' */
  role?: DeviceRole;
}

export interface AppState {
  version: 1;
  deviceId: string;
  settings: Settings;
  participants: Participant[];
  scans: Scan[];
  times: TimeEntry[];
  events: ScanEvent[];
  checklist: { scannerTested: boolean; dismissed: boolean };
}
