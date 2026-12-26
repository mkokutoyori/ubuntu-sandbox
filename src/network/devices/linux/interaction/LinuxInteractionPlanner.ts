/**
 * Linux command-owned interactive flows (IoC).
 *
 * Owns the interactive dialogue of sudo / su / passwd / adduser — the
 * password challenges, GECOS prompts and confirmations these commands run
 * on a real system. Previously this logic lived in the terminal layer
 * (LinuxFlowBuilder); it now belongs to the device layer, next to the
 * commands whose behaviour it describes. The terminal renders the plan
 * and feeds answers back, nothing more.
 *
 * Faithfulness notes preserved from the original:
 *  - `useradd` is NEVER interactive (it silently creates the account);
 *    `adduser` is the interactive Debian/Ubuntu front-end.
 *  - root running `sudo <cmd>` skips the password challenge (uid-0
 *    exemption) and recurses into the bare command's own flow.
 */

import { parseSuCommandLine, type SuRequest } from '../iam/SuCommandLine';
import type {
  CommandInteractionPlan,
  InteractionRuntime,
  InteractionStep,
} from '@/shell/interaction/CommandInteraction';
import { tokenize } from '../LinuxShellParser';
import { parseSudoCommandLine, type SudoInvocation } from '../iam/SudoCommandLine';
import { parseAdduserArgs } from '../iam/adduserOptions';
import { buildOpensslInteractionPlan } from './OpensslInteraction';
import { walletSteps } from './WalletInteraction';
import type { WalletHost } from '@/network/oracle-net/WalletTool';
import { ufwConfirmationSteps } from './UfwInteraction';
import { googleAuthenticatorSteps, type EnrolmentDialogue } from './GoogleAuthenticatorInteraction';
import { rsyncSteps, shadowToolSteps, sshAddSteps, type TerminalProgram } from './TerminalDialogueInteraction';
import { rmInteractionSteps, type RmDryRun } from './RmInteraction';
import { polkitSteps, type PolkitDevice } from './PolkitInteraction';
import { aptConfirmationSteps } from './AptInteraction';
import type { PamDialogue } from '../pam/PamDialogue';
import { PamReturn, pamStrError } from '../pam/PamReturnCode';

const MAX_SUDO_ATTEMPTS = 3;

/**
 * The device surface the planner needs. LinuxMachine satisfies this
 * structurally; tests may pass a mock.
 */
export interface SudoPasswordChallenge {
  readonly account: string;
  readonly prompt: string;
  readonly tries: number;
  readonly wrong: string;
}

export interface LinuxPlannerDevice extends PolkitDevice {
  canSudo(): boolean;
  checkPassword?(user: string, password: string): boolean;
  authenticateSudo?(user: string, password: string): boolean;
  sudoRemembers?(user: string): boolean;
  sudoChallengeFor?(words: readonly string[]): SudoPasswordChallenge | null;
  sudoChallengeAs?(user: string, words: readonly string[]): SudoPasswordChallenge | null;
  authenticateSudoAs?(user: string, account: string, password: string): boolean;
  abandonSudoAuthentication?(attempts: number, commandLine: string): void;
  beginPasswordChange?(target: string, invoker: PasswordInvoker): PamDialogue;
  setUserGecos?(
    user: string, fullName: string, room: string,
    workPhone: string, homePhone: string, other: string,
  ): void;
  userExists?(user: string): boolean;
  readTextFile?(path: string): string | null;
  ufwConfirmation?(args: string[]): string | null;
  aptConfirmation?(args: string[]): string | null;
  rmQuestions?(args: string[], answers: readonly string[]): RmDryRun | null;
  typeAheadOnTerminal?(lines: readonly string[]): void;
  beginOtpEnrolment?(args: readonly string[]): EnrolmentDialogue;
  sshAddOnTerminal?(args: readonly string[]): TerminalProgram | null;
  newgrpNeedsPassword?(args: readonly string[]): boolean;
  oracleWalletHost?(): WalletHost;
}

export interface PasswordInvoker {
  uid: number;
  name: string;
}

export interface LinuxPlanContext {
  currentUser: string;
  currentUid: number;
}

// ─── Step fragments ─────────────────────────────────────────────────

/** Execute a command through the session path and surface its output. */
function executeCommandStep(command: string): InteractionStep {
  return {
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      const result = await rt.exec(command);
      if (result) {
        if (result.includes('\x1b[2J') || result.includes('\x1b[H')) rt.clearScreen();
        else rt.output(result);
      }
    },
  };
}

