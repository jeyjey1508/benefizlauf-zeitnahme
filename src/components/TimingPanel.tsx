import { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Undo2 } from 'lucide-react';
import { addTime, positions, undoTime, useAppState } from '../lib/store';
import { clockTime, elapsedSeconds, formatDuration } from '../lib/time';
import { useNow } from '../lib/hooks';
import { feedbackSuccess, unlockAudio } from '../lib/feedback';
import { confirmDialog, toast } from './ui';

/** Zwei Berührungen innerhalb dieser Zeit sind ein Prellen, kein zweiter Läufer */
const DEBOUNCE_MS = 120;

/**
 * Zeitnahme-Handy im Zwei-Handy-Betrieb: Für jeden Läufer beim Überqueren der Ziellinie einmal tippen.
 * Die Startnummern erfasst das QR-Scan-Handy danach in derselben Reihenfolge.
 */
export function TimingPanel() {
  const s = useAppState();
  const now = useNow(250);
  const start = s.settings.startTime;
  const last = useRef(0);
  const [pulse, setPulse] = useState(0);

  const pos = useMemo(() => positions(s.times), [s.times]);
  const count = pos.size;
  const recent = useMemo(() => [...s.times].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 30), [s.times]);

  function tap() {
    const t = Date.now();
    if (t - last.current < DEBOUNCE_MS) return;
    last.current = t;
    unlockAudio();
    addTime(t);
    feedbackSuccess();
    setPulse((p) => p + 1);
  }

  // Leertaste/Enter oder ein Bluetooth-Auslöser (sendet meist Enter) lösen ebenfalls aus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.repeat || el.closest('input, textarea, select, dialog, button')) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function undo(id: string, n: number | undefined) {
    const ok = await confirmDialog({
      title: 'Zeitstempel zurücknehmen?',
      message: `Einlauf ${n ?? ''} wird entfernt. Nur für Fehltipps – sonst passt die Reihenfolge zum Scan-Handy nicht mehr.`,
      confirmLabel: 'Zurücknehmen',
      danger: true,
    });
    if (ok) {
      undoTime(id);
      toast('Zeitstempel zurückgenommen.');
    }
  }

  const running = start ? now >= Date.parse(start) : false;

  return (
    <div className="scan-layout">
      <div className="stack">
        <div className="card clock">
          <div>
            <div className="clock-label">{start ? (running ? 'Laufzeit' : 'Start in') : 'Uhrzeit'}</div>
            <div className="clock-value">
              {start
                ? running
                  ? formatDuration(elapsedSeconds(start, now))
                  : `-${formatDuration(Math.ceil((Date.parse(start) - now) / 1000))}`
                : clockTime(new Date(now).toISOString())}
            </div>
          </div>
          <div className="clock-side">
            <div>Im Ziel</div>
            <div className="num" style={{ fontWeight: 800, fontSize: '1.6rem', color: 'var(--text)' }}>
              {count}
            </div>
          </div>
        </div>

        <button
          key={pulse}
          className={`tap-button${pulse ? ' flash' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            tap();
          }}
          onClick={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Zieleinlauf erfassen"
        >
          <Flag />
          <span className="tap-label">Ziel</span>
          <span className="tap-sub">Nächster: Einlauf {count + 1}</span>
        </button>
        <p className="hint" style={{ textAlign: 'center' }}>
          Für jeden Läufer beim Überqueren der Ziellinie einmal tippen. Das Scan-Handy scannt danach die Karten in
          derselben Reihenfolge.
        </p>
      </div>

      <section className="card">
        <div className="section-head">
          <h2 className="section-title">Letzte Einläufe</h2>
          <span className="muted num">{count} erfasst</span>
        </div>
        {recent.length === 0 ? (
          <p className="muted" style={{ padding: '20px 16px' }}>
            Noch keine Einläufe.
          </p>
        ) : (
          recent.map((t) => {
            const n = pos.get(t.id);
            return (
              <div key={t.id} className={`log-row${t.deleted ? ' log-undone' : ''}`}>
                <div className="log-time">{clockTime(t.ts)}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="log-title">
                    <span className="num">{t.deleted ? 'Zurückgenommen' : `Einlauf ${n}`}</span>
                  </div>
                  {start && !t.deleted && (
                    <div className="log-sub">Laufzeit {formatDuration(Math.max(0, elapsedSeconds(start, Date.parse(t.ts))))}</div>
                  )}
                </div>
                {t.deleted ? (
                  <span className="badge">Gelöscht</span>
                ) : (
                  <button
                    className="btn btn-ghost btn-icon"
                    aria-label="Zeitstempel zurücknehmen"
                    title="Zeitstempel zurücknehmen"
                    onClick={() => undo(t.id, n)}
                  >
                    <Undo2 />
                  </button>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
