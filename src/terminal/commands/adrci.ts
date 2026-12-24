import type { HostCapableDevice } from '@/network';
import { AdrciInterpreter, ADRCI_USAGE, adrciCommands } from '@/database/oracle/alert/AdrciInterpreter';
import { hostOffsetLabel, hostWallDate, hostBannerTime } from '@/database/oracle/time/OracleHostClock';
import { LRM_ERRORS, ORACLE_BANNER, ORACLE_CONFIG, oracleError } from '@/database/oracle/OracleConfig';
import { getOracleDatabase, initOracleFilesystem } from './database';

export interface AdrciRun {
  readonly lines: string[];
  readonly exitCode: number;
}

export const ADRCI_PROMPT = 'adrci> ';

export function adrciInterpreterOn(device: HostCapableDevice): AdrciInterpreter {
  initOracleFilesystem(device);
  const instance = getOracleDatabase(device.getId()).instance;
  const disk = device as { editorListDirectory?: (path: string) => string[] | null };
  return new AdrciInterpreter({
    listDirectory: path => disk.editorListDirectory?.(path) ?? null,
    alertEntries: home => {
      const absolute = `${ORACLE_CONFIG.BASE}/${home}`;
      if (absolute === ORACLE_CONFIG.DIAG_HOME) return instance.alertLog().entries();
      const listener = instance.allListeners().find(candidate => candidate.diagnosticHome() === absolute);
      if (listener === undefined) return [];
      const clock = instance.hostClock();
      return listener.logEntries().flatMap(({ at, messages }) => messages.map(text => ({
        wallIso: hostWallDate(clock, at).toISOString().slice(0, -1), offset: hostOffsetLabel(clock), text,
      })));
    },
  });
}

export function adrciBanner(device: HostCapableDevice): string[] {
  const clock = getOracleDatabase(device.getId()).instance.hostClock();
  return [
    '', `ADRCI: Release 19.0.0.0.0 - Production on ${hostBannerTime(clock)}`, '',
    ORACLE_BANNER.UTILITIES_COPYRIGHT, '', `ADR base = "${ORACLE_CONFIG.BASE}"`,
  ];
}

function runEach(interpreter: AdrciInterpreter, commands: readonly string[], prompt: string): string[] {
  const lines: string[] = [];
  let pending = prompt;
  for (const command of commands) {
    const reply = interpreter.run(command);
    if (reply.exit) return prompt === '' ? lines : [...lines, pending];
    if (reply.lines.length === 0) { pending += prompt; continue; }
    lines.push(`${pending}${reply.lines[0]}`, ...reply.lines.slice(1));
    pending = prompt;
  }
  return prompt === '' ? lines : [...lines, pending];
}

export function runAdrci(device: HostCapableDevice, args: readonly string[], stdin: string): AdrciRun {
  if (args.length === 0) {
    const interpreter = adrciInterpreterOn(device);
    const typed = stdin.split('\n').flatMap(line => (line.trim() === '' ? [] : adrciCommands(line)));
    return { lines: [...adrciBanner(device), ...runEach(interpreter, typed, ADRCI_PROMPT)], exitCode: 0 };
  }
  const line = args.join(' ');
  if (/^-?help$/i.test(line)) return { lines: [...ADRCI_USAGE], exitCode: 1 };
  const option = /^(exec|script)\s*=\s*([\s\S]*)$/i.exec(line);
  if (option === null) return { lines: [oracleError(LRM_ERRORS.LRM_00108, args[0])], exitCode: 1 };
  const value = option[2].trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  if (value === '') return { lines: [LRM_ERRORS.LRM_00118], exitCode: 1 };
  const script = option[1].toLowerCase() === 'script' ? device.readFileForEditor?.(value) ?? '' : value;
  return { lines: runEach(adrciInterpreterOn(device), script.split('\n').flatMap(adrciCommands), ''), exitCode: 0 };
}
