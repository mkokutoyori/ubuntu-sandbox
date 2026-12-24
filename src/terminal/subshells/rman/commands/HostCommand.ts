import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';

const WAIT_STATUS_UNIT = 256;

export class HostCommand implements IRmanCommand<string[]> {
  readonly name = 'HOST';

  execute(args: string[], { ctx, bus }: RmanCommandContext): Result<string[], RmanError> {
    const command = (args[0] ?? '').slice(1, -1).trim();
    if (command === '') {
      bus.emit({ type: 'HOST_SHELL_REQUESTED' });
      return ok([]);
    }
    if (ctx.runHostCommand === undefined) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_HOST));
    }
    const { output, exitCode } = ctx.runHostCommand(command);
    const printed = [...(output === '' ? [] : output.split('\n')), 'host command complete'];
    if (exitCode === 0) return ok(printed);
    return err({ ...rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06135, exitCode * WAIT_STATUS_UNIT)), preamble: printed });
  }
}
