import type { IShellBase } from '@/shell/IShellBase';

const REMOTE_CMD_PROMPT = /^(?:\S+@\S+ )?[A-Za-z]:\\[^<>|]*>$/;

export function shellSpacesItsPrompt(shell: IShellBase): boolean {
  return shell.kind === 'cmd' || (shell.kind === 'ssh-interactive-shell' && REMOTE_CMD_PROMPT.test(shell.getPrompt()));
}
