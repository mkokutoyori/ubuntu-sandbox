import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { readManagerState } from '../../net/NetworkdStateFiles';
import { installedVersionIn } from '../../packages/PackageState';
import { activateBusUnit, NETWORK1 } from '../../systemd/BusActivation';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { resolveExactVerb, type SystemdVerb } from '../system/SystemdVerbs';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';
import { bringUpOrDown, deleteLinks, POLKIT_VERBS, reconfigureLinks, reloadNetwork, renewLinks } from './networkctl/NetworkctlActions';
import { readNetworkctlArguments } from './networkctl/NetworkctlArguments';
import { printDescription } from './networkctl/NetworkctlDescription';
import { say, type NetworkctlRun } from './networkctl/NetworkctlHost';
import { listAddressLabels, listLinks } from './networkctl/NetworkctlList';
import { listLldpNeighbors } from './networkctl/NetworkctlLldp';
import { printStatus } from './networkctl/NetworkctlStatus';

type VerbAction = (run: NetworkctlRun, operands: readonly string[]) => boolean;

interface NetworkctlVerb extends SystemdVerb {
  readonly act: VerbAction;
}

const describedOr = (action: VerbAction): VerbAction => (run, operands) => (run.settings.json === 'off' ? action : printDescription)(run, operands);

const VERBS: readonly NetworkctlVerb[] = [
  { name: 'list', maxArguments: null, isDefault: true, act: describedOr(listLinks) },
  { name: 'status', maxArguments: null, act: describedOr(printStatus) },
  { name: 'lldp', maxArguments: null, act: listLldpNeighbors },
  { name: 'label', minArguments: 1, maxArguments: 1, act: listAddressLabels },
  { name: 'delete', minArguments: 2, maxArguments: null, act: deleteLinks },
  { name: 'up', minArguments: 2, maxArguments: null, act: (run, operands) => bringUpOrDown(run, 'up', operands) },
  { name: 'down', minArguments: 2, maxArguments: null, act: (run, operands) => bringUpOrDown(run, 'down', operands) },
  { name: 'renew', minArguments: 2, maxArguments: null, act: (run, operands) => renewLinks(run, 'renew', operands) },
  { name: 'forcerenew', minArguments: 2, maxArguments: null, act: (run, operands) => renewLinks(run, 'forcerenew', operands) },
  { name: 'reconfigure', minArguments: 2, maxArguments: null, act: reconfigureLinks },
  { name: 'reload', minArguments: 1, maxArguments: 1, act: reloadNetwork },
];

const NETWORKD_MISSING = 'WARNING: systemd-networkd is not running, output will be incomplete.\n';

function execute(ctx: LinuxCommandContext, args: readonly string[]): ToolOutput {
  const out = outputOf();
  const { executor } = ctx;
  const palette = executor.systemdPalette(ctx.outputPiped);
  const invocation = readNetworkctlArguments(args, 'networkctl', palette);
  if (invocation.kind === 'print') emit(out, 'stdout', invocation.text);
  else if (invocation.kind === 'version') emit(out, 'stdout', `${systemdVersionText(installedVersionIn(executor.vfs, 'systemd'))}\n`);
  else if (invocation.kind === 'fail') {
    emit(out, 'stderr', `${invocation.message}\n`);
    out.exitCode = 1;
  } else {
    const networkdAbsence = activateBusUnit(executor, NETWORK1);
    ctx.net.publishNetworkdState();
    const onTerminal = ctx.outputPiped !== true && executor.terminalName() !== null;
    const run: NetworkctlRun = { ctx, settings: invocation.settings, palette, out, onTerminal, networkdAbsence };
    if (readManagerState(executor.vfs) === null) say(run, NETWORKD_MISSING);
    const resolution = resolveExactVerb(invocation.call, VERBS);
    const succeeded = 'error' in resolution ? say(run, resolution.error) : resolution.verb.act(run, invocation.call.slice(1));
    if (!succeeded) out.exitCode = 1;
  }
  return out;
}

export const networkctlCommand: LinuxCommand = {
  name: 'networkctl',
  package: 'systemd',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'networkctl [OPTIONS...] COMMAND',
  help: 'networkctl - Query the status of network links',
  rehearseForPolkit: (ctx, args) => (args.some((word) => POLKIT_VERBS.has(word)) ? execute(ctx, args) : undefined),
  run: (ctx, args) => commandResultOf(execute(ctx, args)).interleaved,
  runWithStatus: async (ctx, args) => completeLinesResultOf(execute(ctx, args)),
};
