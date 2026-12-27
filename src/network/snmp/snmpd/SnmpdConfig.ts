import type { UsmSecurityLevel } from '../v3/SnmpV3Message';
import { parseCreateUser, PASSPHRASE_TOO_SHORT, securityLevelOf, type UsmUserDirective } from '../v3/UsmOptions';
import type { MibViewEntry } from '../mibView';
import type { SnmpCommunityAcl } from '../types';
import { parseObjectIdentifier } from '../netsnmp/NetSnmpOid';
import {
  configWords, nextWord, parseSource, parseView, type ConfigDiagnostic, type TrapdConfigHost,
} from '../trapd/TrapdConfig';

export interface SnmpdUserAccess {
  readonly name: string;
  readonly access: 'ro' | 'rw';
  readonly minimumLevel: UsmSecurityLevel;
  readonly viewName?: string;
}

export interface SnmpdConfig {
  communities: SnmpCommunityAcl[];
  views: Map<string, MibViewEntry[]>;
  agentAddresses: string[];
  location: string | null;
  contact: string | null;
  name: string | null;
  services: number | null;
  users: UsmUserDirective[];
  userAccess: SnmpdUserAccess[];
  engineIdText: string | null;
  engineIdDirectivesIgnored: string[];
}

export interface SnmpdConfigHost extends TrapdConfigHost {
  configFilesIn?(directory: string): readonly string[] | null;
  readConfigFile?(path: string): string | null;
}

export function emptySnmpdConfig(): SnmpdConfig {
  return { communities: [], views: new Map(), agentAddresses: [], location: null, contact: null, name: null, services: null, users: [], userAccess: [], engineIdText: null, engineIdDirectivesIgnored: [] };
}

const WARNING = 4;
const ERROR = 3;
const INFO = 6;
const MASTER_ON = new Set(['agentx', 'all', 'yes', 'on']);
const MASTER_OFF = new Set(['no', 'off', '0']);
const ADVERTISED_TOKENS = new Set(['engineidtype', 'engineidnic', 'authuser']);

export function parseSnmpdConfig(
  files: ReadonlyArray<{ readonly path: string; readonly text: string }>, host: SnmpdConfigHost,
): { config: SnmpdConfig; diagnostics: ConfigDiagnostic[] } {
  const config = emptySnmpdConfig();
  const diagnostics: ConfigDiagnostic[] = [];
  let counter = 0;
  const readView = (text: string | null, error: (message: string) => void): string | undefined | null => {
    if (text === null || text.trim() === '') return undefined;
    const view = nextWord(text);
    if (view.word === '-V' && view.rest !== null) return nextWord(view.rest).word;
    const oid = parseObjectIdentifier(view.word.replace(/^\./, ''), host.mibSearchPath());
    if (oid.kind === 'unknown') { error('bad SUBTREE object id'); return null; }
    const name = `viewCOMM${++counter}`;
    config.views.set(name, [{ oid: oid.oid, type: 'included' }]);
    return name;
  };
  const readFile = (file: { readonly path: string; readonly text: string }): void => {
    file.text.split('\n').forEach((raw, index) => {
      const line = raw.replace(/\r$/, '').trim();
      if (line === '' || line.startsWith('#')) return;
      const directive = nextWord(line);
      const rest = directive.rest ?? '';
      const report = (priority: number, level: 'Warning' | 'Error', message: string): void => {
        diagnostics.push({ priority, text: `${file.path}: line ${index + 1}: ${level}: ${message}\n` });
      };
      const error = (message: string): void => report(ERROR, 'Error', message);
      const token = directive.word.toLowerCase();
      const include = (path: string): boolean => {
        const text = host.readConfigFile?.(path) ?? null;
        if (text !== null) readFile({ path, text });
        return text !== null;
      };
      switch (token) {
        case 'agentaddress':
          config.agentAddresses.unshift(...rest.split(',').map((piece) => piece.trim()).filter((piece) => piece !== ''));
          break;
        case 'includedir': {
          const names = rest === '' ? null : host.configFilesIn?.(rest) ?? null;
          if (rest === '') error(`Blank line following ${directive.word} token.`);
          else if (names === null) error(`Can't open include dir '${rest}'.`);
          else names.filter((name) => /^[^.].*\.conf$/.test(name)).forEach((name) => include(`${rest}/${name}`));
          break;
        }
        case 'includefile': {
          const path = rest.startsWith('/') ? rest : `${file.path.slice(0, file.path.lastIndexOf('/'))}/${rest}`;
          if (rest === '') error(`Blank line following ${directive.word} token.`);
          else if (!include(path)) error(`Included file '${path}' not found.`);
          break;
        }
        case 'master':
          if (MASTER_ON.has(rest)) diagnostics.push({ priority: INFO, text: 'Turning on AgentX master support.\n' });
          else if (!MASTER_OFF.has(rest) && rest !== '1') error(`master '${rest}' unrecognised`);
          break;
        case 'syslocation': config.location = rest; break;
        case 'syscontact': config.contact = rest; break;
        case 'sysname': config.name = rest; break;
        case 'sysservices': config.services = Number.parseInt(rest, 10) || 0; break;
        case 'rocommunity6': case 'rwcommunity6':
          if (nextWord(rest).word === '') error('illegal line');
          break;
        case 'rocommunity': case 'rwcommunity': {
          const first = nextWord(rest);
          if (first.word === '') { error('illegal line'); break; }
          const source = first.rest === null ? null : nextWord(first.rest);
          const parsedSource = parseSource(source === null || source.word === '' ? 'default' : source.word, host);
          if ('error' in parsedSource) { error(parsedSource.error); break; }
          const viewName = readView(source?.rest ?? null, error);
          if (viewName === null) break;
          config.communities.push({
            community: first.word, access: token === 'rwcommunity' ? 'rw' : 'ro',
            ...(viewName === undefined ? {} : { viewName }),
            ...(parsedSource.source.mask === 0 ? {} : { source: parsedSource.source }),
          });
          break;
        }
        case 'view': {
          const view = parseView(rest, host, error);
          if (view !== null) config.views.set(view.name, [...(config.views.get(view.name) ?? []), view.subtree]);
          break;
        }
        case 'engineid': config.engineIdText = rest; break;
        case 'createuser': {
          const parsed = parseCreateUser(configWords(rest));
          if ('error' in parsed) {
            if (parsed.tooShort === true) diagnostics.push({ priority: ERROR, text: `${PASSPHRASE_TOO_SHORT}\n` });
            error(parsed.error);
          } else config.users.push(parsed.user);
          break;
        }
        case 'rouser': case 'rwuser': {
          const first = nextWord(rest);
          if (first.word === '') { error('illegal line'); break; }
          const levelWord = first.rest === null ? null : nextWord(first.rest);
          const minimumLevel = levelWord === null ? 'auth-no-priv' : securityLevelOf(levelWord.word);
          if (minimumLevel === null) { error('illegal line'); break; }
          const viewName = readView(levelWord?.rest ?? null, error);
          if (viewName === null) break;
          config.userAccess.push({
            name: first.word, access: token === 'rwuser' ? 'rw' : 'ro', minimumLevel, ...(viewName === undefined ? {} : { viewName }),
          });
          break;
        }
        default:
          if (ADVERTISED_TOKENS.has(token)) config.engineIdDirectivesIgnored.push(line);
          else report(WARNING, 'Warning', `Unknown token: ${directive.word}.`);
      }
    });
  };
  files.forEach(readFile);
  return { config, diagnostics };
}
