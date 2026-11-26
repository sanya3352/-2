import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Wheel, { type WheelHandle, type Segment } from "./components/Wheel";
import Confetti from "./components/Confetti";
import { PRESETS } from "./lib/presets";
import { tick as playTick, win as playWin } from "./lib/sound";
import { cn } from "./utils/cn";
import { makeItem, uid, type HistoryEntry, type Item, type Settings } from "./lib/types";

const STORAGE_KEY = "roulette-v1";

interface Saved {
  items: Item[];
  history: HistoryEntry[];
  settings: Settings;
}

const defaultItems = (): Item[] => PRESETS[1].items.map(([l, w], i) => makeItem(l, w, i));
const defaultSettings: Settings = { duration: 6, sound: true, autoRemove: false };

function load(): Saved {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Saved>;
      if (Array.isArray(p.items)) {
        return {
          items: p.items,
          history: Array.isArray(p.history) ? p.history : [],
          settings: { ...defaultSettings, ...(p.settings ?? {}) },
        };
      }
    }
  } catch {
    /* ignore */
  }
  return { items: defaultItems(), history: [], settings: defaultSettings };
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

function PercentInput({ value, disabled, onCommit }: { value: number; disabled?: boolean; onCommit: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="flex items-center rounded-lg bg-white/10 px-2 py-1 text-sm">
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={text ?? fmt(value)}
        onFocus={(e) => {
          setText(fmt(value));
          e.target.select();
        }}
        onChange={(e) => {
          const t = e.target.value.replace(",", ".");
          setText(t);
          const n = parseFloat(t);
          if (!isNaN(n)) onCommit(Math.min(100, Math.max(0, n)));
        }}
        onBlur={() => setText(null)}
        className="w-10 bg-transparent text-right font-semibold text-white outline-none disabled:opacity-40"
      />
      <span className="ml-0.5 text-white/60">%</span>
    </div>
  );
}

type Tab = "items" | "history" | "settings";