/** Like executeCommandStep, but pipes the validated su password to su(1) on
 *  stdin so the command layer performs the real authentication. */
function suExecuteStep(command: string): InteractionStep {
  return {
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      const pwd = (rt.values.get('su_password') ?? '').replace(/'/g, "'\\''");
      const result = await rt.exec(`printf '%s\\n' '${pwd}' | ${command}`);
      if (result) {
        if (result.includes('\x1b[2J') || result.includes('\x1b[H')) rt.clearScreen();
        else rt.output(result);
      }
    },
  };
}

function sudoPasswordStep(device: LinuxPlannerDevice, challenge: SudoPasswordChallenge, commandLine: string, invoker: string | null = null): InteractionStep {
  let attempts = 0;
  return {
    kind: 'password',
    prompt: challenge.prompt.trimEnd(),
    storeAs: 'sudo_password',
    validate: (pwd) => {
      const valid = (invoker === null ? device.authenticateSudo?.(challenge.account, pwd) : device.authenticateSudoAs?.(invoker, challenge.account, pwd)) ?? false;
      if (valid) return { valid };
      attempts += 1;
      const exhausted = attempts >= challenge.tries;
      if (exhausted) device.abandonSudoAuthentication?.(attempts, commandLine);
      return {
        valid,
        errorMessage: exhausted ? `sudo: ${attempts} incorrect password attempt${attempts === 1 ? '' : 's'}` : challenge.wrong,
        maxRetries: challenge.tries - 1,
      };
    },
  };
}

function suPasswordStep(typed: (password: string) => void = () => undefined): InteractionStep {
  return {
    kind: 'password',
    prompt: 'Password:',
    storeAs: 'su_password',
    validate: (password) => {
      typed(password);
      return { valid: true };
    },
  };
}

let passwordChangeCounter = 0;

function passwordChangeSteps(device: LinuxPlannerDevice, target: string, invoker: PasswordInvoker): InteractionStep[] {
  const ask = `password-change-${passwordChangeCounter++}`;
  const done = `${ask}-done`;
  let dialogue: PamDialogue | null = null;
  const current = (): PamDialogue => {
    dialogue ??= device.beginPasswordChange!(target, invoker);
    return dialogue;
  };
  const pending = (): string[] => current().takeNotices();
  return [
    { kind: 'output', get lines(): string[] { return pending(); } },
    { kind: 'label', name: ask },
    { kind: 'branch', to: () => (current().finished ? done : null) },
    {
      kind: 'password',
      get prompt(): string { return current().prompt; },
      validate: (answer) => {
        current().answer(answer);
        return { valid: true };
      },
    },
    { kind: 'output', get lines(): string[] { return pending(); } },
    { kind: 'branch', to: () => ask },
    { kind: 'label', name: done },
    {
      kind: 'output',
      get lines(): string[] {
        const code = current().code;
        return [
          ...pending(),
          ...(code === PamReturn.SUCCESS
            ? ['passwd: password updated successfully']
            : [`passwd: ${pamStrError(code)}`, 'passwd: password unchanged']),
        ];
      },
    },
  ];
}

function gecosSteps(device: LinuxPlannerDevice, targetUser: string): InteractionStep[] {
  return [
    {
      kind: 'output',
      lines: [
        `Changing the user information for ${targetUser}`,
        'Enter the new value, or press ENTER for the default',
      ],
    },
    { kind: 'text', prompt: '\tFull Name []: ', allowEmpty: true, storeAs: 'gecos_fullName' },
    { kind: 'text', prompt: '\tRoom Number []: ', allowEmpty: true, storeAs: 'gecos_room' },
    { kind: 'text', prompt: '\tWork Phone []: ', allowEmpty: true, storeAs: 'gecos_workPhone' },
    { kind: 'text', prompt: '\tHome Phone []: ', allowEmpty: true, storeAs: 'gecos_homePhone' },
    { kind: 'text', prompt: '\tOther []: ', allowEmpty: true, storeAs: 'gecos_other' },
    {
      kind: 'confirmation',
      prompt: 'Is the information correct? [Y/n] ',
      defaultAnswer: 'yes',
      storeAs: 'gecos_confirmed',
      validate: (val) => {
        const answer = val.trim().toLowerCase();
        if (answer === 'n' || answer === 'no') {
          return { valid: false, errorMessage: 'Aborted.', maxRetries: 0 };
        }
        return { valid: true };
      },
    },
    {
      kind: 'run',
      run: async (rt) => {
        device.setUserGecos?.(
          targetUser,
          rt.values.get('gecos_fullName') ?? '',
          rt.values.get('gecos_room') ?? '',
          rt.values.get('gecos_workPhone') ?? '',
          rt.values.get('gecos_homePhone') ?? '',
          rt.values.get('gecos_other') ?? '',
        );
      },
    },
  ];
}

