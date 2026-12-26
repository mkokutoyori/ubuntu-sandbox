import { fullUnitName } from './DependencyGraph';

const SYSTEM_SLICE = 'system.slice';

export function sliceOfUnit(name: string, declared = ''): string {
  if (declared !== '') return declared;
  const prefix = /^(.+?)@/.exec(name)?.[1];
  return prefix === undefined ? SYSTEM_SLICE : `system-${prefix.replace(/-/g, '\\x2d')}.slice`;
}

export function sliceDirectory(slice: string): string {
  const parts = slice.replace(/\.slice$/, '').split('-').filter(Boolean);
  return parts.map((_, index) => `/${parts.slice(0, index + 1).join('-')}.slice`).join('');
}

export function controlGroupOfUnit(name: string, declaredSlice = ''): string {
  return `${sliceDirectory(sliceOfUnit(name, declaredSlice))}/${fullUnitName(name)}`;
}
