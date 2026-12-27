import type { CanvasPoint } from './canvas-geometry';

export const DEVICE_CARD = 'relative p-3 rounded-xl backdrop-blur-md transition-all bg-gradient-to-br from-white/10 to-white/5 border shadow-lg';
export const DEVICE_LABEL = 'px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-950/90 text-white/90 max-w-[80px] truncate';
export const DEVICE_ICON_SIZE = 36;

export function centredOn({ x, y }: CanvasPoint) {
  return { left: x, top: y, transform: 'translate(-50%, -50%)' };
}
