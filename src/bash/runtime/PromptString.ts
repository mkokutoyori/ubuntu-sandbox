import type { Environment } from './Environment';

export interface PromptFacts {
  readonly user: string;
  readonly root: boolean;
  readonly hostname: string;
  readonly terminal: string;
  readonly jobs: number;
  readonly commandNumber: number;
  readonly historyNumber: number;
}

export interface PromptClock {
  nowMs(): number;
  format(pattern: string, epochMs: number): string;
}

export const PROMPT_IGNORE_START = '\x01';
export const PROMPT_IGNORE_END = '\x02';
const BASH_RELEASE = '5.2';
const BASH_PATCH_LEVEL = '21';
const TIME_ESCAPES: Readonly<Record<string, string>> = { d: '%a %b %d', t: '%H:%M:%S', T: '%I:%M:%S', '@': '%I:%M %p', A: '%H:%M' };

function visible(text: string): string {
  return text.replace(/[\x00-\x1f\x7f]/g, (character) => (character === '\x7f' ? '^?' : `^${String.fromCharCode(character.charCodeAt(0) + 64)}`));
}

export function collapseHome(directory: string, home: string): string {
  if (home.length <= 1) return directory;
  if (directory === home) return '~';
  return directory.startsWith(`${home}/`) ? `~${directory.slice(home.length)}` : directory;
}

function trimDirectory(name: string, limit: string | undefined): string {
  if (limit === undefined || !/^\s*\+?\d+\s*$/.test(limit) || Number(limit) <= 0) return name;
  const start = name.startsWith('~') ? name.indexOf('/') + 1 : 0;
  if (name.startsWith('~') && start === 0) return name;
  const rest = name.slice(start);
  if (rest === '' || rest.split('/').length - 1 < Number(limit)) return name;
  let tail = rest.length;
  for (let left = Number(limit); left > 0 && tail > 0; left--) tail = rest.lastIndexOf('/', tail - 1);
  return tail <= 3 ? name : `${name.slice(0, start)}...${rest.slice(tail)}`;
}

function workingDirectory(env: Environment, lastComponent: boolean): string {
  const directory = env.get('PWD') ?? '.';
  const home = env.get('HOME');
  if (lastComponent && directory !== home) {
    return directory === '/' || directory === '//' ? directory : directory.slice(directory.lastIndexOf('/') + 1);
  }
  return trimDirectory(collapseHome(directory, home ?? ''), env.get('PROMPT_DIRTRIM'));
}

export function decodePromptEscapes(source: string, env: Environment, facts: PromptFacts, clock: PromptClock, expands: boolean): string {
  const quoted = (text: string): string => (expands ? text.replace(/[\\"$`]/g, '\\$&') : text);
  const time = (pattern: string): string => quoted(clock.format(pattern, clock.nowMs()));
  let out = '';
  for (let index = 0; index < source.length; index++) {
    if (source[index] !== '\\') {
      out += source[index];
      continue;
    }
    const code = source[++index];
    if (code === undefined) return `${out}\\`;
    const octal = /^[0-7]{1,3}/.exec(source.slice(index));
    if (octal !== null) {
      out += String.fromCharCode(parseInt(octal[0], 8) & 0xff);
      index += octal[0].length - 1;
      continue;
    }
    if (code in TIME_ESCAPES) {
      out += time(TIME_ESCAPES[code]);
      continue;
    }
    switch (code) {
      case 'D': {
        const close = source[index + 1] === '{' ? source.indexOf('}', index) : -1;
        if (source[index + 1] !== '{') {
          out += '\\D';
          break;
        }
        const end = close < 0 ? source.length : close;
        out += time(source.slice(index + 2, end) || '%X');
        index = end;
        break;
      }
      case 'n': out += '\n'; break;
      case 's': out += quoted(visible((env.get('0') ?? 'bash').replace(/^.*\//, ''))); break;
      case 'v': out += BASH_RELEASE; break;
      case 'V': out += `${BASH_RELEASE}.${BASH_PATCH_LEVEL}`; break;
      case 'w': out += quoted(visible(workingDirectory(env, false))); break;
      case 'W': out += quoted(visible(workingDirectory(env, true))); break;
      case 'u': out += facts.user; break;
      case 'h': out += quoted(facts.hostname.split('.')[0]); break;
      case 'H': out += quoted(facts.hostname); break;
      case '#': out += String(facts.commandNumber); break;
      case '!': out += String(facts.historyNumber); break;
      case '$': out += facts.root ? '#' : expands ? '\\$' : '$'; break;
      case 'j': out += String(facts.jobs); break;
      case 'l': out += facts.terminal.replace(/^.*\//, '') || 'tty'; break;
      case '[': out += PROMPT_IGNORE_START; break;
      case ']': out += PROMPT_IGNORE_END; break;
      case '\\': out += '\\'; break;
      case 'a': out += '\x07'; break;
      case 'e': out += '\x1b'; break;
      case 'r': out += '\r'; break;
      default: out += `\\${code}`;
    }
  }
  return out;
}

export function styledPrompt(prompt: string): string {
  return prompt.replace(/[\x01\x02]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/[\x07\r]/g, '');
}

export function plainPrompt(prompt: string): string {
  return styledPrompt(prompt).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}
