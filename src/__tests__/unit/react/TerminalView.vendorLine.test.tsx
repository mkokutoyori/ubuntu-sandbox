/**
 * @vitest-environment jsdom
 */

import { describe, expect, test } from 'vitest';
import { render } from '@testing-library/react';
import { LineRenderer } from '@/components/terminal/TerminalView';
import type { OutputLine, TerminalTheme } from '@/terminal/sessions/TerminalSession';

const windowsTheme: TerminalTheme = {
  sessionType: 'windows',
  backgroundColor: '#000',
  textColor: '#fff',
  errorColor: '#f00',
  promptColor: '#fff',
  fontFamily: 'monospace',
  infoBarBg: '#222',
  infoBarText: '#fff',
  infoBarBorder: '#333',
};

const linuxTheme: TerminalTheme = { ...windowsTheme, sessionType: 'linux' };

describe('LineRenderer — host window keeps its own look', () => {
  test('a Windows or a CLI host interprets the ANSI a remote shell sends: coloured, no raw escape', () => {
    const line: OutputLine = {
      id: 1,
      text: '\x1b[01;34mDocuments\x1b[0m',
      type: 'normal',
    };
    for (const host of ['windows', 'cisco', 'huawei']) {
      const { container } = render(
        <LineRenderer line={line} theme={windowsTheme} sessionType={host} />,
      );
      const span = container.querySelector('span');
      expect(span?.style.color).toBe('rgb(114, 159, 207)');
      expect(span?.style.fontWeight).toBe('bold');
      // eslint-disable-next-line no-control-regex
      expect(/\x1b\[/.test(container.textContent ?? '')).toBe(false);
      expect(container.textContent).toBe('Documents');
    }
  });

  test('a Linux host still parses ANSI into coloured spans', () => {
    const line: OutputLine = {
      id: 2,
      text: '\x1b[01;34mDocuments\x1b[0m',
      type: 'normal',
    };
    const { container } = render(
      <LineRenderer line={line} theme={linuxTheme} sessionType="linux" />,
    );
    const spans = container.querySelectorAll('span');
    expect(spans.length).toBeGreaterThan(0);
    expect(container.textContent).toBe('Documents');
  });

  test('the underline systemctl gives its headings reaches the screen', () => {
    const { container } = render(
      <LineRenderer line={{ id: 2, text: '\x1b[0;4mUNIT\x1b[0m', type: 'normal' }} theme={linuxTheme} sessionType="linux" />,
    );
    expect(container.querySelector('span')?.style.textDecoration).toBe('underline');
  });

  test('bold brightens a colour whatever the order of the codes', () => {
    const { container } = render(
      <LineRenderer line={{ id: 3, text: '\x1b[40;31;01mdead\x1b[0m', type: 'normal' }} theme={linuxTheme} sessionType="linux" />,
    );
    expect(container.querySelector('span')?.style.color).toBe('rgb(239, 41, 41)');
  });
});
