import { ORACLE_CONFIG } from '../OracleConfig';
import {
  bannerOf, CENTRAL_INVENTORY, dayOf, INSTALLED_PATCHES, INVENTORY_POINTER, OPATCH_LOGS, OPATCH_VERSION, OUI_VERSION, timeOf,
  type InstalledPatch, type PatchingHost, type PatchingRun,
} from './HomeInventory';
import help from './patchingHelp19c.json';

const COMMANDS = ['apply', 'napply', 'rollback', 'nrollback', 'lsinventory', 'lsinv', 'lspatches', 'compare', 'query', 'util', 'prereq', 'version'];
const RULE = '-'.repeat(80);
const BUG_LINE_WIDTH = 72;
const EXIT = { syntax: 14, arguments: 135, session: 73, prereq: 2, area: 75, unregistered: 1 } as const;

const copyright = (at: Date): string => `Oracle Interim Patch Installer version ${OPATCH_VERSION}\nCopyright (c) ${at.getUTCFullYear()}, Oracle Corporation.  All rights reserved.\n`;
const succeeded = (text: string): PatchingRun => ({ output: `${text}\nOPatch succeeded.\n`, exitCode: 0 });
const failed = (text: string, exitCode: number): PatchingRun => ({ output: `${text}\nOPatch failed with error code ${exitCode}\n`, exitCode });

function bugLines(bugs: readonly number[]): string {
  const lines: string[] = [];
  for (const bug of bugs) {
    const extended = lines.length === 0 ? '' : `${lines[lines.length - 1]}, ${bug}`;
    if (extended !== '' && extended.length <= BUG_LINE_WIDTH) lines[lines.length - 1] = extended;
    else lines.push(String(bug));
  }
  return lines.map((line) => `     ${line}`).join('\n');
}

function patchBlock(patch: InstalledPatch): string {
  return `Patch  ${String(patch.id).padEnd(13)}: applied on ${patch.appliedOn}\nUnique Patch ID:  ${patch.uniqueId}\n`
    + `Patch description:  "${patch.description}"\n   Created on ${patch.createdOn}\n   Bugs fixed:\n${bugLines(patch.bugsFixed.map(([id]) => id))}\n`;
}

function inventoryText(host: PatchingHost): string {
  return `${RULE}\nLocal Machine Information::\nHostname: ${host.hostname}\nARU platform id: 226\nARU platform description:: Linux x86-64\n\n`
    + `Installed Top-level Products (1): \n\n${'Oracle Database 19c'.padEnd(69)}19.0.0.0.0\nThere are 1 products installed in this Oracle Home.\n\n\n`
    + `Interim patches (${INSTALLED_PATCHES.length}) :\n\n${INSTALLED_PATCHES.map(patchBlock).join('\n')}\n\n\n${RULE}\n`;
}

const optionValue = (args: readonly string[], name: string): string | undefined => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};

const patchList = (): string => INSTALLED_PATCHES.map(({ id, description }) => `${id};${description}\n`).join('');

