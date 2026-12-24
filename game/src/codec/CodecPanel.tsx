// CodecPanel — the React rendering of Marlowe's codec call, sharing
// codec.css and the portrait with the vanilla CodecCall used by the
// slice HUD. Same panel, same frequency, same typewriter: one
// presentation for Marlowe everywhere she speaks. See CodecCall.ts for
// the design note.
import { useEffect, useRef, useState } from "react";
import "./codec.css";
import { MARLOWE_FREQ, MARLOWE_NAMEPLATE, MARLOWE_FULLNAME } from "./CodecCall";
import portraitUrl from "../assets/marlowe-portrait.jpg?inline";

const TYPE_CPS = 150;

function useTypewriter(text: string): { shown: string; typing: boolean } {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(text.length, Math.floor(((t - t0) / 1000) * TYPE_CPS));
      setN(k);
      if (k < text.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return { shown: text.slice(0, n), typing: n < text.length };
}

export interface CodecPanelProps {
  /** beat title shown under the nameplate */
  subject: string;
  line: string;
  /** the "learned" takeaway — shown on the final line only */
  learned?: string | null;
  /** e.g. "2/3" */
  progress?: string;
  last?: boolean;
  onAdvance(): void;
  onSkip(): void;
}

export function CodecPanel({ subject, line, learned, progress, last, onAdvance, onSkip }: CodecPanelProps) {
  const { shown, typing } = useTypewriter(line);
  const rootRef = useRef<HTMLDivElement>(null);

  // signal-lock flicker when the call opens (mount) — line changes get
  // the static flicker on the line itself via the key change below.
  useEffect(() => {
    rootRef.current?.animate(
      [
        { opacity: 0, translate: "0 10px", scale: "0.98", filter: "brightness(2.4)" },
        { opacity: 1, translate: "0 0", scale: "1", filter: "brightness(1.3)", offset: 0.55 },
        { opacity: 1, translate: "0 0", scale: "1", filter: "brightness(1)" },
      ],
      { duration: 240, easing: "ease-out" },
    );
  }, []);

  return (
    <div
      ref={rootRef}
      className={`bg-codec${typing ? " speaking" : ""}`}
      data-codec="marlowe"
      role="dialog"
      aria-label={`Radio call from ${MARLOWE_FULLNAME}`}
      onClick={onAdvance}
      style={{ cursor: "pointer" }}
    >
      <div className="bg-codec-head">
        <div>
          <div className="bg-codec-name">{MARLOWE_NAMEPLATE}</div>
          <div className="bg-codec-subject">{subject || MARLOWE_FULLNAME}</div>
        </div>
        <div className="bg-codec-freq">
          <span className="bg-codec-freq-label">FREQ</span>{" "}
          <span className="bg-codec-freq-num">{MARLOWE_FREQ}</span>
          <span className="bg-codec-bars"><i /><i /><i /><i /><i /></span>
        </div>
      </div>
      <div className="bg-codec-body">
        <div className="bg-codec-portrait">
          <img alt={MARLOWE_FULLNAME} src={portraitUrl} />
          <div className="bg-codec-scan" />
        </div>
        <div className="bg-codec-main">
          <div className="bg-codec-line" key={line}>
            {shown}
            {typing && <span className="bg-codec-cursor" />}
          </div>
          {learned && <div className="bg-codec-learned">{learned}</div>}
          <div className="bg-codec-foot">
            <span className="bg-codec-wave">
              {Array.from({ length: 14 }, (_, i) => <i key={i} />)}
            </span>
            {progress && <span className="bg-codec-progress">{progress}</span>}
            <span style={{ display: "inline-flex", gap: 6 }}>
              <button
                type="button"
                className="bg-codec-btn"
                aria-label={last ? "End call" : "Next line"}
                onClick={(e) => { e.stopPropagation(); onAdvance(); }}
              >
                {last ? "Got it" : "Next"}
              </button>
              <button
                type="button"
                className="bg-codec-btn"
                aria-label="Skip this call"
                onClick={(e) => { e.stopPropagation(); onSkip(); }}
              >
                Skip
              </button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