/** Password capture + GECOS tail shared by the adduser overloads. */
function userCreationTail(
  device: LinuxPlannerDevice,
  targetUser: string,
  withPassword: boolean,
  withGecos: boolean,
  invoker: PasswordInvoker,
): InteractionStep[] {
  const passwordSteps: InteractionStep[] = withPassword ? passwordChangeSteps(device, targetUser, invoker) : [];
  const chfnSteps = withGecos ? gecosSteps(device, targetUser) : [];
  return [...passwordSteps, ...chfnSteps];
}

// ─── Per-command planners ───────────────────────────────────────────

const PLANNER_COLUMNS = 80;

const PASSWORD_ASKING_MODES: ReadonlySet<SudoInvocation['mode']> = new Set(['run', 'validate', 'list', 'check']);

function sudoInvocationOf(words: readonly string[]): SudoInvocation | null {
  const parsed = parseSudoCommandLine(words, PLANNER_COLUMNS);
  return parsed.ok ? parsed.invocation : null;
}

function sudoAsksForPassword(invocation: SudoInvocation | null): boolean {
  if (invocation === null) return false;
  if (!PASSWORD_ASKING_MODES.has(invocation.mode)) return false;
  return !invocation.flags.has('implied-shell') && !invocation.flags.has('non-interactive') && !invocation.settings.stdinPassword;
}

function challengeOf(
  device: LinuxPlannerDevice, words: readonly string[], invocation: SudoInvocation, currentUser: string,
): SudoPasswordChallenge | null {
  if (device.sudoChallengeFor !== undefined) return device.sudoChallengeFor(words);
  if (!invocation.settings.ignoreTicket && device.sudoRemembers?.(currentUser) === true) return null;
  return { account: currentUser, prompt: `[sudo] password for ${currentUser}: `, tries: MAX_SUDO_ATTEMPTS, wrong: 'Sorry, try again.' };
}

function sudoPlan(
  device: LinuxPlannerDevice,
  fullCommand: string,
  currentUser: string,
): CommandInteractionPlan | null {
  const words = tokenize(fullCommand).slice(1);
  if (device.sudoChallengeFor === undefined && !device.canSudo()) return null;
  const invocation = sudoInvocationOf(words);
  if (invocation === null || !sudoAsksForPassword(invocation)) return null;

  const challenge = challengeOf(device, words, invocation, currentUser);
  const asked = challenge === null ? [] : [sudoPasswordStep(device, challenge, fullCommand)];
  if (invocation.mode !== 'run' || invocation.settings.runasUser !== null || invocation.flags.has('shell')) {
    return { steps: [...asked, executeCommandStep(fullCommand)] };
  }
  const subParts = invocation.command;
  const subCmd = subParts[0];

  // sudo passwd with flags (e.g. -l, -u, -S) → authenticate, run as-is.
  if (subCmd === 'passwd' && subParts.length >= 2 && subParts[1].startsWith('-')) {
    return { steps: [...asked, executeCommandStep(fullCommand)] };
  }

  if (subCmd === 'passwd' && subParts.length === 1) {
    return { steps: [...asked, ...passwordChangeSteps(device, 'root', { uid: 0, name: currentUser })] };
  }

  // sudo passwd <user> — change another user's password.
  if (subCmd === 'passwd' && subParts.length >= 2 && !subParts[1].startsWith('-')) {
    const targetUser = subParts[subParts.length - 1];
    return {
      steps: [
        ...asked,
        ...passwordChangeSteps(device, targetUser, { uid: 0, name: currentUser }),
      ],
    };
  }

  // sudo adduser <user>
  if (subCmd === 'adduser') {
    const req = parseAdduserArgs(subParts.slice(1));
    const interactive = req.mode === 'create-user'
      && !!req.name
      && !req.system
      && !(device.userExists?.(req.name) ?? false);

    if (!interactive) {
      return { steps: [...asked, executeCommandStep(fullCommand)] };
    }

    const withPassword = !req.disabledPassword && !req.disabledLogin;
    const withGecos = req.gecos === undefined;
    return {
      steps: [
        ...asked,
        executeCommandStep(fullCommand),
        ...userCreationTail(device, req.name!, withPassword, withGecos, { uid: 0, name: currentUser }),
      ],
    };
  }

  if (subCmd === 'ufw') {
    const confirmation = ufwConfirmationSteps(fullCommand, tokenize(fullCommand), device);
    if (confirmation !== null) return { steps: [...asked, ...confirmation] };
  }

  if (subCmd === 'apt' || subCmd === 'apt-get') {
    const confirmation = aptConfirmationSteps(fullCommand, tokenize(fullCommand), subCmd, device);
    if (confirmation !== null) return { steps: [...asked, ...confirmation] };
  }

  const accountDialogue = shadowToolSteps(fullCommand, subParts, true, device);
  if (accountDialogue !== null) return { steps: [...asked, ...accountDialogue] };

  // Generic sudo <command> (includes sudo useradd — non-interactive body).
  return { steps: [...asked, executeCommandStep(fullCommand)] };
}

