import type { StreamRuling } from '../../../../session/StreamInspection';

export class LineRewriter {
  private held = '';

  get unfinished(): string { return this.held; }

  rewrite(text: string, turn: (line: string, complete: boolean) => string | StreamRuling): StreamRuling {
    let payload = '';
    for (const piece of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      const sent = this.held.length;
      const line = this.held + piece;
      const complete = line.endsWith('\n');
      this.held = complete ? '' : line;
      const turned = turn(line, complete);
      if (typeof turned !== 'string') return turned;
      payload += turned.slice(sent);
    }
    return { kind: 'pass', payload };
  }
}

export const withoutEnding = (line: string): string => line.replace(/\r?\n$/, '');
