import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { LongOption } from '../Getopt';

interface NftOption {
  readonly name: string | null;
  readonly letter: string;
  readonly argument?: string;
  readonly help: string;
}

const GENERAL: readonly NftOption[] = [
  { name: 'help', letter: 'h', help: 'Show this help' },
  { name: 'version', letter: 'v', help: 'Show version information' },
  { name: null, letter: 'V', help: 'Show extended version information' },
];
const INPUT_HANDLING: readonly NftOption[] = [
  { name: 'file', letter: 'f', argument: '<filename>', help: 'Read input from <filename>' },
  { name: 'define', letter: 'D', argument: '<name=value>', help: 'Define variable, e.g. --define foo=1.2.3.4' },
  { name: 'interactive', letter: 'i', help: 'Read input from interactive CLI' },
  { name: 'includepath', letter: 'I', argument: '<directory>', help: 'Add <directory> to the paths searched for include files. Default is: /etc' },
  { name: 'check', letter: 'c', help: 'Check commands validity without actually applying the changes.' },
  { name: 'optimize', letter: 'o', help: 'Optimize ruleset' },
];
const LIST_FORMATTING: readonly NftOption[] = [
  { name: 'handle', letter: 'a', help: 'Output rule handle.' },
  { name: 'stateless', letter: 's', help: 'Omit stateful information of ruleset.' },
  { name: 'terse', letter: 't', help: 'Omit contents of sets.' },
  { name: 'service', letter: 'S', help: 'Translate ports to service names as described in /etc/services.' },
  { name: 'reversedns', letter: 'N', help: 'Translate IP addresses to names.' },
  { name: 'guid', letter: 'u', help: 'Print UID/GID as defined in /etc/passwd and /etc/group.' },
  { name: 'numeric', letter: 'n', help: 'Print fully numerical output.' },
  { name: 'numeric-priority', letter: 'y', help: 'Print chain priority numerically.' },
  { name: 'numeric-protocol', letter: 'p', help: 'Print layer 4 protocols numerically.' },
  { name: 'numeric-time', letter: 'T', help: 'Print time values numerically.' },
];
const OUTPUT_FORMATTING: readonly NftOption[] = [
  { name: 'echo', letter: 'e', help: 'Echo what has been added, inserted or replaced.' },
  { name: 'json', letter: 'j', help: 'Format output in JSON' },
  { name: 'debug', letter: 'd', argument: '<level [,level...]>', help: 'Specify debugging level (scanner, parser, eval, netlink, mnl, proto-ctx, segtree, all)' },
];
const EVERY_OPTION = [...GENERAL, ...INPUT_HANDLING, ...LIST_FORMATTING, ...OUTPUT_FORMATTING];

const optionLine = ({ name, letter, argument, help }: NftOption): string =>
  `${padToWidth(`  -${letter}${name === null ? '' : `, --${name}`}${argument === undefined ? '' : ` ${argument}`}`, 34)}${help}`;

export const NFT_OPTSTRING = `+${EVERY_OPTION.map(({ letter, argument }) => `${letter}${argument === undefined ? '' : ':'}`).join('')}`;

export const NFT_LONG_OPTIONS: readonly LongOption[] = EVERY_OPTION.flatMap(({ name, letter, argument }) =>
  (name === null ? [] : [{ name, letter, takesArgument: argument !== undefined }]));

export const NFT_HELP = [
  'Usage: nft [ options ] [ cmds... ]', '',
  'Options (general):', ...GENERAL.map(optionLine), '',
  'Options (ruleset input handling):', ...INPUT_HANDLING.map(optionLine), '',
  'Options (ruleset list formatting):', ...LIST_FORMATTING.map(optionLine), '',
  'Options (command output formatting):', ...OUTPUT_FORMATTING.map(optionLine), '',
].join('\n');

export const NFT_VERSION = 'nftables v1.0.2 (Lester Gooch)';
export const NFT_LONG_VERSION = `${NFT_VERSION}\n  cli:\t\teditline\n  json:\t\tyes\n  minigmp:\tno\n  libxtables:\tyes`;
