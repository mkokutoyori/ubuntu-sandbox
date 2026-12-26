import { SET_SELF_LINGER, SET_USER_LINGER } from '../../../polkit/PolkitPolicies';
import { logindSeats, logindUsers, type LogindSession, type LogindUser } from '../../../logind/LogindModel';
import { managerProperties, seatProperties, sessionProperties, userProperties, type LoginProperty, type LoginPropertyValue } from '../../../logind/LogindProperties';
import type { LoginctlHost } from '../../../logind/LoginctlTool';
import { ACCESS_DENIED_ERROR, busError, polkitRefusal, type BusError } from '../../BusError';
import { busLabel } from '../BusLabel';
import type { BusAnswer, BusCaller, BusInterface, BusMethod, BusService } from '../BusObject';
import type { BusValue } from '../BusValue';
import { LOGIN1_MANAGER, LOGIN1_SEAT, LOGIN1_SESSION, LOGIN1_USER } from '../SystemdVtables';

const ROOT = '/org/freedesktop/login1';
const NO_SUCH_SESSION = 'org.freedesktop.login1.NoSuchSession';
const NO_SUCH_USER = 'org.freedesktop.login1.NoSuchUser';
const NO_SUCH_SEAT = 'org.freedesktop.login1.NoSuchSeat';
const USEC_PER_MSEC = 1000;

const sessionPath = (id: string): string => (id === '' ? '/' : `${ROOT}/session/${busLabel(id)}`);
const userPath = (uid: number): string => `${ROOT}/user/_${uid}`;
const seatPath = (id: string): string => (id === '' ? '/' : `${ROOT}/seat/${busLabel(id)}`);

function plain(value: LoginPropertyValue): BusValue | undefined {
  switch (value.kind) {
    case 'u64': return BigInt(value.value);
    case 'timestamp': return Math.floor(value.valueMs * USEC_PER_MSEC);
    case 'timespan': return value.valueUsec;
    case 'strv': return [...value.value];
    case 'unprintable': return undefined;
    default: return value.value;
  }
}

function reader(properties: readonly LoginProperty[], references: Readonly<Record<string, BusValue>>): BusInterface['read'] {
  const values = new Map(properties.map(([name, value]) => [name, plain(value)] as const));
  return (name) => references[name] ?? values.get(name);
}

export function loginBusService(host: LoginctlHost): BusService {
  const sessions = (): LogindSession[] => host.sessions();
  const users = (): LogindUser[] => logindUsers(sessions(), host.lingering(), (name) => host.accountByName(name), (name) => host.lingerSinceMs(name));
  const reference = (session: LogindSession): BusValue => [session.id, sessionPath(session.id)];
  const onSession = (act: (session: LogindSession, caller: BusCaller) => BusAnswer): BusMethod => ([id], caller) => {
    const session = sessions().find((each) => each.id === id);
    return session === undefined ? busError(NO_SUCH_SESSION, `No session '${id}' known`) : act(session, caller);
  };
  const owned = (uid: number | null, caller: BusCaller): BusError | null => (
    caller.uid === 0 || caller.uid === uid ? null : busError(ACCESS_DENIED_ERROR, 'Access denied'));
  const changing = (act: (session: LogindSession) => void) => (session: LogindSession, caller: BusCaller): BusAnswer => {
    const refusal = owned(session.uid, caller);
    if (refusal === null) act(session);
    return refusal ?? [];
  };
  const everySession = (locked: boolean): BusMethod => (_, caller) => {
    const refusal = owned(null, caller);
    if (refusal === null) host.setLocked(sessions().map(({ id }) => id), locked);
    return refusal ?? [];
  };
  const end = changing((session) => host.endSession(session.id));
  const lock = changing((session) => host.setLocked([session.id], true));
  const unlock = changing((session) => host.setLocked([session.id], false));
  const manager: BusInterface = {
    name: 'org.freedesktop.login1.Manager', vtable: LOGIN1_MANAGER, read: reader(managerProperties(host), {}),
    methods: {
      GetSession: onSession((session) => [sessionPath(session.id)]),
      GetUser: ([uid]) => (users().some((user) => user.uid === uid) ? [userPath(uid as number)] : busError(NO_SUCH_USER, `User ID ${uid} is not logged in or lingering`)),
      GetSeat: ([id]) => (logindSeats(sessions()).some((seat) => seat.id === id) ? [seatPath(id as string)] : busError(NO_SUCH_SEAT, `No seat '${id}' known`)),
      ListSessions: () => [sessions().map(({ id, uid, user, seat }) => [id, uid, user, seat, sessionPath(id)])],
      ListUsers: () => [users().map(({ uid, name }) => [uid, name, userPath(uid)])],
      ListSeats: () => [logindSeats(sessions()).map(({ id }) => [id, seatPath(id)])],
      LockSession: onSession(lock), UnlockSession: onSession(unlock), LockSessions: everySession(true), UnlockSessions: everySession(false),
      TerminateSession: onSession(end),
      SetUserLinger: ([uid, enable, interactive], caller) => {
        const account = host.accountByUid(uid as number);
        if (account === null) return busError('org.freedesktop.DBus.Error.FileNotFound', 'No such process');
        const refusal = polkitRefusal(host.authorize(account.uid === caller.uid ? SET_SELF_LINGER : SET_USER_LINGER, interactive === true || caller.interactive));
        if (refusal === null) host.setLinger(account.name, enable === true);
        return refusal ?? [];
      },
    },
  };
  const sessionInterface = (session: LogindSession): BusInterface => ({
    name: 'org.freedesktop.login1.Session', vtable: LOGIN1_SESSION,
    read: reader(sessionProperties(host, session), { User: [session.uid, userPath(session.uid)], Seat: [session.seat, seatPath(session.seat)] }),
    methods: { Terminate: (_, caller) => end(session, caller), Lock: (_, caller) => lock(session, caller), Unlock: (_, caller) => unlock(session, caller) },
  });
  const objects = (): ReadonlyMap<string, BusInterface> => new Map<string, BusInterface>([
    [ROOT, manager],
    ...sessions().map((session): [string, BusInterface] => [sessionPath(session.id), sessionInterface(session)]),
    ...users().map((user): [string, BusInterface] => [userPath(user.uid), {
      name: 'org.freedesktop.login1.User', vtable: LOGIN1_USER, methods: {},
      read: reader(userProperties(host, user), { Display: [user.display, sessionPath(user.display)], Sessions: user.sessions.map(reference) }),
    }]),
    ...logindSeats(sessions()).map((seat): [string, BusInterface] => [seatPath(seat.id), {
      name: 'org.freedesktop.login1.Seat', vtable: LOGIN1_SEAT, methods: {},
      read: reader(seatProperties(seat), { ActiveSession: [seat.activeSession, sessionPath(seat.activeSession)], Sessions: seat.sessions.map(reference) }),
    }]),
  ]);
  return {
    name: 'org.freedesktop.login1', paths: () => [...objects().keys()],
    interfacesAt: (path) => { const found = objects().get(path); return found === undefined ? null : [found]; },
  };
}
