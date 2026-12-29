import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaNatHost {
  manualNat(text: string, present: boolean): string;
  objectNat(text: string | undefined, present: boolean): string;
  showNat(text: string | undefined): string;
  showNatPool(): string;
  clearNatCounters(): string;
  showXlate(text: string | undefined): string;
  clearXlate(text: string | undefined): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

const INTERFACES: EnumValue = { keyword: '(', description: 'Open parenthesis for (<internal_if_name>,<external_if_name>) pair where <internal_if_name> is the Internal or prenat interface and <external_if_name> is the External or postnat interface' };

const MANUAL: readonly EnumValue[] = [
  INTERFACES,
  { keyword: '<1-2147483647>', description: 'Position of NAT rule within before auto section' },
  { keyword: 'after-auto', description: 'Insert NAT rule after auto section' },
  { keyword: 'source', description: 'Source NAT parameters' },
];

const AUTO: readonly EnumValue[] = [
  INTERFACES,
  { keyword: 'dynamic', description: 'Specify NAT type as dynamic' },
  { keyword: 'static', description: 'Specify NAT type as static' },
];

const SHOW_NAT: readonly EnumValue[] = [
  { keyword: 'A.B.C.D', description: 'Display the rules that translate this real address' },
  { keyword: 'object', description: 'Display the rules that translate this network object' },
  { keyword: 'object-group', description: 'Display the rules that translate this network object group' },
  { keyword: 'interface', description: 'Display the rules of a source interface' },
  { keyword: 'translated', description: 'Display the rules by translated addresses' },
  { keyword: 'detail', description: 'Display the addresses the objects stand for' },
];

const XLATE: readonly EnumValue[] = [
  { keyword: 'global', description: 'Enter this keyword to specify global ip range' },
  { keyword: 'gport', description: 'Enter this keyword to specify global port(s)' },
  { keyword: 'interface', description: 'Enter this keyword to specify an interface' },
  { keyword: 'local', description: 'Enter this keyword to specify local ip range' },
  { keyword: 'lport', description: 'Enter this keyword to specify local port(s)' },
  { keyword: 'type', description: 'Enter this keyword to specify xlate type' },
];

export function asaNatFamily(host: () => AsaNatHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[], minPrivilege: number,
    run: (args: Args) => string, undo?: (args: Args) => string,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege,
    run: (_session: unknown, args: Args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Args) => undo(args) } : {}),
  } as unknown as CommandSpec);

  return [
    spec('nat-manual', ['nat', rest('rule', 'Associate a network with a pool of global IP addresses', MANUAL)], 'Associate a network with a pool of global IP addresses',
      ['config'], 15, (args) => host().manualNat(args.rule ?? '', true), (args) => host().manualNat(args.rule ?? '', false)),
    { ...spec('nat-object', ['nat', rest('translation', 'Enable NAT on a singleton object', AUTO)], 'Enable NAT on a singleton object',
      ['config-object'], 15, (args) => host().objectNat(args.translation, true), (args) => host().objectNat(args.translation, false)), undoOmitsArguments: true } as CommandSpec,
    spec('show-nat', ['show', 'nat', rest('filter', 'Which rules to display', SHOW_NAT, true)], 'Display NAT policies in evaluation order', ASA_ENABLED_MODES, 1,
      (args) => host().showNat(args.filter)),
    spec('show-nat-pool', ['show', 'nat', 'pool'], 'Display the usage of the NAT pools', ASA_ENABLED_MODES, 1, () => host().showNatPool()),
    spec('clear-nat-counters', ['clear', 'nat', 'counters'], 'Clear NAT policy counters', ASA_ENABLED_MODES, 15, () => host().clearNatCounters()),
    spec('show-xlate', ['show', 'xlate', rest('filter', 'Which translations to display', [{ keyword: 'count', description: 'Display the translation count' }, ...XLATE], true)],
      'Display the translation table', ASA_ENABLED_MODES, 1, (args) => host().showXlate(args.filter)),
    spec('clear-xlate', ['clear', 'xlate', rest('filter', 'Which translations to clear', XLATE, true)], 'Clear current translation and connection information',
      ASA_ENABLED_MODES, 15, (args) => host().clearXlate(args.filter)),
  ];
}
