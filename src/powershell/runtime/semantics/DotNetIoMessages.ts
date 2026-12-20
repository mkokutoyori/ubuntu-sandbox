export const directoryNotFoundMessage = (path: string): string => `Could not find a part of the path '${path}'.`;

export const fileNotFoundMessage = (path: string): string => `Could not find file '${path}'.`;

export const unauthorizedAccessMessage = (path: string): string => `Access to the path '${path}' is denied.`;

export class UnauthorizedAccessError extends Error {
  constructor(readonly path: string) {
    super(unauthorizedAccessMessage(path));
  }
}
