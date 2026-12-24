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

const VIRUS_INFECTED = 225;

export class VirusInfectedError extends Error {
  constructor(readonly path: string) {
    super(`${WIN32_MESSAGES.get(VIRUS_INFECTED)} : '${path}'.`);
  }
}
