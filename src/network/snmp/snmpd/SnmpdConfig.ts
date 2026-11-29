import type { MibViewEntry } from '../mibView';
import type { SnmpCommunityAcl } from '../types';
import { parseObjectIdentifier } from '../netsnmp/NetSnmpOid';
import {
  nextWord, parseSource, parseView, type ConfigDiagnostic, type TrapdConfigHost,
} from '../trapd/TrapdConfig';

export interface SnmpdConfig {
  communities: SnmpCommunityAcl[];
  views: Map<string, MibViewEntry[]>;
  agentAddresses: string[];
  location: string | null;
  contact: string | null;
  name: string | null;
  services: number | null;
  v3UsersIgnored: string[];
}

export function emptySnmpdConfig(): SnmpdConfig {
  return { communities: [], views: new Map(), agentAddresses: [], location: null, contact: null, name: null, services: null, v3UsersIgnored: [] };
}

const WARNING = 4;
const ERROR = 3;
const ADVERTISED_TOKENS = new Set(['rouser', 'rwuser', 'createuser', 'engineid', 'engineidtype', 'engineidnic', 'authuser']);

export function parseSnmpdConfig(
  files: ReadonlyArray<{ readonly path: string; readonly text: string }>, host: TrapdConfigHost,
): { config: SnmpdConfig; diagnostics: ConfigDiagnostic[] } {
  const config = emptySnmpdConfig();
  const diagnostics: ConfigDiagnostic[] = [];
  let counter = 0;
  for (const file of files) {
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
      switch (token) {
        case 'agentaddress':
          config.agentAddresses.unshift(...rest.split(',').map((piece) => piece.trim()).filter((piece) => piece !== ''));
          break;
        case 'syslocation': config.location = rest; break;
        case 'syscontact': config.contact = rest; break;
        case 'sysname': config.name = rest; break;
        case 'sysservices': config.services = Number.parseInt(rest, 10) || 0; break;
        case 'rocommunity': case 'rwcommunity': {
          const first = nextWord(rest);
          if (first.word === '') { error('illegal line'); break; }
          const source = first.rest === null ? null : nextWord(first.rest);
          const parsedSource = parseSource(source === null || source.word === '' ? 'default' : source.word, host);
          if ('error' in parsedSource) { error(parsedSource.error); break; }
          let viewName: string | undefined;
          if (source !== null && source.rest !== null) {
            const view = nextWord(source.rest);
            if (view.word === '-V' && view.rest !== null) viewName = nextWord(view.rest).word;
            else {
              const oid = parseObjectIdentifier(view.word.replace(/^\./, ''), host.mibSearchPath());
              if (oid.kind === 'unknown') { error('bad SUBTREE object id'); break; }
              viewName = `viewCOMM${++counter}`;
              config.views.set(viewName, [{ oid: oid.oid, type: 'included' }]);
            }
          }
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
        default:
          if (ADVERTISED_TOKENS.has(token)) config.v3UsersIgnored.push(line);
          else report(WARNING, 'Warning', `Unknown token: ${directive.word}.`);
      }
    });
  }
  return { config, diagnostics };
}
