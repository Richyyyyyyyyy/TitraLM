// Pages uses main /docs. Refuse to run against a directory with other content.
import { mkdir, readdir, copyFile, lstat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const dir = join(root, 'docs');
const names = ['.nojekyll', 'index.html'];
await mkdir(dir, { recursive: true });
if ((await lstat(dir)).isSymbolicLink() || (await readdir(dir)).some((f) => !names.includes(f))) {
  throw Error('Refusing to overwrite a non-Pages directory.');
}
for (const name of names) {
  const src = join(root, 'dist', name);
  const dest = join(dir, name);
  const existing = await lstat(dest).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
  if (!(await lstat(src)).isFile() || (existing && !existing.isFile()))
    throw Error('Unexpected publishing path');
  await copyFile(src, dest);
}
console.log('Updated the static site in docs/. No upload was performed.');
