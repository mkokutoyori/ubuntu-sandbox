import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { Localed } from '../../localed/Localed';
import { runLocalectl } from '../../localed/LocalectlTool';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

export const INSTALLED_LOCALES = ['C', 'C.UTF-8', 'POSIX', 'en_US.UTF-8'];

const KEYMAPS = ['us', 'uk', 'fr', 'fr-latin1', 'de', 'de-latin1', 'es', 'it', 'be-latin1'];

export function localedOf({ executor }: LinuxCommandContext): Localed {
  const { identity } = executor;
  return new Localed({
    authorize: (action, interactive) => executor.askPolkit(action, interactive),
    installedLocales: INSTALLED_LOCALES,
    installedKeymaps: KEYMAPS,
    locale: () => identity.localeSettings(),
    setLocale: (settings) => {
      if (executor.rehearsesPolkit) return;
      identity.setLocaleSettings(settings);
      executor.projectIdentity();
    },
    keymap: () => identity.keymap,
    setKeymap: (name) => {
      if (executor.rehearsesPolkit) return;
      identity.setKeymap(name);
      executor.projectIdentity();
    },
    x11Keyboard: () => identity.x11Keyboard(),
    setX11Keyboard: (keyboard) => {
      if (executor.rehearsesPolkit) return;
      identity.setX11Keyboard(keyboard);
      executor.projectIdentity();
    },
    journal: (message) => {
      if (!executor.rehearsesPolkit) executor.logMgr.logDaemon('systemd-localed', message, executor.logMgr.allocatePid(), 'systemd-localed');
    },
  });
}

const outcome = (ctx: LinuxCommandContext, args: string[]) => runLocalectl(ctx.invokedAs ?? 'localectl', args, {
  daemon: localedOf(ctx),
  locales: INSTALLED_LOCALES.filter((locale) => locale.includes('.')),
  keymaps: KEYMAPS,
  status: () => ctx.executor.identity.toLocalectl(),
});

export const localectlCommand: LinuxCommand = {
  name: 'localectl',
  package: 'systemd',
  needsNetworkContext: true,
  ownsHelpOption: true,
  binaryPath: '/usr/bin/localectl',
  manSection: 1,
  usage: 'localectl [OPTIONS...] COMMAND ...',
  help: 'localectl - Control the system locale and keyboard layout settings',
  run: (ctx, args) => commandResultOf(outcome(ctx, args)).interleaved,
  runWithStatusSync: (ctx, args) => completeLinesResultOf(outcome(ctx, args)),
  rehearseForPolkit: outcome,
};
