import { useEffect, useRef } from "react";
import { playThinking } from "@/lib/clinic/audio";

type Pt = { x: number; y: number };

const ICON: Pt[] = [
  { x: 0.62, y: 0.055 },
  { x: 0.7, y: 0.045 },
  { x: 0.78, y: 0.1 },
  { x: 0.82, y: 0.18 },
  { x: 0.84, y: 0.28 },
  { x: 0.86, y: 0.37 },
  { x: 0.8, y: 0.44 },
  { x: 0.74, y: 0.5 },
  { x: 0.66, y: 0.58 },
  { x: 0.6, y: 0.68 },
  { x: 0.57, y: 0.56 },
  { x: 0.58, y: 0.48 },
  { x: 0.5, y: 0.45 },
  { x: 0.4, y: 0.44 },
  { x: 0.35, y: 0.34 },
  { x: 0.37, y: 0.2 },
  { x: 0.44, y: 0.12 },
  { x: 0.52, y: 0.13 },
  { x: 0.55, y: 0.24 },
  { x: 0.48, y: 0.34 },
  { x: 0.45, y: 0.3 },
  { x: 0.4, y: 0.3 },
  { x: 0.5, y: 0.3 },
  { x: 0.45, y: 0.24 },
  { x: 0.45, y: 0.36 },
  { x: 0.64, y: 0.34 },
  { x: 0.68, y: 0.39 },
  { x: 0.73, y: 0.29 },
  { x: 0.32, y: 0.16 },
  { x: 0.28, y: 0.28 },
  { x: 0.32, y: 0.48 },
  { x: 0.42, y: 0.62 },
  { x: 0.4, y: 0.6 },
  { x: 0.48, y: 0.6 },
  { x: 0.4, y: 0.66 },
  { x: 0.48, y: 0.66 },
  { x: 0.24, y: 0.25 },
  { x: 0.3, y: 0.71 },
];

const TEXT: Pt[] = [
  { x: 0.04, y: 0.82 },
  { x: 0.96, y: 0.82 },
  { x: 0.2, y: 0.915 },
  { x: 0.8, y: 0.915 },
];

function dist(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function length(pts: Pt[]) {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) total += dist(pts[i - 1]!, pts[i]!);
  return total;
}

function pointAt(pts: Pt[], t: number): Pt {
  const total = length(pts);
  let remain = total * Math.min(1, Math.max(0, t));
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = dist(a, b);
    if (d >= remain) {
      const k = d === 0 ? 0 : remain / d;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    remain -= d;
  }
  return pts[pts.length - 1]!;
}

function strokePartial(ctx: CanvasRenderingContext2D, pts: Pt[], t: number, w: number, h: number) {
  const total = length(pts);
  let remain = total * Math.min(1, Math.max(0, t));
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x * w, pts[0]!.y * h);
  for (let i = 1; i < pts.length && remain > 0; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = dist(a, b);
    if (d <= remain) {
      ctx.lineTo(b.x * w, b.y * h);
      remain -= d;
    } else {
      const k = remain / d;
      ctx.lineTo((a.x + (b.x - a.x) * k) * w, (a.y + (b.y - a.y) * k) * h);
      remain = 0;
    }
  }
  ctx.stroke();
}

