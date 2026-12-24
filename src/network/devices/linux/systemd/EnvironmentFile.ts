const isBlank = (character: string): boolean => /[ \t\n\r]/.test(character);
const isNewline = (character: string): boolean => character === '\n' || character === '\r';
const NEEDS_SHELL_ESCAPE = '"\\`$';
const COMMENTS = '#;';

type State = 'pre-key' | 'key' | 'pre-value' | 'value' | 'value-escape' | 'single' | 'double' | 'double-escape' | 'comment' | 'comment-escape';

export function parseEnvironmentFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  let state: State = 'pre-key';
  let key = '';
  let value = '';
  let trailingBlankFrom: number | null = null;
  const push = (): void => {
    values[key.trimEnd()] = state === 'value' && trailingBlankFrom !== null ? value.slice(0, trailingBlankFrom) : value;
    key = '';
    value = '';
    trailingBlankFrom = null;
  };
  for (const character of text) {
    switch (state) {
      case 'pre-key':
        if (COMMENTS.includes(character)) state = 'comment';
        else if (!isBlank(character)) {
          state = 'key';
          key = character;
        }
        break;
      case 'key':
        if (isNewline(character)) {
          state = 'pre-key';
          key = '';
        } else if (character === '=') {
          state = 'pre-value';
          trailingBlankFrom = null;
        } else key += character;
        break;
      case 'pre-value':
        if (isNewline(character)) {
          push();
          state = 'pre-key';
        } else if (character === "'") state = 'single';
        else if (character === '"') state = 'double';
        else if (character === '\\') state = 'value-escape';
        else if (!isBlank(character)) {
          state = 'value';
          value += character;
        }
        break;
      case 'value':
        if (isNewline(character)) {
          push();
          state = 'pre-key';
        } else if (character === '\\') {
          state = 'value-escape';
          trailingBlankFrom = null;
        } else {
          if (!isBlank(character)) trailingBlankFrom = null;
          else trailingBlankFrom ??= value.length;
          value += character;
        }
        break;
      case 'value-escape':
        state = 'value';
        if (!isNewline(character)) value += character;
        break;
      case 'single':
        if (character === "'") state = 'pre-value';
        else value += character;
        break;
      case 'double':
        if (character === '"') state = 'pre-value';
        else if (character === '\\') state = 'double-escape';
        else value += character;
        break;
      case 'double-escape':
        state = 'double';
        if (NEEDS_SHELL_ESCAPE.includes(character)) value += character;
        else if (character !== '\n') value += `\\${character}`;
        break;
      case 'comment':
        if (character === '\\') state = 'comment-escape';
        else if (isNewline(character)) state = 'pre-key';
        break;
      case 'comment-escape':
        state = 'comment';
        break;
    }
  }
  if (state !== 'pre-key' && state !== 'key' && state !== 'comment' && state !== 'comment-escape') push();
  return values;
}
