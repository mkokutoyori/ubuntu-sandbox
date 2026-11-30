/*
 * Probe: RMAN messages come from one catalogue (CLAUDE.md rule 12), as Oracle's come from ORACLE_ERRORS. Measured before the change: 102 `code: 'RMAN_nnnnn'` object
 * literals and 69 `RMAN-nnnnn` strings spread over 27 files under src/terminal/subshells/rman plus LinuxServer, the banner of three lines written out six times and the
 * texts of RMAN-06023 / 06403 / 01009 retyped at each site; CatalogCommand.ts passed `RMAN-06004: backup piece not found: ...` as the message of a RMAN_06004 error, which the renderer
 * prefixed a second time (the catalogue entry has no prefix to strip twice). The texts are unchanged (the transcripts of the rman suites and of the Lumiere tutorial are byte-identical);
 * the entries that are not the real Oracle wording keep the sandbox wording they always had, under a suffixed key (RMAN_01009_*, RMAN_06403_*) so that one key is one text.
 *
 * Discriminated with git stash on src: the whole file fails before the change (the module does not exist); the witness (rmanFailure(RMAN_ERRORS.RMAN_06428) renders as rmanErrorMessage does)
 * and the number-agrees-with-key case are structural and would pass on any catalogue. The scan case is the ratchet: a new inline RMAN literal in the RMAN subshell fails it.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanErrorCode, rmanFailure, rmanMessage, rmanStack } from '@/terminal/subshells/rman/core/RmanMessages';
import { rmanErrorMessage } from '@/terminal/subshells/rman/core/RmanError';

const ROOT = 'src/terminal/subshells/rman';

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });

describe('the RMAN catalogue', () => {
  it('every entry starts with the number its key carries', () => {
    for (const [key, text] of Object.entries(RMAN_ERRORS)) {
      expect(text.startsWith(`RMAN-${key.slice(5, 10)}: `), key).toBe(true);
    }
  });

  it('no two keys spell the same text', () => {
    const texts = Object.values(RMAN_ERRORS);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('the stack header is the three lines RMAN prints', () => {
    expect(RMAN_ERROR_STACK_HEADER).toHaveLength(3);
    expect(RMAN_ERROR_STACK_HEADER[1]).toBe('RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============');
    expect(RMAN_ERROR_STACK_HEADER[0]).toBe(RMAN_ERROR_STACK_HEADER[2]);
  });

  it('witness: a typed failure renders through rmanErrorMessage with its prefix once', () => {
    const failure = rmanFailure(RMAN_ERRORS.RMAN_06428);
    expect(failure.code).toBe('RMAN_06428');
    expect(rmanErrorMessage(failure)).toBe('RMAN-06428: recovery catalog is not installed');
  });

  it('a typed failure carries the code of its template and substitutes the values', () => {
    const failure = rmanFailure(RMAN_ERRORS.RMAN_06004_PIECE, '/backup/a.bkp');
    expect(failure.code).toBe('RMAN_06004');
    expect(rmanErrorMessage(failure)).toBe('RMAN-06004: backup piece not found: /backup/a.bkp');
  });

  it('a multi-line failure keeps the code of its first line', () => {
    const failure = rmanFailure([RMAN_ERRORS.RMAN_06053, rmanMessage(RMAN_ERRORS.RMAN_06025, 1, 7, 42)].join('\n'));
    expect(failure.code).toBe('RMAN_06053');
    expect(rmanErrorMessage(failure).split('\n')[1]).toBe('RMAN-06025: no backup of archived log for thread 1 with sequence 7 and starting SCN of 42 found to restore');
  });

  it('a stack is relayed verbatim, line by line', () => {
    const stack = rmanStack(RMAN_ERRORS.RMAN_06149);
    expect(rmanErrorMessage(stack)).toBe('RMAN-06149: cannot BACKUP DATABASE in NOARCHIVELOG mode');
  });

  it('rmanErrorCode reads the number back', () => {
    expect(rmanErrorCode(RMAN_ERRORS.RMAN_06403)).toBe(6403);
    expect(rmanErrorCode('no code here')).toBe(0);
  });
});

describe('the RMAN subshell spells no Oracle message of its own either', () => {
  const files = sourceFiles(ROOT).filter((file) => file !== `${ROOT}/core/RmanError.ts`);

  it('no file writes an ORA-nnnnn text, they all come from ORACLE_ERRORS', () => {
    const offenders = files.flatMap((file) => readFileSync(file, 'utf8').split('\n')
      .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line) && /ORA-\d{5}/.test(line))
      .map((line) => `${file}: ${line.trim()}`));
    expect(offenders).toEqual([]);
  });

  it('LinuxServer reads the privilege error through the catalogue', () => {
    const source = readFileSync('src/network/devices/LinuxServer.ts', 'utf8');
    expect(source).not.toMatch(/ORA-\d{5}/);
  });
});

describe('the RMAN subshell spells no message of its own', () => {
  const allowed = new Set([`${ROOT}/core/RmanMessages.ts`, `${ROOT}/core/RmanError.ts`]);
  const files = sourceFiles(ROOT).filter((file) => !allowed.has(file));

  it('witness: the scan reads the engine and the catalogue is the only file left out', () => {
    expect(files).toContain(`${ROOT}/job/RmanJobEngine.ts`);
    expect(files.length).toBeGreaterThan(40);
  });

  it('no file writes an RMAN-nnnnn text or a typed code literal', () => {
    const offenders = files.flatMap((file) => {
      const code = readFileSync(file, 'utf8').split('\n')
        .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line));
      return code.filter((line) => /RMAN-\d{5}|code: 'RMAN_\d+'/.test(line)).map((line) => `${file}: ${line.trim()}`);
    });
    expect(offenders).toEqual([]);
  });
});

describe('RMAN-00558 as the official message page words it', () => {
  it('says "input commands"', () => {
    expect(RMAN_ERRORS.RMAN_00558).toBe('RMAN-00558: error encountered while parsing input commands');
  });
});
