/**
 * OutputCmdlets — Write-*, Out-* cmdlets.
 *
 * None of these require system providers; they manipulate the output stream only.
 */

import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { displayedDate, psValueToString, registeredDisplay, toCultureString } from '@/powershell/runtime/PSExpansion';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

// ─── Write-Output / echo ───────────────────────────────────────────────────

export class WriteOutputCmdlet implements ICmdlet {
  readonly name = 'write-output';
  readonly aliases = ['echo'] as const;
  readonly parameters = ['InputObject', 'NoEnumerate'] as const;

  execute(ctx: CmdletContext): PSValue {
    // Write-Output emits ONE item per positional arg (matches real PS).
    // `echo hello world` writes two lines: "hello" then "world".
    // Falls back to the pipeline input when there are no explicit args.
    if (ctx.named['noenumerate'] !== undefined && ctx.named['noenumerate'] !== false) {
      ctx.emitError('Write-Output : -NoEnumerate cannot be honoured here — every stage of this pipeline enumerates a collection, so a collection cannot be passed down as a single object.');
      return null;
    }
    const given = ctx.named['inputobject'];
    const explicit: PSValue[] = ctx.positional.length > 0
      ? ctx.positional
      : given !== undefined && given !== null
        ? (Array.isArray(given) ? given : [given])
        : [];
    const args: PSValue[] = explicit.length > 0
      ? explicit
      : ctx.pipeInput !== undefined && ctx.pipeInput !== null
        ? (Array.isArray(ctx.pipeInput) ? ctx.pipeInput : [ctx.pipeInput])
        : [];
    if (args.length === 0) { ctx.emit(''); return null; }
    const flat: PSValue[] = [];
    for (const item of args) {
      if (Array.isArray(item)) flat.push(...item);
      else flat.push(item);
    }
    for (const item of flat) ctx.emit(psValueToString(item));
    return flat.length === 1 ? flat[0] : (flat as PSValue);
  }
}

// ─── Write-Host ────────────────────────────────────────────────────────────

export class WriteHostCmdlet implements ICmdlet {
  readonly name = 'write-host';
  readonly aliases = [] as const;

  readonly parameters = ['Object', 'NoNewline', 'Separator', 'ForegroundColor', 'BackgroundColor'] as const;

  execute(ctx: CmdletContext): PSValue {
    const flatten = (value: PSValue): string[] =>
      Array.isArray(value) ? value.flatMap(flatten) : [toCultureString(value)];
    const parts: string[] = [];
    for (const p of ctx.positional) parts.push(...flatten(p));
    if (parts.length === 0 && ctx.pipeInput !== null && ctx.pipeInput !== undefined)
      parts.push(...flatten(ctx.pipeInput));

    const sep = ctx.named['separator'] !== undefined ? psValueToString(ctx.named['separator']) : ' ';
    ctx.emitHostMessage(parts.join(sep));
    return null;
  }
}

// ─── Write-Error ───────────────────────────────────────────────────────────

export class WriteErrorCmdlet implements ICmdlet {
  readonly name = 'write-error';
  readonly aliases = [] as const;
  readonly parameters = ['Message', 'Exception', 'ErrorRecord', 'Category', 'ErrorId', 'TargetObject', 'RecommendedAction', 'CategoryActivity', 'CategoryReason', 'CategoryTargetName', 'CategoryTargetType'] as const;

  execute(ctx: CmdletContext): PSValue {
    const record = ctx.named['errorrecord'];
    if (record !== undefined && record !== null) {
      ctx.emitErrorRecord(record);
      return null;
    }
    const exception = ctx.named['exception'];
    const exceptionMessage = exception !== undefined && exception !== null && typeof exception === 'object'
      ? (exception as Record<string, PSValue>).Message : undefined;
    const msg = psValueToString(ctx.named['message'] ?? ctx.positional[0] ?? exceptionMessage ?? ctx.pipeInput ?? '');
    ctx.emitError(msg);
    return null;
  }
}

// ─── Write-Warning / Write-Verbose / Write-Debug / Write-Information ───────

function messageOf(ctx: CmdletContext): string {
  return psValueToString(ctx.named['message'] ?? ctx.positional[0] ?? ctx.pipeInput ?? '');
}

