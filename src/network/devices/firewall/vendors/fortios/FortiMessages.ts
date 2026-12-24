export const FORTI_COMMAND_FAIL = 'Command fail. Return code -61';
export const FORTI_UNKNOWN_ACTION = 'Unknown action 0';
const VALUE_ECHO_WIDTH = 37;
const DATASOURCE_INTERFACE_REFERENCES: readonly string[] = ['interface', 'associated-interface', 'extintf'];
export const FORTI_INCOMPLETE_RETURN = -160;
export const FORTI_CONFIG_RETURN = 1;
const END_CODE_MARKER = /\n@end -?\d+/;

export function commandFailCode(code: number): string {
  return `Command fail. Return code ${code}`;
}

export const FORTI_NOT_FOUND = 'entry not found in datasource';
export const FORTI_DUPLICATE = 'duplicate name';
export const FORTI_IN_USE = 'Cannot delete entry: it is used by other entries';
export const FORTI_PERMISSION = 'Permission denied';
export const FORTI_RENAME_OVERWRITE = 'There already exists an entry with the same name, this operation will overwrite the entry!';
export const FORTI_CONFIRM = 'Do you want to continue? (y/n)';

export const HINT_PREFIX = 'NOTE:';
export const COMMIT_HINT_MARKER = '\n@hint ';

export interface FortiFailure {
  readonly text: string;
  readonly hint?: string;
}

let hintsEnabled = true;

export function setHintsEnabled(enabled: boolean): void {
  hintsEnabled = enabled;
}

export function hintsAreEnabled(): boolean {
  return hintsEnabled;
}

export function renderFailure(failure: FortiFailure): string {
  if (!hintsEnabled || failure.hint === undefined) return failure.text;
  return `${failure.text}\n${HINT_PREFIX} ${failure.hint}`;
}

function fail(text: string, hint?: string): string {
  return renderFailure({ text, hint });
}

