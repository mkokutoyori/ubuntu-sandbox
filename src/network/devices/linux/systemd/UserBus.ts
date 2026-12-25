const NO_ADDRESS = 'Failed to connect to bus: $DBUS_SESSION_BUS_ADDRESS and $XDG_RUNTIME_DIR not defined (consider using --machine=<user>@.host --user to connect to bus of other user)';
const NO_SOCKET = 'Failed to connect to bus: No such file or directory';

export function userBusFailure({ DBUS_SESSION_BUS_ADDRESS, XDG_RUNTIME_DIR }: Readonly<Record<string, string>>): string {
  return DBUS_SESSION_BUS_ADDRESS === undefined && XDG_RUNTIME_DIR === undefined ? NO_ADDRESS : NO_SOCKET;
}
