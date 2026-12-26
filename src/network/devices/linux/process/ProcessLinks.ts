import { openDescriptors, type DescriptorSources, type OpenDescriptor } from './FileDescriptorTable';

export interface ProcessLinkSubject {
  readonly pid: number;
  readonly uid: number;
  readonly exe: string;
  readonly cwd: string;
}

export interface ProcessLinkSources {
  mappedExecutable(pid: number): string | null;
  subject(pid: number): ProcessLinkSubject | undefined;
  descriptorSources(pid: number): DescriptorSources;
  resolveExecutable(name: string): string | null;
  canonicalPath(path: string): string;
  exists(path: string): boolean;
}

const DELETED_SUFFIX = / \(deleted\)$/;

export function cwdLinkOf(sources: ProcessLinkSources, pid: number): string | null {
  return sources.subject(pid)?.cwd ?? null;
}

export function rootLinkOf(sources: ProcessLinkSources, pid: number): string | null {
  return sources.subject(pid) === undefined ? null : '/';
}

export function exeLinkOf(sources: ProcessLinkSources, pid: number): string | null {
  return exeLinkTextOf(sources, pid)?.replace(DELETED_SUFFIX, '') ?? null;
}

export function exeLinkTextOf(sources: ProcessLinkSources, pid: number): string | null {
  const subject = sources.subject(pid);
  if (subject === undefined || subject.exe === '') return null;
  const mapped = sources.mappedExecutable(pid);
  if (mapped !== null) return mapped;
  const named = subject.exe.startsWith('/') ? subject.exe : sources.resolveExecutable(subject.exe.replace(/^-/, ''));
  if (named === null) return null;
  const canonical = sources.canonicalPath(named);
  return sources.exists(canonical) ? canonical : `${canonical} (deleted)`;
}

export function descriptorsOf(sources: ProcessLinkSources, pid: number): OpenDescriptor[] {
  return sources.subject(pid) === undefined ? [] : openDescriptors(sources.descriptorSources(pid));
}
