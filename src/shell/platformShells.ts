const installers = new Set<() => void>();
let installed = false;

export function registerPlatformShells(install: () => void): void {
  installers.add(install);
  if (installed) install();
}

export function installPlatformShells(): void {
  installed = true;
  for (const install of installers) install();
}
