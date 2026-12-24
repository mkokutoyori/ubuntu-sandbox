import type { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const ENTER = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const ONLY_ADMINISTRATOR_IS_USER =
  'for u in alice bob carl dave; do sudo gpasswd -d $u sudo; done; echo user:Zz9pass-1 | sudo chpasswd';

export function polkitTerminal(pc: LinuxPC) {
  const session = new LinuxTerminalSession('t', pc);
  const send = async (fill: () => void): Promise<string[]> => {
    const before = session.lines.length;
    fill();
    session.handleKey(ENTER);
    await settle(200);
    return session.lines.slice(before).flatMap((line) => line.text.replace(/\x1b\[[\d;]*m/g, '').split('\n'));
  };
  return {
    session,
    type: async (line: string) => (await send(() => session.setInput(line))).slice(1),
    choose: (text: string) => send(() => session.setInputBuf(text)),
    password: (text: string) => send(() => session.setPasswordBuf(text)),
  };
}
