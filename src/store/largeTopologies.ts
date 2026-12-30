const DATABASE = 'ubuntu-sandbox';
const TOPOLOGIES = 'topologies';

function answered<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

async function onTopologies<T>(mode: IDBTransactionMode, ask: (topologies: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE);
  opening.onupgradeneeded = () => { opening.result.createObjectStore(TOPOLOGIES); };
  const database = await answered(opening);
  try {
    const transaction = database.transaction(TOPOLOGIES, mode);
    const [answer] = await Promise.all([answered(ask(transaction.objectStore(TOPOLOGIES))), completed(transaction)]);
    return answer;
  } finally {
    database.close();
  }
}

export async function keepLargeTopology(name: string, text: string): Promise<void> {
  await onTopologies('readwrite', (topologies) => topologies.put(text, name));
}

export function largeTopology(name: string): Promise<string | undefined> {
  return onTopologies<string | undefined>('readonly', (topologies) => topologies.get(name));
}

export async function forgetLargeTopology(name: string): Promise<void> {
  await onTopologies('readwrite', (topologies) => topologies.delete(name));
}
