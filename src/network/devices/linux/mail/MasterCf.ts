export interface MasterService {
  readonly name: string;
  readonly type: string;
  readonly processLimit: number | null;
  readonly program: string;
  readonly overrides: ReadonlyMap<string, string>;
}

const COMMAND_FIELD = 7;

function logicalLines(text: string): string[] {
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\s/.test(line) && lines.length > 0) lines[lines.length - 1] += ` ${line.trim()}`;
    else lines.push(line.trim());
  }
  return lines;
}

function overridesIn(words: readonly string[]): Map<string, string> {
  const overrides = new Map<string, string>();
  for (let at = 0; at < words.length; at++) {
    const setting = words[at] === '-o' ? words[++at] : /^-o(.+)/.exec(words[at])?.[1];
    const equals = setting?.indexOf('=') ?? -1;
    if (setting !== undefined && equals > 0) overrides.set(setting.slice(0, equals), setting.slice(equals + 1));
  }
  return overrides;
}

export function parseMasterCf(text: string): MasterService[] {
  return logicalLines(text).flatMap((line): MasterService[] => {
    const fields = line.split(/\s+/);
    if (fields.length <= COMMAND_FIELD) return [];
    const limit = fields[COMMAND_FIELD - 1];
    return [{
      name: fields[0], type: fields[1], processLimit: /^\d+$/.test(limit) ? Number(limit) : null,
      program: fields[COMMAND_FIELD], overrides: overridesIn(fields.slice(COMMAND_FIELD + 1)),
    }];
  });
}

export interface InetEndpoint {
  readonly host: string | null;
  readonly service: string;
}

export function inetEndpointOf(name: string): InetEndpoint {
  const [, bracketed, plain, service] = /^(?:\[([^\]]*)\]:|([^:]*):)?(.+)$/.exec(name) ?? [];
  const host = bracketed ?? plain;
  return { host: host === undefined || host === '' ? null : host, service: service ?? name };
}
