import { it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
vi.setConfig?.({ testTimeout: 100000 });
it('x', async () => {
  const srv = new LinuxServer('linux-server', 'S', 0, 0); srv.powerOn?.();
  const s: any = new LinuxTerminalSession('t', srv as any);
  await s.init?.();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let seen = 0;
  const dump = () => { const l = s.lines ?? []; const out = l.slice(seen).map((x: any) => (x.segments ? x.segments.map((y: any) => y.text).join('') : x.text)); seen = l.length; return out.join('\n'); };
  let log = '';
  for (const c of readFileSync(process.env.CMDS!, 'utf8').split('\n').filter(Boolean)) {
    { const t = c.replace(/^<enter>$/, ''); s.setInput(t); s.setInputBuf(t); } s.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await wait(700);
    log += `>>> ${c}\n${dump()}\n`;
  }
  log += `PROMPT ${s.getPrompt?.()}\n`;
  writeFileSync(process.env.OUTF!, log);
});
