// Joins the app into one file, so the skill has a design you can open by double-clicking.
import { readFileSync, writeFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const names = src => [...src.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(m => m[1]);
// Each module becomes a function that returns what it exported; imports read from earlier modules
const modules = ['countries', 'settings', 'rules', 'emails', 'store', 'app'].map(name => {
  const src = read(`js/${name}.js`).replace(/(SEND_URL = )'[^']*'/, "$1''");
  const imports = [...src.matchAll(/^import (?:\* as (\w+)|\{([^}]+)\}) from '\.\/(\w+)\.js';$/gm)]
    .map(([, all, list, from]) => (all ? `const ${all} = M.${from};` : `const {${list}} = M.${from};`)).join('\n');
  const body = src.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  return `M.${name} = (() => {\n${imports}\n${body}\nreturn { ${names(src).join(', ')} };\n})();`;
});
const js = `const M = {};\n${modules.join('\n')}`;
const html = read('index.html')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${read('styles.css')}</style>`)
  .replace('<a href="sop.html">How it works</a>', '')
  .replace('<script type="module" src="js/app.js"></script>', () => `<script type="module">\n${js}\n</script>`);
writeFileSync(new URL('../.agents/skills/onboarding-dashboard/preview.html', import.meta.url), html);