export function runOpatch(args: readonly string[], host: PatchingHost): PatchingRun {
  const at = host.now();
  const heading = copyright(at);
  const [command, ...options] = args;
  const stamp = `${dayOf(at, '-')}_${timeOf(at, '-')}${at.getUTCHours() < 12 ? 'AM' : 'PM'}`;
  const log = `${OPATCH_LOGS}/opatch${stamp}_1.log`;
  const home = `\nOracle Home       : ${ORACLE_CONFIG.HOME}\nCentral Inventory : ${CENTRAL_INVENTORY}\n   from           : ${INVENTORY_POINTER}\n`
    + `OPatch version    : ${OPATCH_VERSION}\nOUI version       : ${OUI_VERSION}\nLog file location : ${log}\n\n`;
  const logged = (run: PatchingRun): PatchingRun => {
    host.append(log, run.output);
    host.append(`${OPATCH_LOGS}/opatch_history.txt`, `\n\nDate & Time : ${bannerOf(at)}\nOracle Home : ${ORACLE_CONFIG.HOME}\nOPatch Ver. : ${OPATCH_VERSION}\n`
      + `Command     : ${args.join(' ')} -invPtrLoc ${INVENTORY_POINTER} \nLog File    : ${log}\n`);
    return run;
  };
  const session = (text: string, exitCode: number): PatchingRun => logged(failed(`${heading}\n${home}${text}\n`, exitCode));
  const badArguments = (text: string): PatchingRun => failed(`${heading}\n${text}\n\nPlease check the arguments and try again.\n`, EXIT.arguments);

  if (command === undefined) return failed(`Syntax Error... No command specified.\n${heading}\n${help.opatch}`, EXIT.syntax);
  if (command === '-help') return succeeded(`${heading}\n\n${help.opatch}\n`);
  if (!COMMANDS.includes(command)) {
    return failed(`Syntax Error... Unrecognized Command or Option (${command}): 1st argument must be one of the following:\n`
      + `${[...COMMANDS, '-help', '-help -fmw'].map((name) => `   ${name}\n`).join('')}\n${heading}\nPlease use the option 'opatch  -help' to get correct syntax\n`, EXIT.syntax);
  }
  const unknownOption = (known: readonly string[]): string | undefined => options.find((option) => option.startsWith('-') && !known.includes(option));
  const refuseOption = (option: string): PatchingRun => failed(`${heading}\nSyntax Error... Unrecognized Command or Option: failed to parse arguments "unknown option '${option}'"\n`
    + `Please use the option 'opatch ${command} -help' to get correct syntax\n`, EXIT.syntax);

  switch (command) {
    case 'version':
      return succeeded(`OPatch Version: ${OPATCH_VERSION}\n`);
    case 'lspatches': {
      const unknown = unknownOption(['-id']);
      if (unknown !== undefined) return refuseOption(unknown);
      const id = optionValue(options, '-id');
      if (id === undefined) return logged(succeeded(patchList()));
      const patch = INSTALLED_PATCHES.find((installed) => String(installed.id) === id);
      if (patch === undefined) return logged(failed(`\nInventory check failed: Patch ID ${id} is NOT registered in Oracle Home "${ORACLE_CONFIG.HOME}" inventory.\n`, EXIT.unregistered));
      return logged(succeeded(`patch_id:${patch.id}\nunique_patch_id:${patch.uniqueId}\ndate_of_patch:${patch.createdOn}\napplied_date:${patch.registered}\npatch_description:${patch.description}\n`
        + `${patch.traits.join('\n')}\n${patch.bugsFixed.map(([bug, title]) => `bug:${bug}, ${title}\n`).join('')}\n`));
    }
    case 'lsinventory':
    case 'lsinv': {
      const unknown = unknownOption([]);
      if (unknown !== undefined) return refuseOption(unknown);
      const inventory = inventoryText(host);
      const copy = `${OPATCH_LOGS}/lsinv/lsinventory${stamp}.txt`;
      host.append(copy, inventory);
      return logged(succeeded(`${heading}\n${home}Lsinventory Output file location : ${copy}\n\n${inventory}`));
    }
    case 'apply': {
      const place = options.find((option) => !option.startsWith('-'));
      return badArguments(place === undefined
        ? "\nZOP-51: The patch location is not valid for apply, because it doesn't have correct metadata, or it points to a patch directory. \nArgument(s) Error... Patch location is not valid for apply"
        : '\nZOP-50: The patch location is not valid because it may not exist (or) current user has no permission to access it. Please check the same.\nArgument(s) Error... Patch Location not valid');
    }
    case 'rollback': {
      const id = optionValue(options, '-id');
      if (id === undefined) return failed(`${heading}\nSyntax Error... Please provide valid Patch ID for rollback using 'id' option.\nPlease use the option 'opatch rollback -help' to get correct syntax\n`, EXIT.syntax);
      if (INSTALLED_PATCHES.some((installed) => String(installed.id) === id)) return session(`This simulated Oracle Home cannot roll back patch ${id}: its files are the ones the home was built with.`, EXIT.session);
      return badArguments("Argument(s) Error... Patch not present in the Oracle Home, Rollback cannot proceed\nIf the patch was applied using -no_inventory option, use -ph option\n"
        + "to specify the patch shiphome location. Use 'opatch rollback -help'\nto get more information.");
    }
    case 'compare':
      return badArguments("Argument(s) Error... 'opatch compare' must be followed by two xml files generated by 'lsinv -xml' command.");
    case 'napply':
      return session(`Verifying environment and performing prerequisite checks...\nUtilSession failed: NApply was not able to get the list of patches to apply.\nLog file location: ${log}`, EXIT.session);
    case 'nrollback':
      return session(`UtilSession failed: You need to specify a list of patch ID separated by commas.  For example: -id 1,2,3,4\nLog file location: ${log}`, EXIT.session);
    case 'prereq':
      return session("PrereqSession failed: \nPlease specify the prereq to be executed. Please refer 'opatch prereq -help' for details.", EXIT.prereq);
    case 'query':
      return session(`Failed to load the patch object.  Possible causes are:\n  The specified path is not an interim Patch shiphome\n  Meta-data files are missing from the patch area\n`
        + `  Patch location = ${ORACLE_CONFIG.HOME}\n  Details = Input metadata files are missing.\n\nPatch Location "${ORACLE_CONFIG.HOME}" doesn't point to a valid patch area.`, EXIT.area);
    default:
      return session(`UtilSession failed: Unknown option on Oracle Home "${ORACLE_CONFIG.HOME}"`, EXIT.session);
  }
}
