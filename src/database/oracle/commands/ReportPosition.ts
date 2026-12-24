export interface PagePosition {
  readonly line: number;
  readonly page: number;
}

const LINES_OF_A_FEEDBACK = 3;
const LINES_OF_AN_UNPAGED_EMPTY_REPORT = 2;

export class ReportPosition {
  private current: PagePosition;

  constructor(pagesize: number) {
    this.current = { line: pagesize, page: 0 };
  }

  get line(): number {
    return this.current.line;
  }

  get page(): number {
    return this.current.page;
  }

  reached(position: PagePosition): void {
    this.current = position;
  }

  emptyReport(pagesize: number, feedback: boolean): void {
    const printed = feedback ? LINES_OF_A_FEEDBACK : 1;
    const unpaged = feedback ? LINES_OF_AN_UNPAGED_EMPTY_REPORT : 0;
    this.current = { line: pagesize === 0 ? unpaged : pagesize + printed, page: 0 };
  }

  feedbackPrinted(lines = LINES_OF_A_FEEDBACK): void {
    this.current = { ...this.current, line: this.current.line + lines };
  }

  resized(from: number, to: number): void {
    this.current = { ...this.current, line: this.current.line + to - from };
  }
}
