import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function createHealthStore(directory, installation) {
  function pathFor(profile) {
    const id = createHash('sha256').update(JSON.stringify([installation, profile.name, profile.path])).digest('hex');
    return join(directory, `${id}.json`);
  }

  async function read(profile) {
    try {
      const entries = new Map(JSON.parse(await readFile(pathFor(profile), 'utf8')));
      return new Map([...entries].filter(([id, delay]) => {
        const key = JSON.parse(id);
        return Array.isArray(key) && (key[0] === null || typeof key[0] === 'string')
          && typeof key[1] === 'string' && (delay === null || Number.isFinite(delay));
      }));
    } catch {
      return new Map();
    }
  }

  async function save(profile, measurements) {
    const path = pathFor(profile);
    const temporary = `${path}.${randomUUID()}.tmp`;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, JSON.stringify([...measurements]), { mode: 0o600, flag: 'wx' });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
  }

  function remove(profile) {
    return rm(pathFor(profile), { force: true });
  }

  return { read, save, remove };
}
