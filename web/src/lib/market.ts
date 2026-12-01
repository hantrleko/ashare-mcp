/** Market phase in Asia/Shanghai, computed locally (no server roundtrip). */

export type Phase = { label: string; live: boolean };

export function marketPhase(now = new Date()): Phase {
  const cst = new Date(now.getTime() + (8 * 60 + now.getTimezoneOffset()) * 60000);
  const day = cst.getDay();
  if (day === 0 || day === 6) return { label: "休市", live: false };
  const t = cst.getHours() * 60 + cst.getMinutes();
  if (t < 9 * 60 + 15) return { label: "未开盘", live: false };
  if (t < 9 * 60 + 30) return { label: "集合竞价", live: true };
  if (t < 11 * 60 + 30) return { label: "交易中", live: true };
  if (t < 13 * 60) return { label: "午间休市", live: false };
  if (t < 15 * 60) return { label: "交易中", live: true };
  return { label: "已收盘", live: false };
}
