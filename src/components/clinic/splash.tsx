import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

type Pt = { x: number; y: number };

const ICON: Pt[] = [
  { x: 0.62, y: 0.055 }, { x: 0.7, y: 0.045 }, { x: 0.78, y: 0.1 },
  { x: 0.82, y: 0.18 }, { x: 0.84, y: 0.28 }, { x: 0.86, y: 0.37 },
  { x: 0.8, y: 0.44 }, { x: 0.74, y: 0.5 }, { x: 0.66, y: 0.58 },
  { x: 0.6, y: 0.68 }, { x: 0.57, y: 0.56 }, { x: 0.58, y: 0.48 },
  { x: 0.5, y: 0.45 }, { x: 0.4, y: 0.44 }, { x: 0.35, y: 0.34 },
  { x: 0.37, y: 0.2 }, { x: 0.44, y: 0.12 }, { x: 0.52, y: 0.13 },
  { x: 0.55, y: 0.24 }, { x: 0.48, y: 0.34 }, { x: 0.45, y: 0.3 },
  { x: 0.4, y: 0.3 }, { x: 0.5, y: 0.3 }, { x: 0.45, y: 0.24 },
  { x: 0.45, y: 0.36 }, { x: 0.64, y: 0.34 }, { x: 0.68, y: 0.39 },
  { x: 0.73, y: 0.29 }, { x: 0.32, y: 0.16 }, { x: 0.28, y: 0.28 },
  { x: 0.32, y: 0.48 }, { x: 0.42, y: 0.62 }, { x: 0.4, y: 0.6 },
  { x: 0.48, y: 0.6 }, { x: 0.4, y: 0.66 }, { x: 0.48, y: 0.66 },
  { x: 0.24, y: 0.25 }, { x: 0.3, y: 0.71 },
];
const TEXT: Pt[] = [
  { x: 0.04, y: 0.82 }, { x: 0.96, y: 0.82 },
  { x: 0.2, y: 0.915 }, { x: 0.8, y: 0.915 },
];

function distance(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function strokePartial(ctx: CanvasRenderingContext2D, points: Pt[], progress: number, width: number, height: number) {
  const total = points.slice(1).reduce((sum, point, index) => sum + distance(points[index]!, point), 0);
  let remaining = total * Math.max(0, Math.min(1, progress));
  ctx.beginPath();
  ctx.moveTo(points[0]!.x * width, points[0]!.y * height);
  for (let i = 1; i < points.length && remaining > 0; i += 1) {
    const from = points[i - 1]!;
    const to = points[i]!;
    const segment = distance(from, to);
    if (segment <= remaining) {
      ctx.lineTo(to.x * width, to.y * height);
      remaining -= segment;
    } else {
      const fraction = remaining / segment;
      ctx.lineTo((from.x + (to.x - from.x) * fraction) * width, (from.y + (to.y - from.y) * fraction) * height);
      remaining = 0;
    }
  }
  ctx.stroke();
}

/** A lightweight, locally rendered sketch animation of the Clinic's own logo. */
export function AnimatedClinicLogo({ className = "", theme }: { className?: string; theme?: "soft" | "light" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dark = theme ? theme !== "light" : document.documentElement.dataset.theme !== "light";
    const image = new Image();
    image.src = dark
      ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg`
      : `${import.meta.env.BASE_URL}brand/logo.jpg`;
    let frame = 0;
    let stopped = false;
    let width = 0;
    let height = 0;
    const mask = document.createElement("canvas");
    const maskCtx = mask.getContext("2d");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cycleDuration = reducedMotion ? 1 : 1750;
    const cyclePause = reducedMotion ? 0 : 2100;

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, Math.round((box.width || 40) * ratio));
      height = width;
      canvas.width = width;
      canvas.height = height;
    };

    const paint = (now: number, start: number) => {
      if (stopped || !image.complete || !image.naturalWidth) return;
      const elapsed = (now - start) % (cycleDuration + cyclePause);
      const progress = reducedMotion ? 1 : Math.min(1, elapsed / cycleDuration);
      if (!maskCtx) return;
      if (mask.width !== width || mask.height !== height) { mask.width = width; mask.height = height; }
      maskCtx.clearRect(0, 0, width, height);
      maskCtx.lineCap = "round";
      maskCtx.lineJoin = "round";
      maskCtx.strokeStyle = "#000";
      maskCtx.fillStyle = "#000";
      if (progress >= 1) {
        maskCtx.fillRect(0, 0, width, height);
      } else {
        maskCtx.lineWidth = width * 0.085;
        strokePartial(maskCtx, ICON, progress, width, height);
        maskCtx.lineWidth = width * 0.145;
        strokePartial(maskCtx, TEXT, progress, width, height);
        const tip = ICON[0]!;
        maskCtx.beginPath();
        maskCtx.arc(tip.x * width, tip.y * height, width * 0.014, 0, Math.PI * 2);
        maskCtx.fill();
      }
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = dark ? "#0e1626" : "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      if (!reducedMotion) frame = window.requestAnimationFrame((next) => paint(next, start));
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const begin = () => {
      if (stopped) return;
      const start = performance.now();
      if (reducedMotion) paint(start + cycleDuration, start);
      else frame = window.requestAnimationFrame((now) => paint(now, start));
    };
    if (image.complete) begin();
    else image.onload = begin;
    image.onerror = () => {
      if (!stopped) canvas.dataset.failed = "true";
    };

    return () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Mathematics Clinic animated logo"
      role="img"
      className={className}
    />
  );
}
 
/** Full-screen brand animation reused during app launch and authentication work. */
export function ClinicLoadingScreen({
  theme,
  label = "Please wait…",
}: {
  theme: "soft" | "light";
  label?: string;
}) {
  const dark = theme === "soft";
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[2147483647] flex h-[100dvh] min-h-screen w-screen flex-col items-center justify-center overflow-hidden px-6 text-center"
      style={{ backgroundColor: dark ? "#0e1626" : "#ffffff", color: dark ? "#ffffff" : "#0c2461", position: "fixed", inset: 0, width: "100vw", height: "100dvh", minHeight: "100vh", isolation: "isolate" }}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <AnimatedClinicLogo
        theme={theme}
        className="mx-auto mb-4 block size-44 max-w-[58vw] rounded-2xl object-contain"
      />
      <h1 className={`mc-brand-write text-2xl font-extrabold tracking-tight ${dark ? "text-white" : "text-navy"}`}>
        Mathematics Clinic
      </h1>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <span className="mc-loading-pulse mt-5 h-1 w-12 rounded-full bg-current opacity-70" aria-hidden="true" />
    </div>,
    document.body,
  );
}
