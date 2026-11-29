import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as esbuild from 'esbuild';

const root = resolve(process.cwd());
const templatePath = resolve(root, 'src/template.html');
const cssPath = resolve(root, 'src/styles.css');
const entryPath = resolve(root, 'src/main.js');
const outHtmlPath = resolve(root, 'index.html');

async function build() {
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2020'],
    write: false,
    treeShaking: true,
    legalComments: 'none',
  });

  const jsCode = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const cssRaw = readFileSync(cssPath, 'utf8');
  // Light CSS minification (strip comments & redundant newlines)
  const cssCode = cssRaw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .trim();

  const template = readFileSync(templatePath, 'utf8');
  const html = template
    .replace('/*__INLINE_CSS__*/', () => cssCode)
    .replace('/*__INLINE_JS__*/', () => jsCode);

  writeFileSync(outHtmlPath, html, 'utf8');
  const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`Built standalone index.html successfully (${kb} KB)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
