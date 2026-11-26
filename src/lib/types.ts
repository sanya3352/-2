export interface Item {
  id: string;
  label: string;
  weight: number;
  color: string;
  enabled: boolean;
}

export interface HistoryEntry {
  id: string;
  label: string;
  color: string;
  time: number;
}

export interface Settings {
  duration: number; // seconds
  sound: boolean;
  autoRemove: boolean;
}

export const PALETTE = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#06b6d4",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
  "#ec4899",
  "#f43f5e",
  "#84cc16",
];

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

export const makeItem = (label: string, weight: number, index: number, color?: string): Item => ({
  id: uid(),
  label,
  weight,
  color: color ?? PALETTE[index % PALETTE.length],
  enabled: true,
});