export default function App() {
  const initial = useMemo(load, []);
  const [items, setItems] = useState<Item[]>(initial.items);
  const [history, setHistory] = useState<HistoryEntry[]>(initial.history);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [tab, setTab] = useState<Tab>("items");
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<Segment | null>(null);
  const [confetti, setConfetti] = useState(0);
  const [newLabel, setNewLabel] = useState("");
  const [bulk, setBulk] = useState("");
  const [showBulk, setShowBulk] = useState(false);
  const wheelRef = useRef<WheelHandle>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ items, history, settings }));
  }, [items, history, settings]);

  const active = useMemo(() => items.filter((i) => i.enabled && i.weight > 0), [items]);
  const enabled = useMemo(() => items.filter((i) => i.enabled), [items]);
  const totalWeight = useMemo(() => enabled.reduce((a, i) => a + i.weight, 0), [enabled]);
  const pct = useCallback((i: Item) => (i.enabled && totalWeight > 0 ? (i.weight / totalWeight) * 100 : 0), [totalWeight]);

  const segments: Segment[] = useMemo(
    () => active.map((i) => ({ id: i.id, label: i.label || "—", color: i.color, weight: i.weight })),
    [active],
  );

  const spin = useCallback(() => {
    if (spinning || winner) return;
    wheelRef.current?.spin(settingsRef.current.duration * 1000);
  }, [spinning, winner]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.code === "Space" && !["INPUT", "TEXTAREA", "BUTTON"].includes(t.tagName)) {
        e.preventDefault();
        spin();
      }
      if (e.code === "Escape" || (e.code === "Enter" && winner && t.tagName !== "INPUT")) {
        if (winner) closeWinner();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onResult = useCallback((s: Segment) => {
    setWinner(s);
    setConfetti((c) => c + 1);
    setHistory((h) => [{ id: uid(), label: s.label, color: s.color, time: Date.now() }, ...h].slice(0, 200));
    if (settingsRef.current.sound) playWin();
  }, []);

  const onTick = useCallback(() => {
    if (settingsRef.current.sound) playTick();
  }, []);

  function closeWinner() {
    if (winner && settings.autoRemove) {
      const id = winner.id;
      setItems((its) => its.map((i) => (i.id === id ? { ...i, enabled: false } : i)));
    }
    setWinner(null);
  }

  // ---- item ops
  const update = (id: string, patch: Partial<Item>) => setItems((its) => its.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const setPercent = (id: string, p: number) => {
    setItems((its) => {
      const others = its.filter((i) => i.enabled && i.id !== id);
      if (others.length === 0) return its;
      const S = others.reduce((a, i) => a + i.weight, 0);
      return its.map((i) => {
        if (i.id === id) return { ...i, weight: p };
        if (!i.enabled) return i;
        return { ...i, weight: S > 0 ? (i.weight * (100 - p)) / S : (100 - p) / others.length };
      });
    });
  };

  const addItem = (label: string, weight?: number) => {
    const l = label.trim();
    if (!l) return;
    setItems((its) => {
      const en = its.filter((i) => i.enabled);
      const avg = en.length ? en.reduce((a, i) => a + i.weight, 0) / en.length : 1;
      return [...its, makeItem(l, weight ?? (avg || 1), its.length)];
    });
  };

  const addBulk = () => {
    const lines = bulk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    setItems((its) => {
      const en = its.filter((i) => i.enabled);
      const avg = en.length ? en.reduce((a, i) => a + i.weight, 0) / en.length : 1;
      const added = lines.map((line, k) => {
        const m = line.match(/^(.*\S)\s*[:;]\s*(\d+(?:[.,]\d+)?)$/);
        const label = m ? m[1] : line;
        const w = m ? parseFloat(m[2].replace(",", ".")) : avg || 1;
        return makeItem(label, w, its.length + k);
      });
      return [...its, ...added];
    });
    setBulk("");
    setShowBulk(false);
  };

  const equalize = () => setItems((its) => its.map((i) => ({ ...i, weight: 1 })));
  const shuffle = () =>
    setItems((its) => {
      const a = [...its];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    });
  const recolor = () => setItems((its) => its.map((i, k) => ({ ...i, color: makeItem("", 1, k).color })));
  const enableAll = () => setItems((its) => its.map((i) => ({ ...i, enabled: true })));
  const clearAll = () => {
    if (items.length === 0 || confirm("Удалить все варианты?")) setItems([]);
  };
  const loadPreset = (idx: number) => setItems(PRESETS[idx].items.map(([l, w], i) => makeItem(l, w, i)));

  const copyList = async () => {
    const text = items.map((i) => `${i.label}: ${fmt(pct(i))}%`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
  };

  // ---- stats
  const stats = useMemo(() => {
    const m = new Map<string, { label: string; color: string; n: number }>();
    for (const h of history) {
      const e = m.get(h.label);
      if (e) e.n++;
      else m.set(h.label, { label: h.label, color: h.color, n: 1 });
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [history]);
  const maxStat = stats[0]?.n ?? 1;

  const disabledCount = items.length - enabled.length;
  const canSpin = active.length > 0 && !spinning && !winner;

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#4c1d95_0%,_#1e1b4b_45%,_#0f0a2a_100%)] text-white">
      <Confetti fire={confetti} />

      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 pt-5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-orange-400 text-2xl shadow-lg shadow-fuchsia-900/50">
            🎡
          </div>
          <div>
            <h1 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">Рулетка выбора</h1>
            <p className="text-xs text-white/60">Крутите, настраивайте шансы, решайте судьбу</p>
          </div>
        </div>
        <div className="hidden text-xs text-white/50 sm:block">
          Нажмите <kbd className="rounded bg-white/15 px-1.5 py-0.5">Пробел</kbd> чтобы крутить
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_460px]">
        {/* Wheel column */}
        <section className="flex flex-col items-center gap-5">
          <div className="w-full px-2 pt-6">
            <Wheel
              ref={wheelRef}
              segments={segments}
              onResult={onResult}
              onTick={onTick}
              onSpinState={setSpinning}
              onHubClick={spin}
            />
          </div>

          <button
            onClick={spin}
            disabled={!canSpin}
            className="rounded-2xl bg-gradient-to-r from-fuchsia-500 via-pink-500 to-orange-400 px-10 py-4 text-lg font-extrabold uppercase tracking-wider shadow-xl shadow-fuchsia-900/50 transition hover:scale-[1.03] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          >
            {spinning ? "Крутится…" : active.length === 0 ? "Нет вариантов" : "🎲 Крутить рулетку"}
          </button>

          {history[0] && (
            <div className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm backdrop-blur">
              <span className="text-white/60">Последний результат:</span>
              <span className="h-3 w-3 rounded-full" style={{ background: history[0].color }} />
              <span className="font-bold">{history[0].label}</span>
            </div>
          )}
        </section>

        {/* Panel */}
        <aside className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.07] p-4 shadow-2xl backdrop-blur-md lg:max-h-[calc(100vh-7rem)] lg:min-h-[560px]">
          <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-black/25 p-1 text-sm font-semibold">
            {(
              [
                ["items", `Варианты (${items.length})`],
                ["history", `История (${history.length})`],
                ["settings", "Настройки"],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={cn(
                  "rounded-lg px-2 py-2 transition",
                  tab === k ? "bg-white/20 text-white shadow" : "text-white/60 hover:text-white",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "items" && (
            <div className={cn("flex min-h-0 flex-1 flex-col gap-3", spinning && "pointer-events-none opacity-60")}>
              {/* Add */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addItem(newLabel);
                  setNewLabel("");
                }}
                className="flex gap-2"
              >
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Новый вариант…"
                  maxLength={60}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none placeholder:text-white/40 focus:border-fuchsia-400"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-fuchsia-500 px-4 text-xl font-bold transition hover:bg-fuchsia-400 active:scale-95"
                  aria-label="Добавить"
                >
                  +
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5 text-xs">
                <Chip onClick={() => setShowBulk((s) => !s)}>📝 Списком</Chip>
                <Chip onClick={equalize}>⚖️ Равные шансы</Chip>
                <Chip onClick={shuffle}>🔀 Перемешать</Chip>
                <Chip onClick={recolor}>🎨 Цвета</Chip>
                <Chip onClick={copyList}>📋 Копировать</Chip>
                {disabledCount > 0 && <Chip onClick={enableAll}>↩️ Вернуть всех ({disabledCount})</Chip>}
                <Chip onClick={clearAll} danger>
                  🗑 Очистить
                </Chip>
              </div>

              {showBulk && (
                <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3">
                  <textarea
                    value={bulk}
                    onChange={(e) => setBulk(e.target.value)}
                    rows={5}
                    placeholder={"Каждый вариант с новой строки.\nМожно указать вес: Пицца: 30"}
                    className="w-full resize-none rounded-lg bg-black/30 p-2 text-sm outline-none placeholder:text-white/40 focus:ring-1 focus:ring-fuchsia-400"
                  />
                  <button onClick={addBulk} className="w-full rounded-lg bg-fuchsia-500 py-2 text-sm font-semibold hover:bg-fuchsia-400">
                    Добавить
                  </button>
                </div>
              )}

              {/* Presets */}
              <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
                {PRESETS.map((p, i) => (
                  <button
                    key={p.name}
                    onClick={() => loadPreset(i)}
                    className="shrink-0 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/80 transition hover:bg-white/15"
                  >
                    {p.emoji} {p.name}
                  </button>
                ))}
              </div>

              {/* List */}
              <ul className="-mr-1 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin]">
                {items.length === 0 && (
                  <li className="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/50">
                    Пока пусто. Добавьте варианты или выберите шаблон выше.
                  </li>
                )}
                {items.map((it) => {
                  const p = pct(it);
                  const soloLocked = !it.enabled || enabled.length < 2;
                  return (
                    <li
                      key={it.id}
                      className={cn(
                        "rounded-xl border border-white/10 bg-black/25 p-2.5 transition",
                        !it.enabled && "opacity-45",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <label
                          className="relative h-8 w-8 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 border-white/70"
                          style={{ background: it.color }}
                          title="Цвет"
                        >
                          <input
                            type="color"
                            value={it.color}
                            onChange={(e) => update(it.id, { color: e.target.value })}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          />
                        </label>
                        <input
                          value={it.label}
                          onChange={(e) => update(it.id, { label: e.target.value })}
                          maxLength={60}
                          className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-sm font-medium outline-none focus:bg-white/10"
                        />
                        <button
                          onClick={() => update(it.id, { enabled: !it.enabled })}
                          title={it.enabled ? "Исключить из рулетки" : "Вернуть в рулетку"}
                          className={cn(
                            "h-8 w-8 shrink-0 rounded-lg text-sm transition",
                            it.enabled ? "bg-emerald-500/25 text-emerald-300 hover:bg-emerald-500/40" : "bg-white/10 text-white/60 hover:bg-white/20",
                          )}
                        >
                          {it.enabled ? "👁" : "🚫"}
                        </button>
                        <button
                          onClick={() => setItems((its) => its.filter((x) => x.id !== it.id))}
                          title="Удалить"
                          className="h-8 w-8 shrink-0 rounded-lg bg-red-500/20 text-red-300 transition hover:bg-red-500/40"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-3 pl-1">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.round(p)}
                          disabled={soloLocked}
                          onChange={(e) => setPercent(it.id, Number(e.target.value))}
                          className="h-1.5 flex-1 cursor-pointer accent-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        <PercentInput value={p} disabled={soloLocked} onCommit={(v) => setPercent(it.id, v)} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[11px] leading-snug text-white/45">
                Меняя шанс одного варианта, остальные пересчитываются пропорционально. Размер сектора на колесе = его шанс.
              </p>
            </div>
          )}

          {tab === "history" && (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 [scrollbar-width:thin]">
              {history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-white/50">
                  Здесь появятся результаты ваших вращений.
                </div>
              ) : (
                <>
                  <div>
                    <h3 className="mb-2 text-sm font-bold text-white/80">📊 Статистика выпадений</h3>
                    <div className="space-y-1.5">
                      {stats.map((s) => (
                        <div key={s.label} className="text-xs">
                          <div className="mb-0.5 flex justify-between">
                            <span className="truncate font-medium">{s.label}</span>
                            <span className="text-white/60">
                              {s.n} · {Math.round((s.n / history.length) * 100)}%
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-black/30">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${(s.n / maxStat) * 100}%`, background: s.color }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-bold text-white/80">🕑 Последние вращения</h3>
                      <button onClick={() => setHistory([])} className="text-xs text-red-300 hover:text-red-200">
                        Очистить
                      </button>
                    </div>
                    <ul className="space-y-1">
                      {history.slice(0, 50).map((h, i) => (
                        <li key={h.id} className="flex items-center gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm">
                          <span className="w-6 text-xs text-white/40">#{history.length - i}</span>
                          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: h.color }} />
                          <span className="min-w-0 flex-1 truncate font-medium">{h.label}</span>
                          <span className="text-xs text-white/40">
                            {new Date(h.time).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-5 overflow-y-auto pr-1 text-sm">
              <div>
                <div className="mb-2 flex justify-between">
                  <span className="font-semibold">Длительность вращения</span>
                  <span className="text-white/70">{settings.duration} сек</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={15}
                  value={settings.duration}
                  onChange={(e) => setSettings((s) => ({ ...s, duration: Number(e.target.value) }))}
                  className="w-full accent-fuchsia-400"
                />
              </div>
              <Toggle
                label="🔊 Звуки"
                hint="Щелчки при вращении и мелодия победы"
                value={settings.sound}
                onChange={(v) => setSettings((s) => ({ ...s, sound: v }))}
              />
              <Toggle
                label="🎯 Исключать победителя"
                hint="Выпавший вариант убирается с колеса — удобно для очередей и жеребьёвки"
                value={settings.autoRemove}
                onChange={(v) => setSettings((s) => ({ ...s, autoRemove: v }))}
              />
              <div className="rounded-xl bg-black/25 p-3 text-xs leading-relaxed text-white/60">
                Все данные хранятся локально в вашем браузере. Подсказка: добавляйте варианты списком в формате
                «Название: вес», например <span className="text-white/90">Приз: 5</span>.
              </div>
              <button
                onClick={() => {
                  if (confirm("Сбросить всё к начальному состоянию?")) {
                    setItems(defaultItems());
                    setHistory([]);
                    setSettings(defaultSettings);
                  }
                }}
                className="w-full rounded-xl bg-red-500/20 py-2.5 font-semibold text-red-200 hover:bg-red-500/30"
              >
                Сбросить всё
              </button>
            </div>
          )}
        </aside>
      </main>

      {/* Winner modal */}
      {winner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={closeWinner}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md animate-[pop_0.35s_ease-out] rounded-3xl border border-white/20 bg-gradient-to-b from-indigo-900 to-[#150f38] p-8 text-center shadow-2xl"
          >
            <div className="text-5xl">🏆</div>
            <p className="mt-2 text-sm uppercase tracking-widest text-white/60">Выпало</p>
            <div
              className="mt-4 break-words rounded-2xl px-5 py-6 text-3xl font-extrabold shadow-lg sm:text-4xl"
              style={{ background: winner.color, color: isLightColor(winner.color) ? "#111827" : "#fff" }}
            >
              {winner.label}
            </div>
            {settings.autoRemove && (
              <p className="mt-3 text-xs text-white/60">Этот вариант будет исключён из рулетки</p>
            )}
            <div className="mt-6 flex gap-3">
              <button
                onClick={closeWinner}
                className="flex-1 rounded-xl bg-gradient-to-r from-fuchsia-500 to-orange-400 py-3 font-bold transition hover:scale-[1.02] active:scale-95"
              >
                Отлично!
              </button>
              {!settings.autoRemove && (
                <button
                  onClick={() => {
                    const id = winner.id;
                    setItems((its) => its.map((i) => (i.id === id ? { ...i, enabled: false } : i)));
                    setWinner(null);
                  }}
                  className="rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold transition hover:bg-white/20"
                >
                  Исключить
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function isLightColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
}

function Chip({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-lg px-2.5 py-1.5 font-medium transition active:scale-95",
        danger ? "bg-red-500/15 text-red-300 hover:bg-red-500/30" : "bg-white/10 text-white/85 hover:bg-white/20",
      )}
    >
      {children}
    </button>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button onClick={() => onChange(!value)} className="flex w-full items-center justify-between gap-4 text-left">
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-xs text-white/50">{hint}</span>
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", value ? "bg-fuchsia-500" : "bg-white/20")}>
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
            value ? "left-[22px]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}
