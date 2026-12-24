import { readAptConfiguration } from './AptConfiguration';
import type { PackageHost } from './PackageInstaller';

export type AptHookPoint =
  | 'APT::Update::Pre-Invoke' | 'APT::Update::Post-Invoke' | 'APT::Update::Post-Invoke-Success'
  | 'DPkg::Pre-Invoke' | 'DPkg::Post-Invoke';

export interface AptHookRun {
  readonly output: string;
  readonly refusal: string | null;
}

export function runAptHooks(host: PackageHost, point: AptHookPoint): AptHookRun {
  let output = '';
  for (const command of readAptConfiguration(host.vfs).valueList(point)) {
    const run = host.runMaintainerScript(command);
    output += run.output;
    if (run.status !== 0) {
      return { output, refusal: `E: Problem executing scripts ${point} '${command}'\nE: Sub-process returned an error code` };
    }
  }
  return { output, refusal: null };
}
