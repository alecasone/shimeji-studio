/* Drafts include imported Blob assets, so store them with structured cloning. */
(function () {
  'use strict';

  const databaseName = 'shimeji-studio-drafts';
  let connection;

  function openDatabase() {
    if (connection) return connection;
    const opening = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) throw new Error('This browser does not provide local draft storage.');
      const request = indexedDB.open(databaseName, 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Close other Shimeji Studio tabs to open draft storage.'));
      };
      request.onupgradeneeded = () => {
        if (blocked) {
          request.transaction.abort();
          return;
        }
        const db = request.result;
        db.createObjectStore('packs');
        db.createObjectStore('session');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        const release = () => {
          db.close();
          if (connection === opening) connection = undefined;
        };
        db.onversionchange = release;
        db.onclose = release;
        resolve(db);
      };
    });
    connection = opening;
    opening.catch(() => { if (connection === opening) connection = undefined; });
    return opening;
  }

  async function run(stores, mode, work) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      tx.oncomplete = () => resolve(result?.result ?? null);
      tx.onabort = () => reject(tx.error || new Error('The local draft transaction was interrupted.'));
      try {
        result = work(tx);
      } catch (error) {
        // A later synchronous request can fail after an earlier write is queued.
        tx.abort();
        reject(error);
      }
    });
  }

  globalThis.StudioDrafts = Object.freeze({
    last: () => run('session', 'readonly', tx => tx.objectStore('session').get('active')),
    get: key => run('packs', 'readonly', tx => tx.objectStore('packs').get(key)),
    async list() {
      // Early versions saved edits under bundled/<name>. Keep those copies
      // available alongside the independently keyed working and imported drafts.
      const keys = await run('packs', 'readonly', tx => tx.objectStore('packs').getAllKeys());
      return keys.filter(key => typeof key === 'string' && /^(folder|bundled)\//.test(key))
        .map(key => ({ key, name: key.slice(key.lastIndexOf('/') + 1) }));
    },
    async imports() {
      // '0' immediately follows '/' in IndexedDB's string key order.
      const range = IDBKeyRange.bound('folder/', 'folder0', false, true);
      const keys = await run('packs', 'readonly', tx => tx.objectStore('packs').getAllKeys(range));
      return keys.map(key => ({ key, name: key.slice(key.lastIndexOf('/') + 1) }));
    },
    put: (key, entry) => run(['packs', 'session'], 'readwrite', tx => {
      tx.objectStore('packs').put(entry, key);
      tx.objectStore('session').put(key, 'active');
    }),
    activate: key => run('session', 'readwrite', tx => {
      tx.objectStore('session').put(key, 'active');
    })
  });
})();
