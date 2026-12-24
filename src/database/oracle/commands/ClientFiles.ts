export interface ClientFiles {
  exists(path: string): boolean;
  read(path: string): string | null;
  write(path: string, content: string, umask?: number): boolean;
}
