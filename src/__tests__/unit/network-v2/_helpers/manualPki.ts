import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, pemToCsr } from '@/network/pki/pem';
import { simulationNowMs } from '@/network/core/SystemClock';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import { run } from './ezvpnClientLab';

export async function paste(router: CiscoRouter, line: string, text: string, answer = 'yes'): Promise<string> {
  const shell = router.getShell() as unknown;
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(line, { mode: 'config', device: router }) : null;
  if (!plan) return 'NO-PLAN';
  const runner = new InteractionPlanRunner(plan, (command) => router.executeCommand(command));
  const typed = [...text.split('\n'), 'quit', answer];
  const printed: string[] = [];
  let progress = await runner.start();
  while (progress.pending !== undefined) {
    progress = await runner.provide(typed.shift() ?? '');
    printed.push(...progress.lines);
  }
  return printed.join('\n');
}

export async function manualEnroll(router: CiscoRouter, authority: CertificateAuthority, subject: string) {
  await run(router, ['crypto pki trustpoint TP', 'enrollment terminal', `subject-name ${subject}`, 'revocation-check none', 'exit']);
  const authenticated = await paste(router, 'crypto pki authenticate TP', certToPem(authority.rootCertificate));
  await router.executeCommand('enable');
  await router.executeCommand('configure terminal');
  const csrText = await router.executeCommand('crypto pki enroll TP');
  const request = pemToCsr(/-----BEGIN CERTIFICATE REQUEST-----[\s\S]*?-----END CERTIFICATE REQUEST-----/.exec(csrText)![0]);
  const issued = request ? authority.signRequest(request, { notBefore: simulationNowMs(), notAfter: simulationNowMs() + 86_400_000 }) : null;
  return { authenticated, csrText, issued };
}

