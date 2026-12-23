export interface FileSizeCeiling {
  readonly bytes: number;
  exceeded(): void;
}

export class FileSizeExceeded extends Error {
  constructor() {
    super('File size limit exceeded');
    this.name = 'FileSizeExceeded';
  }
}
