export function newGuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const digit = Math.random() * 16 | 0;
    return (character === 'x' ? digit : (digit & 0x3 | 0x8)).toString(16);
  });
}
