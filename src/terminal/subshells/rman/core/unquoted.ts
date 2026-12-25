export const unquoted = (text: string): string => text.trim().replace(/^(['"])(.*)\1$/, '$2');
