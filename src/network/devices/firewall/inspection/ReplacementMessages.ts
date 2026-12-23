import type { UtmVerdict } from './ContentInspector';

export interface ReplacementPage {
  readonly status: number;
  readonly reason: string;
  readonly html: string;
}

function page(title: string, heading: string, lines: readonly string[]): string {
  return `<html><head><title>${title}</title></head><body><h1>${heading}</h1>${lines.map((line) => `<p>${line}</p>`).join('')}</body></html>`;
}

export function replacementPageFor(verdict: UtmVerdict): ReplacementPage {
  if (verdict.kind === 'virus') {
    return {
      status: 403, reason: 'Forbidden',
      html: page('High Security Alert', 'High Security Alert', [
        `You are not permitted to download the file because it is infected with the virus "${verdict.detail}".`,
      ]),
    };
  }
  if (verdict.kind === 'file-type-blocked') {
    return {
      status: 403, reason: 'Forbidden',
      html: page('File Blocked', 'File Blocked', ['The file type is not permitted by the file filter.']),
    };
  }
  if (verdict.proceedLink !== undefined) {
    return {
      status: 403, reason: 'Forbidden',
      html: page('Web Filter Block Override', 'Web Page Blocked', [
        'You have tried to access a web page which is in violation of your Internet usage policy.',
        `Category: ${verdict.categoryLabel ?? ''}`,
        `URL: ${verdict.url ?? verdict.host ?? ''}`,
        `<a href="${verdict.proceedLink}">Proceed</a>`,
      ]),
    };
  }
  return {
    status: 403, reason: 'Forbidden',
    html: page('Web Page Blocked', 'Web Page Blocked', [
      'You have tried to access a web page that is in violation of your Internet usage policy.',
      ...(verdict.url ? [`URL: ${verdict.url}`] : []),
      ...(verdict.categoryLabel ? [`Category: ${verdict.categoryLabel}`] : []),
    ]),
  };
}

export function renderReplacementPage(page: ReplacementPage): string {
  return `HTTP/1.1 ${page.status} ${page.reason}\r\nContent-Type: text/html\r\nContent-Length: ${page.html.length}\r\nConnection: close\r\n\r\n${page.html}`;
}