export const FortiMessages = {
  entryInUse(holders: number): string {
    return fail(`The entry is used by other ${holders} entries\n${commandFailCode(-23)}`);
  },

  commandFail(hint?: string): string {
    return fail(FORTI_COMMAND_FAIL, hint);
  },

  unknownCommand(verb: string): string {
    return fail(
      FORTI_UNKNOWN_ACTION,
      `unknown command "${verb}". Type ? for the list.`,
    );
  },

  invalidDebugLevel(raw: string): string {
    return `'${raw}' is not a valid debug level.  Please enter an <integer> value.`;
  },

  debugTimeout(): string {
    return 'Debug messages will be on for 30 minutes.';
  },

  parseError(word: string, hint?: string, code = -61): string {
    return fail(`command parse error before '${word}'\n${commandFailCode(code)}`, hint);
  },

  valueDetail(detail: string, value: string, code: number, hint?: string): string {
    return fail(`${detail}\n\nvalue parse error before '${value}'\n${commandFailCode(code)}`, hint);
  },

  rejection(lines: readonly string[], token: string, code: number, compact = false, bare = false, inline = false): string {
    if (code === 0) return fail(lines.join('\n'));
    if (inline) return fail(`${lines.join('\n')}${commandFailCode(code)}`);
    if (bare) return fail(`${lines.join('\n')}\n${commandFailCode(code)}`);
    if (compact) return fail(`${lines.join('\n')}\nvalue parse error before '${token}'\n${commandFailCode(code)}`);
    if (code === FORTI_INCOMPLETE_RETURN) {
      return fail(`${lines.join('\n')}\n\nincomplete command in the end\n${commandFailCode(code)}`);
    }
    return this.valueDetail(lines.join('\n'), token, code);
  },

  addedThenRejected(key: string, lines: readonly string[], code: number): string {
    return fail(`new entry '${key}' added\n${lines.join('\n')}\n${commandFailCode(code)}`);
  },

  maxEntriesReached(): string {
    return fail('Command fail. Return code -4 (reached the maximum number of entries)');
  },

  tooLong(value: string, limit: number): string {
    return fail(`string value is too long. the size is ${value.length}, the limit is ${limit}\n\nvalue parse error before '${value.slice(0, VALUE_ECHO_WIDTH)}\n${commandFailCode(-1)}`);
  },

  invalidInteger(value: string): string {
    return this.valueDetail(`invalid unsigned integer value: ${value}`, value, -651);
  },

  outOfRange(attribute: string, value: string, low: number, high: number): string {
    return this.valueDetail(`The ${attribute} value ${value} must be in the range of ${low}-${high}.`, value, -61);
  },

  invalidIp(token: string): string {
    return this.valueDetail('invalid ip address', token, -8);
  },

  nonContiguousNetmask(token: string): string {
    return this.valueDetail('invalid netmask.', token, -9);
  },

  invalidNetmask(token: string): string {
    return this.valueDetail('invalid netmask', token, -9);
  },

  valueError(value: string, hint?: string): string {
    return fail(`value parse error before '${value}'\n${FORTI_COMMAND_FAIL}`, hint);
  },

  unknownPath(path: string, verb = 'config', offending?: string): string {
    return this.parseError(
      offending ?? path.split(/\s+/)[0] ?? '',
      `unknown configuration path "${path}". Type \`${verb} ?\` for the list of branches.`,
      verb === 'config' ? FORTI_CONFIG_RETURN : -61,
    );
  },

  unknownAction(what: string): string {
    return this.parseError(
      what.split(/\s+/).pop() ?? what,
      `unknown action "${what}". Type \`execute ?\` for the list.`,
    );
  },

  unknownAttribute(attribute: string, path: string): string {
    return this.parseError(
      attribute,
      `unknown attribute "${attribute}" under \`config ${path}\`. `
      + 'Type `set ?` for the list.',
    );
  },

  unimplemented(attribute: string, reason: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`set ${attribute}\` exists on a real FortiGate; ${reason}`,
    );
  },

  unimplementedAction(action: string, reason: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`execute ${action}\` exists on a real FortiGate; ${reason}`,
    );
  },

  unmodelledDiagnose(path: string, verb = 'diagnose'): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`${verb} ${path}\` exists on a real FortiGate; the simulator does not model it.`,
    );
  },

  needsConsole(action: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`execute ${action}\` asks for a password, so it only runs from an `
      + 'interactive console; this invocation has no terminal to prompt on.',
    );
  },

  noPermission(path: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `you do not have permission to change \`${path}\`; this access profile `
      + 'grants read access only to that group of settings.',
    );
  },

  unimplementedValue(attribute: string, value: string, reason: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`set ${attribute} ${value}\` exists on a real FortiGate; ${reason}`,
    );
  },

  unimplementedPath(path: string, reason: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `\`config ${path}\` exists on a real FortiGate; ${reason}`,
    );
  },

  needsEdit(path: string): string {
    return fail(
      FORTI_UNKNOWN_ACTION,
      `"${path}" is a table: use \`edit <key>\` before setting a value.`,
    );
  },

  notATable(path: string): string {
    return fail(
      FORTI_UNKNOWN_ACTION,
      `"${path}" is a single object: \`edit\` has no meaning here, `
      + 'set the values directly.',
    );
  },

  setOutside(table: { spec: { path: readonly string[] } } | undefined): string {
    if (table) return this.needsEdit(table.spec.path.join(' '));
    return fail(
      FORTI_UNKNOWN_ACTION,
      '`set` only applies to an object opened with `config` then `edit`.',
    );
  },

  outsideObject(verb: string): string {
    return fail(
      FORTI_UNKNOWN_ACTION,
      `\`${verb}\` only applies to an object opened with \`edit\`.`,
    );
  },

  outsideTable(verb: string): string {
    return fail(
      FORTI_UNKNOWN_ACTION,
      `\`${verb}\` only applies inside a table opened with \`config\`.`,
    );
  },

  notOrdered(verb: string, path: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `table "${path}" is not ordered; \`${verb}\` has no meaning here.`,
    );
  },

  notMultiValue(verb: string, attribute: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `"${attribute}" holds a single value; \`${verb}\` only applies to a list.`,
    );
  },

  unknownReference(attribute: string, value: string, target: string, checkedName = attribute, nodeChecked = false): string {
    if ((target === 'system interface' && !DATASOURCE_INTERFACE_REFERENCES.includes(attribute)) || nodeChecked) {
      return this.valueDetail(`node_check_object fail! for ${checkedName} ${value}`, value, -651,
        `"${value}" does not exist in \`${target}\`; \`set ${attribute}\` references a declared object.`);
    }
    return this.valueDetail(FORTI_NOT_FOUND, value, -3,
      `"${value}" does not exist in \`${target}\`; \`set ${attribute}\` references a declared object.`);
  },

  unknownAddress(value: string): string {
    return this.valueDetail(`Cannot find the address/address group.\nnode_check_object fail! for name ${value}`, value, -651,
      `"${value}" does not exist among the addresses and address groups.`);
  },

  notInDatasource(value: string, hint?: string): string {
    return fail(
      `${FORTI_NOT_FOUND}\nvalue parse error before '${value}'\n${FORTI_COMMAND_FAIL}`,
      hint,
    );
  },

  renameOverwriteQuestion(): string {
    return `${FORTI_RENAME_OVERWRITE}\n${FORTI_CONFIRM}`;
  },

  duplicate(key: string): string {
    return fail(`${FORTI_DUPLICATE}\n${FORTI_COMMAND_FAIL}`, `"${key}" already exists.`);
  },

  cloneToItself(): string {
    return `Can not clone a table entry to itself\n${commandFailCode(-651)}`;
  },

  tableEntryNotFound(kind: 'entry' | 'name', key: string): string {
    return `table ${kind} '${key}' is not found!\n${commandFailCode(2)}`;
  },

  moveFailed(): string {
    return commandFailCode(1);
  },

  unknownPhase2(name: string): string {
    return `Unknown phase2: ${name}\n${commandFailCode(-3)}`;
  },

  unknownKey(key: string): string {
    return fail(`${FORTI_NOT_FOUND}\n${FORTI_COMMAND_FAIL}`, `"${key}" does not exist.`);
  },

  commitFailed(refusal: string): string {
    const [answer, hint] = refusal.split(COMMIT_HINT_MARKER);
    if (/\n@end \d+$/.test(answer)) return fail(answer.replace(END_CODE_MARKER, ''), hint);
    return fail(`${answer.replace(END_CODE_MARKER, '')}\n${commandFailCode(FORTI_CONFIG_RETURN)}`, hint);
  },

  endRefused(refusal: string): string {
    const [answer, hint] = refusal.split(COMMIT_HINT_MARKER);
    const code = /\n@end (-?\d+)/.exec(answer)?.[1] ?? /operator error, (-?\d+)/.exec(answer)?.[1] ?? '-56';
    return fail(`${answer.replace(END_CODE_MARKER, '')}\n${commandFailCode(Number(code))}`, hint);
  },

  entryNotInTable(key: string): string {
    return fail('entry is not found in table', `"${key}" does not exist.`);
  },

  deleteMissing(key: string): string {
    return fail(`delete table entry ${key} unset oper error ret=-3\n${commandFailCode(-3)}`, `"${key}" does not exist.`);
  },

  readOnly(attribute: string): string {
    return fail(
      FORTI_COMMAND_FAIL,
      `"${attribute}" is read-only; the system sets it itself.`,
    );
  },

  incomplete(what: string): string {
    return what === 'a path'
      ? this.incompleteObject()
      : fail(`incomplete command in the end\n${commandFailCode(FORTI_INCOMPLETE_RETURN)}`, `${what} is missing.`);
  },

  incompleteConfigKey(): string {
    return fail(`incomplete command in the end\n${commandFailCode(FORTI_CONFIG_RETURN)}`, 'the key is missing.');
  },

  incompleteSubcommand(what: string): string {
    return fail(`no object in the end\n${commandFailCode(FORTI_INCOMPLETE_RETURN)}`, `${what} is missing.`);
  },

  sdwanDaemonNotRunning(): string {
    return 'SD-WAN daemon is not running.';
  },

  noAttributeInput(): string {
    return `command_cli_diag:6215 no attribute input.\n${FORTI_COMMAND_FAIL}`;
  },

  incompleteObject(code = FORTI_INCOMPLETE_RETURN): string {
    return fail(`no object in the end\n${commandFailCode(code)}`, 'a path is missing.');
  },

  ambiguous(word: string, candidates: readonly string[]): string {
    return fail(
      `ambiguous command before '${word}'\n${commandFailCode(-7)}`,
      `"${word}" is ambiguous: ${candidates.join(', ')}.`,
    );
  },

  noSaveNeeded(): string {
    return fail(
      FORTI_COMMAND_FAIL,
      'FortiOS saves the configuration automatically on every `end`; '
      + 'there is no save command to type.',
    );
  },
};
