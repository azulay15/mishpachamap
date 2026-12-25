"use client";

import { useEffect } from "react";
import { ScoreChip } from "./ScoreChip";
import { MMIcon } from "@/lib/icons";
import { useFocusTrap } from "@/lib/useFocusTrap";

type Props = {
  /** Neighborhood Hebrew name to show in the header. */
  neighborhoodHe: string;
  /** GreenScore 0-100: green share of the neighborhood, 25% or more = 100. */
  score: number;
  onClose: () => void;
};

export function GreenScoreSheet({ neighborhoodHe, score, onClose }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>(true);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.35)",
        zIndex: 50,
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`הסבר על GreenScore עבור ${neighborhoodHe}`}
    >
      <div
        ref={trapRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 12,
          width: "min(560px, 100%)",
          maxHeight: "calc(100vh - 48px)",
          overflow: "auto",
          boxShadow: "var(--shadow-xl)",
          display: "flex",
          flexDirection: "column",
        }}
        className="mm-scroll mm-modal-content"
      >
        {/* Header */}
        <header
          style={{
            padding: "18px 20px",
            display: "grid",
            gridTemplateColumns: "auto 1fr auto",
            alignItems: "center",
            gap: 14,
            borderBottom: "1px solid var(--stroke-weak)",
          }}
        >
          <ScoreChip value={score} color="var(--green-positive)" size="lg" />
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
              GreenScore · {neighborhoodHe}
            </h3>
            <div style={{ fontSize: 12, color: "var(--grey-500)", marginTop: 2 }}>
              כמה מהשטח של השכונה ירוק
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mm-btn mm-btn-ghost mm-btn-sm"
            aria-label="סגור"
            style={{ padding: 6 }}
          >
            <MMIcon name="x" size={16} />
          </button>
        </header>

        <div style={{ padding: "16px 20px", fontSize: 14, lineHeight: "22px", color: "var(--grey-900)" }}>
          <p style={{ margin: 0 }}>
            {score >= 100
              ? "לפחות 25% משטח השכונה"
              : score > 0
                ? `כ-${Math.max(1, Math.round(score / 4))}% משטח השכונה`
                : "כמעט שום חלק משטח השכונה לא"}{" "}
            מסומן כפארק, גינה, חורשה או שטח פתוח.
          </p>
          <p style={{ margin: "10px 0 0", color: "var(--grey-700)" }}>
            שכונה שרבע מהשטח שלה ירוק מקבלת 100, והציון יורד בהתאם ככל שיש פחות.
          </p>
        </div>

        {/* Footer / methodology note */}
        <footer
          style={{
            padding: "12px 20px 16px",
            borderTop: "1px solid var(--stroke-weak)",
            fontSize: 11,
            color: "var(--grey-500)",
            lineHeight: "16px",
          }}
        >
          מקור: OpenStreetMap. שטח ירוק שלא מופה שם לא נספר. איכות אוויר, רעש ומיחזור לא נכללים בציון.
        </footer>
      </div>
    </div>
  );
}
