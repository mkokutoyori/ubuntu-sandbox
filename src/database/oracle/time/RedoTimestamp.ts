export function redoTimestamp(wall: Date): number {
  const months = (wall.getUTCFullYear() - 1988) * 12 + wall.getUTCMonth();
  const days = months * 31 + wall.getUTCDate() - 1;
  const hours = days * 24 + wall.getUTCHours();
  return (hours * 60 + wall.getUTCMinutes()) * 60 + wall.getUTCSeconds();
}
