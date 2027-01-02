import { withoutEnding } from './LineRewriter';

export interface MimeFinding { readonly encoding?: string; readonly filename?: string; readonly type?: string }

const PARAMETER = (name: string): RegExp => new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^\\s;]+))`, 'i');
const BOUNDARY = PARAMETER('boundary');
const FILENAME = PARAMETER('filename');
const NAME = PARAMETER('name');

const valueOf = (expression: RegExp, text: string): string | undefined => { const found = expression.exec(text); return found?.[1] ?? found?.[2]; };

export class MimeObserver {
  private field = '';
  private inHeader = true;
  private readonly boundaries: string[] = [];

  observe(line: string): MimeFinding | undefined {
    const text = withoutEnding(line);
    if (!this.inHeader) {
      if (this.boundaries.some((boundary) => text === `--${boundary}`)) this.inHeader = true;
      return undefined;
    }
    if (/^[ \t]/.test(text) && this.field !== '') { this.field += ` ${text.trim()}`; return undefined; }
    const finding = this.finished();
    this.field = text;
    if (text === '') this.inHeader = false;
    return finding;
  }

  private finished(): MimeFinding | undefined {
    const [, name, value] = /^([^:\s]+)\s*:\s*(.*)$/.exec(this.field) ?? [];
    switch (name?.toLowerCase()) {
      case 'content-transfer-encoding': return { encoding: value.trim() };
      case 'content-disposition': { const filename = valueOf(FILENAME, value); return filename === undefined ? undefined : { filename }; }
      case 'content-type': {
        const boundary = valueOf(BOUNDARY, value);
        if (boundary !== undefined) this.boundaries.push(boundary);
        const filename = valueOf(NAME, value);
        return { type: value.split(';')[0].trim(), ...(filename === undefined ? {} : { filename }) };
      }
      default: return undefined;
    }
  }
}