const RUN_SU = 'run-su';

function sudoAtTheKeyboardOfSu(device: LinuxPlannerDevice, request: SuRequest): SudoPasswordChallenge | null {
  const words = request.command === null ? [] : tokenize(request.command);
  if (words[0] !== 'sudo' || sudoInvocationOf(words.slice(1))?.settings.stdinPassword !== true) return null;
  return device.sudoChallengeAs?.(request.targetUser, words.slice(1)) ?? null;
}

function suPlan(device: LinuxPlannerDevice, commandLine: string): CommandInteractionPlan | null {
  const parsed = parseSuCommandLine('su', tokenize(commandLine).slice(1));
  if (parsed.kind !== 'request') return null;
  const { request } = parsed;
  const challenge = sudoAtTheKeyboardOfSu(device, request);
  if (challenge === null) return { steps: [suPasswordStep(), suExecuteStep(commandLine)] };
  let password = '';
  return {
    steps: [
      suPasswordStep((typed) => { password = typed; }),
      { kind: 'branch', to: () => (device.checkPassword?.(request.targetUser, password) === true ? null : RUN_SU) },
      sudoPasswordStep(device, challenge, request.command!, request.targetUser),
      { kind: 'label', name: RUN_SU },
      suExecuteStep(commandLine),
    ],
  };
}

function passwdPlan(
  device: LinuxPlannerDevice,
  parts: string[],
  invoker: PasswordInvoker,
): CommandInteractionPlan | null {
  if (parts.length === 1) {
    return { steps: passwordChangeSteps(device, invoker.name, invoker) };
  }

  if (parts.length >= 2 && !parts[1].startsWith('-') && invoker.uid === 0) {
    return { steps: passwordChangeSteps(device, parts[parts.length - 1], invoker) };
  }

  return null;
}

function rootAdduserPlan(
  device: LinuxPlannerDevice,
  fullCommand: string,
  currentUser: string,
): CommandInteractionPlan | null {
  const req = parseAdduserArgs(tokenize(fullCommand).slice(1));
  if (req.mode !== 'create-user' || !req.name || req.system) return null;
  if (device.userExists?.(req.name) ?? false) return null;

  const withPassword = !req.disabledPassword && !req.disabledLogin;
  const withGecos = req.gecos === undefined;
  if (!withPassword && !withGecos) return null;

  return {
    steps: [
      executeCommandStep(fullCommand),
      ...userCreationTail(device, req.name, withPassword, withGecos, { uid: 0, name: currentUser }),
    ],
  };
}

function commandsOfLine(line: string): string[][] {
  const unquoted = line.replace(/'[^']*'|"[^"]*"/g, "''");
  return unquoted.split(/\|\||&&|[|;&]/).map((segment) => segment.trim().split(/\s+/));
}

function polkitPlan(device: LinuxPlannerDevice, commandLine: string): CommandInteractionPlan | null {
  const challenge = device.polkitChallengeFor?.(commandsOfLine(commandLine)) ?? null;
  return challenge === null ? null : { steps: [...polkitSteps(device, challenge), executeCommandStep(commandLine)] };
}

