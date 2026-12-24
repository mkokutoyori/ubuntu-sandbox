/**
 * listener.log et entrees du meme instant : la derniere ligne ecrite est celle du dernier evenement. Le journal triait connexions, commandes et pings par famille quand l'heure est
 * la meme (une horloge de laboratoire ne bouge pas entre deux commandes), et l'ajout en fin de fichier ecrivait alors « * ping * 0 » a la place de la connexion.
 * Discrimination : 1 des 2 cas tombe avec les sources d'avant ; le TEMOIN (les pings sont notes) passe des deux cotes.
 */
import { describe, it, expect } from 'vitest';
import { ListenerControl } from '@/database/oracle/listener/ListenerControl';
import { resetAllOracleInstances, getOracleDatabase } from '@/terminal/commands/database';
import { LinuxServer } from '@/network/devices/LinuxServer';

function listener(): ListenerControl {
  resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'ORA');
  const running = getOracleDatabase(server.id).instance.listenerNamed('LISTENER');
  if (!(running instanceof ListenerControl)) throw new Error('no listener');
  const frozen = new Date('2026-12-28T08:05:00Z');
  Object.defineProperty(running, 'now', { value: () => frozen });
  return running;
}

describe('the listener journal', () => {
  it('keeps the order of the events of one instant', () => {
    const running = listener();
    running.recordCommand('services', 0, 'ora');
    running.recordPing();
    running.recordCommand('status', 0, 'ora');
    const [last] = running.logEntries().slice(-1);
    expect(last.messages.join('')).toContain('* status * 0');
  });

  it('WITNESS: a ping is written', () => {
    const running = listener();
    running.recordPing();
    expect(running.logEntries().slice(-1)[0].messages[0]).toContain('* ping * 0');
  });
});
