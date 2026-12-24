import {
  FORCE_RENEW_LINK, RECONFIGURE_LINK, RELOAD_NETWORK, RENEW_LINK,
} from '../../../polkit/PolkitPolicies';
import { polkitRefusal } from '../../../systemd/BusError';
import { linkNamed, say, type NetworkctlRun } from './NetworkctlHost';

const NETLINK_ANSWER = /^RTNETLINK answers: /;
const NOT_PERMITTED = 'Operation not permitted';
const ACCESS_ERRNO = 'Permission denied';
const NO_UNIT_ERRNO = 'No such file or directory';

export const POLKIT_VERBS: ReadonlySet<string> = new Set(['renew', 'forcerenew', 'reconfigure', 'reload']);

function resolveOrSay(run: NetworkctlRun, word: string): string | null {
  const link = linkNamed(run.ctx, word);
  if (link === null) say(run, `Failed to resolve interface "${word}": No such device`);
  return link;
}

function everyLink(run: NetworkctlRun, words: readonly string[]): string[] | null {
  const links = new Set<string>();
  for (const word of words) {
    const link = resolveOrSay(run, word);
    if (link === null) return null;
    links.add(link);
  }
  return [...links];
}

const mayAdministerNetwork = ({ ctx }: NetworkctlRun): boolean => ctx.executor.userMgr.currentUid === 0;

export function bringUpOrDown(run: NetworkctlRun, verb: 'up' | 'down', words: readonly string[]): boolean {
  const links = everyLink(run, words);
  if (links === null) return false;
  if (!mayAdministerNetwork(run)) return say(run, `Failed to bring ${verb} interface ${links[0]}: ${NOT_PERMITTED}`);
  for (const link of links) run.ctx.net.setInterfaceAdmin(link, verb === 'up');
  return true;
}

export function deleteLinks(run: NetworkctlRun, words: readonly string[]): boolean {
  const links = everyLink(run, words);
  if (links === null) return false;
  for (const link of links) {
    const answer = !mayAdministerNetwork(run) ? NOT_PERMITTED
      : run.ctx.net.netdevOf(link) === null ? 'Operation not supported'
        : (run.ctx.linkOps?.deleteLink(link) ?? '').replace(NETLINK_ANSWER, '');
    if (answer !== '') return say(run, `Failed to delete interface ${link}: ${answer}`);
  }
  run.ctx.net.publishNetworkdState();
  return true;
}

export function renewLinks(run: NetworkctlRun, verb: 'renew' | 'forcerenew', words: readonly string[]): boolean {
  const { ctx } = run;
  const [prefix, action] = verb === 'renew'
    ? ['Failed to renew dynamic configuration of interface', RENEW_LINK]
    : ['Failed to force renew dynamic configuration of interface', FORCE_RENEW_LINK];
  let succeeded = true;
  for (const word of words) {
    const link = resolveOrSay(run, word);
    if (link === null) return false;
    const plan = ctx.netConfig.networkFor(ctx.net, link);
    const refusal = run.networkdAbsence ?? (plan === null ? `Interface ${link} is not managed by systemd-networkd` : polkitRefusal(ctx.executor.askPolkit(action, true))?.message ?? null);
    if (refusal !== null) succeeded = say(run, `${prefix} ${word}: ${refusal}`);
    else if (verb === 'renew' && !ctx.executor.rehearsesPolkit && (plan?.dhcp === 'yes' || plan?.dhcp === 'ipv4')) ctx.net.getDhcpClient().requestLease(link, {});
  }
  return succeeded;
}

function managerRefusal(run: NetworkctlRun, action: string): string | null {
  if (run.networkdAbsence !== null) return NO_UNIT_ERRNO;
  return polkitRefusal(run.ctx.executor.askPolkit(action, true)) === null ? null : ACCESS_ERRNO;
}

export function reconfigureLinks(run: NetworkctlRun, words: readonly string[]): boolean {
  const { ctx } = run;
  const links = everyLink(run, words);
  if (links === null) return false;
  for (const link of links) {
    const refusal = managerRefusal(run, RECONFIGURE_LINK);
    if (refusal !== null) return say(run, `Failed to reconfigure network interface ${link}: ${refusal}`);
    if (!ctx.executor.rehearsesPolkit) ctx.netConfig.reconfigureInterface(ctx.net, link);
  }
  if (!ctx.executor.rehearsesPolkit) ctx.net.publishNetworkdState();
  return true;
}

export function reloadNetwork(run: NetworkctlRun): boolean {
  const { ctx } = run;
  const refusal = managerRefusal(run, RELOAD_NETWORK);
  if (refusal !== null) return say(run, `Failed to reload network settings: ${refusal}`);
  if (ctx.executor.rehearsesPolkit) return true;
  ctx.netConfig.applyNetdevs(ctx.linkOps, new Set(ctx.net.getPorts().keys()));
  const { governed } = ctx.netConfig.applyNetworkd(ctx.net);
  ctx.netConfig.applyNetplan(ctx.net, governed);
  ctx.net.publishNetworkdState();
  return true;
}