function pipelinedSudoPlan(
  device: LinuxPlannerDevice,
  fullCommand: string,
  currentUser: string,
): CommandInteractionPlan | null {
  if (device.sudoChallengeFor === undefined && !device.canSudo()) return null;
  const challenges = commandsOfLine(fullCommand).map((words) => {
    const invocation = words[0] === 'sudo' ? sudoInvocationOf(words.slice(1)) : null;
    return invocation !== null && sudoAsksForPassword(invocation) ? challengeOf(device, words.slice(1), invocation, currentUser) : null;
  });
  const challenge = challenges.find((candidate) => candidate !== null) ?? null;
  if (challenge === null) return null;
  return { steps: [sudoPasswordStep(device, challenge, fullCommand), executeCommandStep(fullCommand)] };
}

// ─── Entry point ────────────────────────────────────────────────────

export function buildLinuxInteractionPlan(
  command: string,
  ctx: LinuxPlanContext,
  device: LinuxPlannerDevice,
): CommandInteractionPlan | null {
  const trimmed = command.trim();
  const parts = trimmed.split(/\s+/);
  const isRoot = ctx.currentUid === 0;

  // Root running `sudo <cmd>`: real sudo exempts uid 0 from the password
  // challenge; strip the prefix and recurse so the bare command's flow
  // fires. Skipped for `sudo -u <user>` (identity swap handled elsewhere).
  if (parts[0] === 'sudo' && isRoot) {
    const invocation = sudoInvocationOf(parts.slice(1));
    if (invocation === null || invocation.mode !== 'run' || invocation.settings.runasUser !== null) return null;
    const rest = invocation.command.join(' ');
    if (!rest) return null;
    return buildLinuxInteractionPlan(rest, ctx, device);
  }

  if (parts[0] === 'sudo' && !isRoot) {
    return sudoPlan(device, trimmed, ctx.currentUser);
  }

  if (parts[0] !== 'sudo' && !isRoot) {
    const piped = pipelinedSudoPlan(device, trimmed, ctx.currentUser);
    if (piped) return piped;
    const asked = polkitPlan(device, trimmed);
    if (asked) return asked;
  }

  if (parts[0] === 'su' && !isRoot) {
    return suPlan(device, trimmed);
  }

  if (parts[0] === 'passwd') {
    return passwdPlan(device, parts, { uid: ctx.currentUid, name: ctx.currentUser });
  }

  if (parts[0] === 'adduser' && parts.length >= 2 && isRoot) {
    return rootAdduserPlan(device, trimmed, ctx.currentUser);
  }

  if (parts[0] === 'orapki' || parts[0] === 'mkstore') {
    const steps = walletSteps(trimmed, tokenize(trimmed), device.oracleWalletHost?.() ?? null);
    return steps === null ? null : { steps };
  }

  if (parts[0] === 'openssl') {
    return buildOpensslInteractionPlan(trimmed, device);
  }

  if (parts[0] === 'ufw' && isRoot) {
    const confirmation = ufwConfirmationSteps(trimmed, tokenize(trimmed), device);
    return confirmation === null ? null : { steps: confirmation };
  }

  if ((parts[0] === 'apt' || parts[0] === 'apt-get') && isRoot) {
    const confirmation = aptConfirmationSteps(trimmed, tokenize(trimmed), parts[0], device);
    return confirmation === null ? null : { steps: confirmation };
  }

  if (parts[0] === 'google-authenticator') {
    const steps = googleAuthenticatorSteps(trimmed, tokenize(trimmed), device);
    return steps === null ? null : { steps };
  }

  if (parts[0] === 'rsync') {
    const steps = rsyncSteps(trimmed, tokenize(trimmed), device);
    return steps === null ? null : { steps };
  }

  if (parts[0] === 'ssh-add') {
    const steps = sshAddSteps(trimmed, tokenize(trimmed), device);
    return steps === null ? null : { steps };
  }

  const accountTool = shadowToolSteps(trimmed, tokenize(trimmed), isRoot, device);
  if (accountTool !== null) return { steps: accountTool };

  if (parts[0] === 'newgrp' && !isRoot && device.newgrpNeedsPassword?.(tokenize(trimmed).slice(1)) === true) {
    return { steps: [suPasswordStep(), suExecuteStep(trimmed)] };
  }

  if (parts[0] === 'rm') {
    const steps = rmInteractionSteps(trimmed, tokenize(trimmed), device);
    return steps === null ? null : { steps };
  }

  // `useradd` is intentionally absent — non-interactive on real systems.
  return null;
}
