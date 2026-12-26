import { build, transform } from 'esbuild';
import { readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const dest = join(root, 'dist');
const read = (file) => readFile(join(root, file), 'utf8').then((s) => s.trim());
const [page, brand, flask, styles, icons, js] = await Promise.all([
  read('src/index.html'),
  read('src/brand.svg'),
  read('src/flask.svg'),
  read('src/style.css'),
  read('node_modules/lucide/LICENSE'),
  build({
    absWorkingDir: root,
    entryPoints: ['src/app.ts'],
    write: false,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: ['es2020'],
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
  }),
]);
const script = js.outputFiles[0].text.trim();
const css = (
  await transform(styles, { loader: 'css', target: 'es2020', minify: true, charset: 'utf8' })
).code.trim();
const sha = (data) => createHash('sha256').update(data).digest('base64');
const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "connect-src 'none'",
  'img-src data:',
  "script-src 'sha256-" + sha(script) + "'",
  "style-src 'sha256-" + sha(css) + "'",
].join('; ');
const replacements = {
  SCRIPT: script,
  STYLE: css,
  ICON: 'data:image/svg+xml;base64,' + Buffer.from(brand).toString('base64'),
  BRAND: brand,
  FLASK: flask,
  POLICY: policy,
};
const html =
  page.replace(/__([A-Z]+)__/g, (_, key) => replacements[key]) +
  '\n<!-- Icon licenses\n' +
  icons.replaceAll('--', '- -') +
  '\n-->\n';
if (
  html.includes('sourceMappingURL') ||
  html.includes('</script></script>') ||
  /__(?:ICON|STYLE|SCRIPT)__/.test(html)
)
  throw Error('Bad artifact');
await mkdir(dest, { recursive: true });
const allowed = ['index.html', '.nojekyll'];
if ((await readdir(dest)).some((f) => !allowed.includes(f)))
  throw Error('Only public page files may appear in dist');
await writeFile(join(dest, 'index.html'), html);
await writeFile(join(dest, '.nojekyll'), '');
console.log('Built self-contained dist/index.html', Buffer.byteLength(html), 'bytes');
