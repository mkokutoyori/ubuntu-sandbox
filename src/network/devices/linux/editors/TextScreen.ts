import { codePointWidth } from './vim/VimCells';
import type { EditorScreen, ScreenRow } from './screen/EditorScreen';

const CONTROL = /\x1b\[(\d*)([A-Za-z])|[^]/gu;
const TAB_WIDTH = 8;

interface Row {
  text: string;
  standout: boolean;
}

export class TextScreen {
  private readonly rows: Row[] = [{ text: '', standout: false }];
  private origin = 0;
  private cursor = 0;
  private column = 0;
  private standout = false;

  constructor(private height: number, private width: number) {}

  resize(height: number, width: number): void {
    this.height = height;
    this.width = width;
  }

  write(text: string): void {
    for (const [token, amount, action] of text.matchAll(CONTROL)) {
      if (action !== undefined) this.control(action, amount);
      else this.put(token);
    }
  }

  get transcript(): string {
    const texts = this.rows.map((row) => row.text);
    while (texts.length > 0 && texts[texts.length - 1] === '') texts.pop();
    return texts.join('\n');
  }

  get screen(): EditorScreen {
    const from = Math.max(this.origin, this.rows.length - this.height);
    const shown = this.rows.slice(from, from + this.height);
    const rows: ScreenRow[] = shown.map(({ text, standout }) => ({
      text, spans: standout && text !== '' ? [{ from: 0, to: [...text].length, style: 'reverse' }] : [],
    }));
    while (rows.length < this.height) rows.push({ text: '', spans: [] });
    return { rows, cursor: { row: this.cursor - from, col: Math.min(this.column, this.width - 1) } };
  }

  private control(action: string, amount: string): void {
    const row = this.rows[this.cursor];
    if (action === 'K') row.text = [...row.text].slice(0, this.column).join('');
    else if (action === 'm') this.standout = amount === '7';
    else if (action === 'H') { this.cursor = this.origin; this.column = 0; }
    else if (action === 'J' && amount === '') this.rows.splice(this.cursor + 1);
    else if (action === 'J' && amount === '2') {
      this.origin = this.rows.length;
      this.rows.push({ text: '', standout: false });
      this.cursor = this.origin;
      this.column = 0;
    }
  }

  private put(ch: string): void {
    if (ch === '\n') {
      this.cursor++;
      this.column = 0;
      if (this.cursor === this.rows.length) this.rows.push({ text: '', standout: false });
      return;
    }
    if (ch === '\r') { this.column = 0; return; }
    if (ch === '\x07') return;
    if (ch === '\b') { this.column = Math.max(0, this.column - 1); return; }
    if (ch === '\t') { this.column += TAB_WIDTH - (this.column % TAB_WIDTH); return; }
    const row = this.rows[this.cursor];
    const cells = [...row.text.padEnd(this.column)];
    cells[this.column] = ch;
    row.text = cells.join('');
    row.standout = this.standout;
    if (codePointWidth(ch.codePointAt(0)!) > 0) this.column++;
  }
}
