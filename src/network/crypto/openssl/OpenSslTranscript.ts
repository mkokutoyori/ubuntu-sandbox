import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, type OutputTarget } from './OpenSslIo';

export class Transcript {
  private output = '';
  private errors = '';
  private mixed = '';

  print(text: string): void {
    this.output += text;
    this.mixed += text;
  }

  say(text: string): void {
    if (text === '') return;
    const line = text.endsWith('\n') ? text : `${text}\n`;
    this.errors += line;
    this.mixed += line;
  }

  result(host: OpenSslHost, target: OutputTarget, exitCode = 0): OpenSslResult {
    const written = finishWith(host, target, this.output, this.errors, exitCode);
    const toFile = target.path !== undefined && target.path !== '-';
    return toFile || target.mode === 'binary' || this.errors === '' || this.output === '' ? written : { ...written, interleaved: this.mixed };
  }
}
