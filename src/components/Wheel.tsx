import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

export interface Segment {
  id: string;
  label: string;
  color: string;
  weight: number;
}

export interface WheelHandle {
  spin: (durationMs: number) => boolean;
}

interface Props {
  segments: Segment[];
  onResult: (s: Segment) => void;
  onTick: () => void;
  onSpinState: (spinning: boolean) => void;
  onHubClick: () => void;
}

const TAU = Math.PI * 2;

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

interface Layout {
  seg: Segment;
  from: number; // fraction 0..1
  to: number;
}

function buildLayout(segments: Segment[]): Layout[] {
  const active = segments.filter((s) => s.weight > 0);
  const total = active.reduce((a, s) => a + s.weight, 0);
  let acc = 0;
  return active.map((seg) => {
    const from = acc / total;
    acc += seg.weight;
    return { seg, from, to: acc / total };
  });
}

const Wheel = forwardRef<WheelHandle, Props>(function Wheel(props, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const rotRef = useRef(0);
  const spinningRef = useRef(false);
  const rafRef = useRef(0);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [size, setSize] = useState(480);
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(Math.max(240, Math.floor(el.clientWidth))));
    ro.observe(el);
    setSize(Math.max(240, Math.floor(el.clientWidth)));
    return () => ro.disconnect();
  }, []);

  const draw = useCallback(
    (rot: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.floor(size * dpr)) {
        canvas.width = Math.floor(size * dpr);
        canvas.height = Math.floor(size * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const R = size / 2 - 4;
      const rimW = Math.max(12, size * 0.032);
      const r = R - rimW;
      const layout = buildLayout(propsRef.current.segments);

      // outer rim
      const rim = ctx.createLinearGradient(0, 0, size, size);
      rim.addColorStop(0, "#fde68a");
      rim.addColorStop(0.5, "#b45309");
      rim.addColorStop(1, "#fbbf24");
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.fillStyle = rim;
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      ctx.shadowBlur = 24;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(cx, cy, R - 2, 0, TAU);
      ctx.fillStyle = "#1e1b4b";
      ctx.fill();

      // bulbs
      const bulbs = 28;
      const phase = Math.floor(rot * 3) % 2;
      for (let i = 0; i < bulbs; i++) {
        const a = (i / bulbs) * TAU;
        const on = (i + (spinningRef.current ? phase : 0)) % 2 === 0;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (R - rimW / 2), cy + Math.sin(a) * (R - rimW / 2), rimW * 0.22, 0, TAU);
        ctx.fillStyle = on ? "#fef08a" : "#a16207";
        if (on) {
          ctx.shadowColor = "#facc15";
          ctx.shadowBlur = 8;
        }
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (layout.length === 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.fillStyle = "#312e81";
        ctx.fill();
        ctx.fillStyle = "#c7d2fe";
        ctx.font = `600 ${Math.max(14, size * 0.04)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Добавьте варианты", cx, cy - size * 0.1);
        return;
      }

      // segments
      for (const { seg, from, to } of layout) {
        const a0 = -Math.PI / 2 + rot + from * TAU;
        const a1 = -Math.PI / 2 + rot + to * TAU;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, a0, a1);
        ctx.closePath();
        const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        grad.addColorStop(0, seg.color + "cc");
        grad.addColorStop(1, seg.color);
        ctx.fillStyle = grad;
        ctx.fill();
        if (layout.length > 1) {
          ctx.strokeStyle = "rgba(255,255,255,0.55)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // labels
      for (const { seg, from, to } of layout) {
        const span = (to - from) * TAU;
        const mid = -Math.PI / 2 + rot + ((from + to) / 2) * TAU;
        const arcLen = span * r * 0.62;
        const base = Math.min(Math.max(12, size * 0.048), 30);
        const fs = Math.min(base, arcLen * 0.8);
        if (fs < 8) continue;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(mid);
        ctx.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        const light = isLight(seg.color);
        ctx.fillStyle = light ? "#111827" : "#ffffff";
        if (!light) {
          ctx.shadowColor = "rgba(0,0,0,0.45)";
          ctx.shadowBlur = 4;
        }
        const maxW = r * 0.74;
        let text = seg.label;
        if (ctx.measureText(text).width > maxW) {
          while (text.length > 1 && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
          text += "…";
        }
        ctx.fillText(text, r - Math.max(12, size * 0.035), 0);
        ctx.restore();
      }

      // inner ring shadow
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 3;
      ctx.stroke();
    },
    [size],
  );

  useEffect(() => {
    draw(rotRef.current);
  }, [draw, props.segments]);

  const indexAt = (rot: number, layout: Layout[]) => {
    const a = ((((-rot) % TAU) + TAU) % TAU) / TAU;
    for (let i = 0; i < layout.length; i++) if (a >= layout[i].from && a < layout[i].to) return i;
    return 0;
  };

  useImperativeHandle(ref, () => ({
    spin(durationMs: number) {
      if (spinningRef.current) return false;
      const layout = buildLayout(propsRef.current.segments);
      if (layout.length === 0) return false;

      // weighted random pick
      const total = layout.reduce((a, l) => a + l.seg.weight, 0);
      let roll = Math.random() * total;
      let picked = layout[layout.length - 1];
      for (const l of layout) {
        roll -= l.seg.weight;
        if (roll < 0) {
          picked = l;
          break;
        }
      }
      // random point inside the picked segment (not too close to edges)
      const frac = picked.from + (picked.to - picked.from) * (0.1 + Math.random() * 0.8);
      const target = frac * TAU;
      const start = rotRef.current;
      const need = ((((-target - start) % TAU) + TAU) % TAU);
      const turns = 5 + Math.floor(Math.random() * 3) + Math.round(durationMs / 2500);
      const delta = need + turns * TAU;

      spinningRef.current = true;
      setSpinning(true);
      propsRef.current.onSpinState(true);
      const t0 = performance.now();
      let lastIdx = indexAt(start, layout);

      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / durationMs);
        const e = 1 - Math.pow(1 - t, 4);
        const rot = start + delta * e;
        rotRef.current = rot;
        draw(rot);
        const idx = indexAt(rot, layout);
        if (idx !== lastIdx) {
          lastIdx = idx;
          propsRef.current.onTick();
          pointerRef.current?.animate(
            [
              { transform: "rotate(0deg)" },
              { transform: "rotate(-22deg)" },
              { transform: "rotate(0deg)" },
            ],
            { duration: 140, easing: "ease-out" },
          );
        }
        if (t < 1) {
          rafRef.current = requestAnimationFrame(frame);
        } else {
          rotRef.current = ((rot % TAU) + TAU) % TAU;
          spinningRef.current = false;
          draw(rotRef.current);
          setSpinning(false);
          propsRef.current.onSpinState(false);
          propsRef.current.onResult(picked.seg);
        }
      };
      rafRef.current = requestAnimationFrame(frame);
      return true;
    },
  }));

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const hub = Math.max(64, size * 0.2);

  return (
    <div ref={containerRef} className="relative mx-auto aspect-square w-full max-w-[640px]">
      <canvas ref={canvasRef} style={{ width: size, height: size }} className="block" />
      {/* pointer */}
      <div
        ref={pointerRef}
        className="absolute z-10"
        style={{
          top: -2,
          left: `calc(50% - ${Math.max(34, size * 0.075) / 2}px)`,
          transformOrigin: "50% 20%",
          filter: "drop-shadow(0 4px 6px rgba(0,0,0,.5))",
        }}
      >
        <svg width={Math.max(34, size * 0.075)} height={Math.max(46, size * 0.1)} viewBox="0 0 40 54">
          <path d="M20 54 L2 18 A20 20 0 1 1 38 18 Z" fill="#f43f5e" stroke="#fff" strokeWidth="3" />
          <circle cx="20" cy="18" r="6" fill="#fff" />
        </svg>
      </div>
      {/* hub */}
      <button
        onClick={props.onHubClick}
        disabled={spinning}
        style={{ width: hub, height: hub }}
        className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white/90 bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-sm font-extrabold uppercase tracking-wide text-white shadow-xl shadow-black/50 transition hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-80 sm:text-base"
      >
        {spinning ? "…" : "Крутить"}
      </button>
    </div>
  );
});

export default Wheel;