export class WriteWarningCmdlet implements ICmdlet {
  readonly name = 'write-warning';
  readonly aliases = [] as const;
  readonly parameters = ['Message'] as const;

  execute(ctx: CmdletContext): PSValue {
    ctx.emitWarning(messageOf(ctx));
    return null;
  }
}

export class WriteVerboseCmdlet implements ICmdlet {
  readonly name = 'write-verbose';
  readonly aliases = [] as const;
  readonly parameters = ['Message'] as const;

  execute(ctx: CmdletContext): PSValue {
    ctx.emitVerbose(messageOf(ctx));
    return null;
  }
}

export class WriteDebugCmdlet implements ICmdlet {
  readonly name = 'write-debug';
  readonly aliases = [] as const;
  readonly parameters = ['Message'] as const;

  execute(ctx: CmdletContext): PSValue {
    ctx.emitDebug(messageOf(ctx));
    return null;
  }
}

export class WriteInformationCmdlet implements ICmdlet {
  readonly name = 'write-information';
  readonly aliases = [] as const;
  readonly parameters = ['MessageData', 'Tags'] as const;

  execute(ctx: CmdletContext): PSValue {
    const data = ctx.named['messagedata'] ?? ctx.positional[0] ?? ctx.pipeInput ?? null;
    const tags = ctx.named['tags'];
    ctx.emitInformation(data, tags === undefined || tags === null ? [] : (Array.isArray(tags) ? tags : [tags]).map(psValueToString));
    return null;
  }
}

class NoOpWriteCmdlet implements ICmdlet {
  constructor(readonly name: string, readonly aliases: readonly string[] = []) {}
  execute(_ctx: CmdletContext): PSValue { return null; }
}

export const WriteProgressCmdlet    = new NoOpWriteCmdlet('write-progress');

// ─── Out-Null ──────────────────────────────────────────────────────────────

export class OutNullCmdlet implements ICmdlet {
  readonly name = 'out-null';
  readonly aliases = [] as const;
  execute(_ctx: CmdletContext): PSValue { return null; }
}

// ─── Out-String ────────────────────────────────────────────────────────────

export class OutStringCmdlet implements ICmdlet {
  readonly name = 'out-string';
  readonly aliases = [] as const;
  readonly parameters = ['Stream'] as const;

  execute(ctx: CmdletContext): PSValue {
    const raw = ctx.pipeInput ?? ctx.positional[0] ?? null;
    const items = raw === null || raw === undefined
      ? []
      : Array.isArray(raw) ? raw : [raw];

    const allObjects = items.length > 0
      && items.every(v => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && registeredDisplay(v) === null);

    let text: string;
    if (allObjects) {
      // Same shape as default Format-Table rendering — NOT the inline
      // "Key=Value;" dump psValueToString produces.
      const keys = Object.keys(items[0] as Record<string, PSValue>);
      const w = 15;
      const header = keys.map(k => padToWidth(k, w)).join(' ');
      const sep    = keys.map(() => '-'.repeat(w)).join(' ');
      const rows = items.map(it => {
        const rec = it as Record<string, PSValue>;
        return keys.map(k => {
          const kk = Object.keys(rec).find(x => x.toLowerCase() === k.toLowerCase()) ?? k;
          return padToWidth(psValueToString(rec[kk] ?? ''), w);
        }).join(' ');
      });
      text = ['', header, sep, ...rows, ''].join('\n');
    } else {
      text = items.map(v => (v instanceof Date ? displayedDate(v) : psValueToString(v))).join('\n');
    }
    // PS terminates Out-String with a trailing newline.
    if (!text.endsWith('\n')) text += '\n';

    if (ctx.named['stream'] === true) {
      return text.split('\n');
    }
    return text;
  }
}

// ─── Out-Host ──────────────────────────────────────────────────────────────

export class OutHostCmdlet implements ICmdlet {
  readonly name = 'out-host';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    ctx.emit(psValueToString(ctx.pipeInput ?? ctx.positional[0] ?? null));
    return null;
  }
}

// ─── Out-File / Out-Printer (stubs) ───────────────────────────────────────

export const OutPrinterCmdlet = new NoOpWriteCmdlet('out-printer');
