import type { MainExit } from '../systemd/RestartPolicy';

const STATUS_AFTER_SIGNAL: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  sshd: { SIGTERM: 0, SIGQUIT: 255 },
  atd: { SIGTERM: 0, SIGINT: 0 },
};

export function exitOfDaemon(program: string, exit: MainExit): MainExit {
  const status = exit.signal === undefined ? undefined : STATUS_AFTER_SIGNAL[program]?.[exit.signal];
  return status === undefined ? exit : { code: status };
}
