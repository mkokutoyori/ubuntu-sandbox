import { WIN32_MESSAGES } from '@/network/devices/windows/Win32Messages';
export const directoryNotFoundMessage = (path: string): string => `Could not find a part of the path '${path}'.`;

export const fileNotFoundMessage = (path: string): string => `Could not find file '${path}'.`;

export const sharingViolationMessage = (path: string): string => `The process cannot access the file '${path}' because it is being used by another process.`;

export const unauthorizedAccessMessage = (path: string): string => `Access to the path '${path}' is denied.`;

export class UnauthorizedAccessError extends Error {
  constructor(readonly path: string) {
    super(unauthorizedAccessMessage(path));
  }
}

const TRANSLATED_ELSEWHERE: ReadonlySet<number> = new Set([80, 87, 183, 206, 995]);
const SHARING_VIOLATION = 32;

export class DotNetIoError extends Error {
  private constructor(message: string, readonly path: string) {
    super(message);
  }

  static fromWin32(win32Error: string, path: string): DotNetIoError | null {
    const code = [...WIN32_MESSAGES].find(([, text]) => text === win32Error)?.[0];
    if (code === undefined || TRANSLATED_ELSEWHERE.has(code)) return null;
    return new DotNetIoError(code === SHARING_VIOLATION ? sharingViolationMessage(path) : `${win32Error} : '${path}'.`, path);
  }
}
