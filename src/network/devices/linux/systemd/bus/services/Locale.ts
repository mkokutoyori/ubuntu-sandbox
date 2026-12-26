import { localedOf } from '../../../commands/system/Localectl';
import type { LinuxCommandContext } from '../../../commands/LinuxCommandContext';
import { localeAssignments } from '../../../localed/LocaleVariables';
import type { BusService } from '../BusObject';
import type { BusValue } from '../BusValue';
import { singleObject } from '../SingleObject';
import { LOCALE1 } from '../SystemdVtables';

export function localeBusService(ctx: LinuxCommandContext): BusService {
  const { identity } = ctx.executor;
  const daemon = localedOf(ctx);
  const read = (name: string): BusValue | undefined => {
    const { layout, model, variant, options } = identity.x11Keyboard();
    const properties: Readonly<Record<string, BusValue>> = {
      Locale: localeAssignments(identity.localeSettings()), X11Layout: layout, X11Model: model, X11Variant: variant, X11Options: options,
      VConsoleKeymap: identity.keymap, VConsoleKeymapToggle: '',
    };
    return properties[name];
  };
  return singleObject('org.freedesktop.locale1', LOCALE1, read, {
    SetLocale: ([words, interactive], caller) => daemon.setLocale(words as string[], interactive === true || caller.interactive) ?? [],
    SetX11Keyboard: ([layout, model, variant, options, , interactive], caller) => daemon.setX11Keyboard(
      { layout: layout as string, model: model as string, variant: variant as string, options: options as string }, interactive === true || caller.interactive) ?? [],
  });
}
