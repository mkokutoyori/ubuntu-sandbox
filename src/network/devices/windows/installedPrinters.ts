export interface InstalledPrinter {
  readonly name: string;
  readonly driverName: string;
  readonly portName: string;
  readonly shareName: string;
}

export const DEFAULT_PRINTER = 'Microsoft Print to PDF';

export const INBOX_PRINTERS: readonly InstalledPrinter[] = [
  { name: 'Microsoft XPS Document Writer', driverName: 'Microsoft XPS Document Writer v4', portName: 'PORTPROMPT:', shareName: '' },
  { name: DEFAULT_PRINTER, driverName: 'Microsoft Print To PDF', portName: 'PORTPROMPT:', shareName: '' },
];
