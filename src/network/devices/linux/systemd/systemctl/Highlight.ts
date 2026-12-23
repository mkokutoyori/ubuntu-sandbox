export const ANSI_HIGHLIGHT_RED = '\x1b[0;1;31m';
export const ANSI_HIGHLIGHT_GREEN = '\x1b[0;1;32m';
export const ANSI_HIGHLIGHT_YELLOW = '\x1b[0;1;38;5;185m';
export const ANSI_HIGHLIGHT_BLUE = '\x1b[0;1;34m';
export const ANSI_HIGHLIGHT_MAGENTA = '\x1b[0;1;35m';
export const ANSI_UNDERLINE = '\x1b[0;4m';
export const ANSI_NORMAL = '\x1b[0m';
export const ANSI_HIGHLIGHT = '\x1b[0;1;39m';

export function painted(text: string, style: string, color: boolean): string {
  return color ? `${style}${text}${ANSI_NORMAL}` : text;
}
