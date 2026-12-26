import { unitNameEscape, unitNameIsValid, unitNameUnescape } from './UnitName';

const VALID_INSTANCE = /^[@0-9a-zA-Z:\-_.\\]+$/;
const INSTANTIABLE = { instance: true, template: true };

function simplified(path: string): string {
  const collapsed = path.split('/').filter((part, index) => part !== '' && (part !== '.' || index === 0)).join('/');
  return path.startsWith('/') ? `/${collapsed}` : collapsed;
}

export function pathIsNormalized(path: string): boolean {
  const parts = path.split('/');
  return path !== '' && !parts.includes('..') && !parts.includes('.') && !path.includes('//');
}

export function unitNamePathEscape(path: string): string | null {
  const clean = simplified(path);
  if (clean === '' || clean === '/') return '-';
  return pathIsNormalized(clean) ? unitNameEscape(clean.replace(/^\/+|\/+$/g, '')) : null;
}

export function unitNamePathUnescape(escaped: string): string | null {
  if (escaped === '') return null;
  if (escaped === '-') return '/';
  const path = unitNameUnescape(escaped);
  if (path === null || path.startsWith('/') || path.endsWith('/')) return null;
  return pathIsNormalized(`/${path}`) ? `/${path}` : null;
}

export function instanceOf(name: string): string | null {
  if (!unitNameIsValid(name)) return null;
  const at = name.indexOf('@');
  return at < 0 ? '' : name.slice(at + 1, name.lastIndexOf('.'));
}

export function templateNameOf(name: string): string | null {
  return unitNameIsValid(name, INSTANTIABLE) ? `${name.slice(0, name.indexOf('@') + 1)}${name.slice(name.lastIndexOf('.'))}` : null;
}

export function withInstance(template: string, instance: string): string | null {
  if (!unitNameIsValid(template, INSTANTIABLE) || !VALID_INSTANCE.test(instance)) return null;
  const name = `${template.slice(0, template.indexOf('@') + 1)}${instance}${template.slice(template.lastIndexOf('.'))}`;
  return unitNameIsValid(name, { instance: true }) ? name : null;
}
