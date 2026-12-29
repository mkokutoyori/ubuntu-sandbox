import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import {
  type TacacsServerAgentConfig, type TacacsPacket, type TacacsUser,
  type TacacsAuthenStatus, type TacacsAuthorStatus,
  type TacacsBody, type TacacsEncryptedBody, type TacacsHeader,
  createDefaultServerConfig, defaultUser,
  PORT_TACACS,
} from './types';
import { encryptBody, decryptBody } from './encryption';
import type { TcpStack } from '../tcp/TcpStack';
import { Logger } from '../core/Logger';

export interface TacacsServerHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
}

export class TacacsServerAgent {
  private config: TacacsServerAgentConfig = createDefaultServerConfig();
  private running = false;
  private listenerInstalled = false;

  constructor(
    private readonly host: TacacsServerHost,
    private readonly getBus: () => IEventBus,
    private readonly getTcpStack: () => TcpStack,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    if (this.config.enabled) this.installListener();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.listenerInstalled) {
      this.getTcpStack().closeListener(this.config.port);
      this.listenerInstalled = false;
    }
  }

  getConfig(): Readonly<TacacsServerAgentConfig> { return this.config; }
  setEnabled(on: boolean): void {
    this.config.enabled = on;
    if (!this.running) return;
    if (on) this.installListener();
    else if (this.listenerInstalled) {
      this.getTcpStack().closeListener(this.config.port);
      this.listenerInstalled = false;
    }
  }
  setSharedSecret(secret: string): void { this.config.sharedSecret = secret; }

  addUser(username: string, password: string, privLvl = 1, permittedCommands: string[] = []): void {
    const u = defaultUser(username, password, privLvl);
    for (const c of permittedCommands) u.permittedCommands.add(c);
    this.config.users.set(username, u);
  }

  permitService(username: string, service: string, attributes: readonly string[]): void {
    this.config.users.get(username)?.serviceAttributes.set(service, attributes);
  }

  removeUser(username: string): void { this.config.users.delete(username); }

  listUsers(): TacacsUser[] { return Array.from(this.config.users.values()); }

  getAccountingLog(): ReadonlyArray<{ user: string; cmd: string; flags: string[]; ts: number; args: string[]; port: string; remoteAddress: string }> {
    return this.config.acctLog.map((r) => ({ ...r, flags: r.flags.slice(), args: r.args.slice() }));
  }

  private installListener(): void {
    if (this.listenerInstalled) return;
    this.getTcpStack().listen(this.config.port, {
      onAccept: (socket) => {
        socket.onData((data) => {
          if (!this.config.enabled) { socket.close(); return; }
          const pkt = data as TacacsPacket | undefined;
          if (!pkt || pkt.type !== 'tacacs') { socket.close(); return; }
          const decryptedBody = this.decryptRequestBody(pkt);
          if (decryptedBody === null) {
            this.getBus().publish({
              topic: 'tacacs.session.error',
              payload: {
                deviceId: this.host.id, hostname: this.host.getHostname(),
                fromIp: socket.remoteIp, sessionId: pkt.header.sessionId,
                reason: 'bad-secret',
              },
            });
            Logger.info(this.host.id, 'tacacs:bad-secret',
              `${this.host.name}: rejecting session ${pkt.header.sessionId} from ${socket.remoteIp} — secret mismatch`);
            socket.close();
            return;
          }
          this.getBus().publish({
            topic: 'tacacs.packet.received',
            payload: {
              deviceId: this.host.id, hostname: this.host.getHostname(),
              fromIp: socket.remoteIp, sessionId: pkt.header.sessionId,
              bodyType: decryptedBody.type,
            },
          });
          const reply = this.computeReply({ type: 'tacacs', header: pkt.header, body: decryptedBody });
          if (reply) {
            const replyBody = reply.body as TacacsBody;
            const encryptedReplyBody: TacacsEncryptedBody = {
              type: 'tacacs-encrypted',
              cipherHex: encryptBody(JSON.stringify(replyBody), reply.header.sessionId, this.config.sharedSecret, reply.header.version, reply.header.seqNo),
              originalType: replyBody.type,
            };
            const encryptedReply: TacacsPacket = { type: 'tacacs', header: reply.header, body: encryptedReplyBody };
            this.getBus().publish({
              topic: 'tacacs.packet.sent',
              payload: {
                deviceId: this.host.id, hostname: this.host.getHostname(),
                destinationIp: socket.remoteIp,
                sessionId: reply.header.sessionId, bodyType: replyBody.type,
              },
            });
            socket.send(encryptedReply);
          }
          socket.close();
        });
      },
    });
    this.listenerInstalled = true;
  }

  private decryptRequestBody(pkt: TacacsPacket): TacacsBody | null {
    if (pkt.body.type !== 'tacacs-encrypted') return pkt.body;
    const json = decryptBody(pkt.body.cipherHex, pkt.header.sessionId, this.config.sharedSecret, pkt.header.version, pkt.header.seqNo);
    if (json === null) return null;
    try {
      const parsed = JSON.parse(json) as TacacsBody;
      if (!parsed || typeof parsed.type !== 'string' || !parsed.type.startsWith('tacacs-')) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private computeReply(request: TacacsPacket): TacacsPacket | null {
    if (request.body.type === 'tacacs-authen-start') {
      const username = request.body.user;
      const password = request.body.data;
      const user = this.config.users.get(username);
      const status: TacacsAuthenStatus = user && user.password === password ? 'pass' : 'fail';
      const body: TacacsBody = {
        type: 'tacacs-authen-reply',
        status, flags: 0,
        serverMsg: status === 'pass' ? 'OK' : 'Authentication failed', data: '',
      };
      Logger.info(this.host.id, 'tacacs:authen-reply',
        `${this.host.name}: ${username} → ${status}`);
      return this.wrap(request.header, 1, body);
    }
    if (request.body.type === 'tacacs-author-request') {
      const username = request.body.user;
      const cmd = this.extractCmd(request.body.args);
      const user = this.config.users.get(username);
      const service = request.body.args.map((arg) => /^service=(.*)$/i.exec(arg)?.[1]).find((name) => name !== undefined);
      const granted = service === undefined || service === 'shell' ? undefined : user?.serviceAttributes.get(service);
      let status: TacacsAuthorStatus;
      if (!user || (service !== undefined && service !== 'shell' && granted === undefined)) status = 'fail';
      else if (cmd === null || user.permittedCommands.size === 0 || user.permittedCommands.has(cmd)) status = 'pass-add';
      else status = 'fail';
      // Une autorisation d'EXEC (`service=shell` sans `cmd`) rapporte le
      // niveau de privilege du compte dans `priv-lvl`, comme le fait un
      // vrai serveur TACACS+ : c'est par cet attribut, et non par la
      // reponse d'authentification, qu'IOS ouvre une session au niveau
      // decide par le serveur.
      const args = granted !== undefined ? [...granted] : status === 'fail' || cmd !== null || !user
        ? [] : [`priv-lvl=${user.privLvl}`];
      const body: TacacsBody = {
        type: 'tacacs-author-reply',
        status, args,
        serverMsg: status === 'fail' ? (cmd === null ? 'Authorization failed' : 'Command denied') : '',
        data: '',
      };
      return this.wrap(request.header, 2, body);
    }
    if (request.body.type === 'tacacs-acct-request') {
      const cmd = this.extractCmd(request.body.args);
      this.config.acctLog.push({
        user: request.body.user, cmd: cmd ?? '',
        flags: request.body.flags.slice(), ts: simulationNowMs(),
        args: request.body.args.slice(), port: request.body.port, remoteAddress: request.body.remoteAddress,
      });
      const body: TacacsBody = {
        type: 'tacacs-acct-reply',
        status: 'success', serverMsg: '', data: '',
      };
      return this.wrap(request.header, 3, body);
    }
    return null;
  }

  private extractCmd(args: string[]): string | null {
    for (const a of args) {
      const m = /^cmd=(.*)$/i.exec(a);
      if (m) return m[1];
    }
    return null;
  }

  private wrap(requestHeader: TacacsHeader, type: number, body: TacacsBody): TacacsPacket {
    const header: TacacsHeader = {
      version: 0xc1, type, seqNo: requestHeader.seqNo + 1, flags: 0,
      sessionId: requestHeader.sessionId, length: 64,
    };
    return { type: 'tacacs', header, body };
  }
}

void PORT_TACACS;