export function Splash({ onDone }: { onDone: () => void }) {
  const frameRef = useRef<HTMLImageElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const finish = useRef(onDone);
  finish.current = onDone;

  useEffect(() => {
    const frameEl = frameRef.current;
    if (!frameEl) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let frame = 0;
    let stop = false;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 280 : 850;
    const dark = document.documentElement.dataset.theme !== "light";
    const img = new Image();
    img.src = dark ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;

    const mask = document.createElement("canvas");
    const paint = (t: number) => {
      const w = canvas.width;
      const h = canvas.height;
      if (!w || !h) return;
      if (mask.width !== w || mask.height !== h) {
        mask.width = w;
        mask.height = h;
      }
      const mctx = mask.getContext("2d");
      if (!mctx) return;
      mctx.clearRect(0, 0, w, h);
      mctx.lineCap = "round";
      mctx.lineJoin = "round";
      mctx.strokeStyle = "#000";
      mctx.fillStyle = "#000";
      if (reduce || t >= 1) {
        mctx.fillRect(0, 0, w, h);
      } else {
        mctx.lineWidth = w * 0.085;
        strokePartial(mctx, ICON, t, w, h);
        mctx.lineWidth = w * 0.145;
        strokePartial(mctx, TEXT, t, w, h);
        const start = ICON[0]!;
        mctx.beginPath();
        mctx.arc(start.x * w, start.y * h, w * 0.014, 0, Math.PI * 2);
        mctx.fill();
      }
      ctx.clearRect(0, 0, w, h);
      if (img.complete && img.naturalWidth) ctx.drawImage(img, 0, 0, w, h);
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = dark ? "#000000" : "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      const pen = pointAt(ICON, reduce ? 1 : t);
      ctx.fillStyle = dark ? "#ffffff" : "#1f8f3a";
      ctx.beginPath();
      ctx.arc(pen.x * w, pen.y * h, Math.max(3, w * 0.012), 0, Math.PI * 2);
      ctx.fill();
      frameEl.src = canvas.toDataURL("image/jpeg", 0.82);
      const write = pointAt(TEXT, reduce ? 1 : t);
      const hand = handRef.current;
      if (hand) {
        hand.style.left = `${write.x * 100}%`;
        hand.style.top = `${write.y * 100}%`;
        hand.style.opacity = t > 0.02 ? "1" : "0";
      }
    };

    const size = () => {
      const rect = frameEl.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round((rect.width || 320) * ratio));
      canvas.width = width;
      canvas.height = width;
    };
    size();

    const start = performance.now();
    const loop = (now: number) => {
      if (stop) return;
      const t = Math.min(1, (now - start) / duration);
      paint(t);
      if (t < 1) frame = requestAnimationFrame(loop);
      else if (!done.current) {
        done.current = true;
        window.setTimeout(() => finish.current(), reduce ? 80 : 160);
      }
    };

    const begin = () => {
      try {
        playThinking();
      } catch {
        /* sound is optional if the browser withholds audio */
      }
      frame = requestAnimationFrame(loop);
    };
    if (img.complete) begin();
    else img.onload = begin;
    img.onerror = begin;

    return () => {
      stop = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-card px-6">
      <p className="mb-3 text-xs font-semibold tracking-widest text-clinic uppercase">Mathematics Clinic</p>
      <div className="relative w-full max-w-md">
        <img ref={frameRef} alt="" className="block aspect-square w-full bg-card object-contain" />
        <div
          ref={handRef}
          className="pointer-events-none absolute size-16 opacity-0"
          style={{ transform: "translate(-78%, -88%)" }}
          aria-hidden
        >
          <WritingHand />
        </div>
      </div>
      <p className="mt-4 text-sm text-muted">A pen is opening the clinic.</p>
    </div>
  );
}

function WritingHand() {
  return (
    <svg viewBox="0 0 80 80" className="size-16">
      <path
        d="M18 46c2-8 8-14 14-14 2 0 3 2 2 4l-4 16c4-2 10-2 14 1 3 2 4 6 2 9-6 8-20 10-28 4-6-4-8-12-6-18l6-2z"
        fill="#0c2461"
      />
      <path d="M34 34c8-16 18-22 22-18 3 3-2 14-10 26" fill="none" stroke="#1f8f3a" strokeWidth="3" strokeLinecap="round" />
      <path d="M54 14l6-4 3 4-6 5z" fill="#1f8f3a" />
      <circle cx="30" cy="50" r="2" fill="#f4f7f2" />
    </svg>
  );
}
