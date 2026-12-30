// Run before every push: node scripts/site-check.mjs [folder]
// Fails on the parts of the launch list and the "looks AI-made" list that a computer can see.
// A line that is right on purpose gets the comment "site-check ok: <reason>" on it.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
const root = process.argv[2] || '.', found = [];
const SKIP = /^(node_modules|\.next|\.git|\.vercel|public|data|test|tests|scripts|supabase|db|companies|docs|study|tools)$/;
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (/\.test\.m?js$/.test(f)) continue; if (statSync(p).isDirectory()) { if (!SKIP.test(f)) walk(p); } else if (/\.(js|jsx|mjs|css|html)$/.test(f)) files.push(p); } })(root);
const add = (p, n, what) => found.push(p + ':' + n + '  ' + what);
for (const p of files) {
  const text = readFileSync(p, 'utf8'); if (text.length > 1.5e6) continue;
  const client = /^\s*['"]use client['"]/.test(text), css = extname(p) === '.css';
  text.split('\n').forEach((l, i) => {
    if (/site-check ok/.test(l)) return;
    const n = i + 1, code = l.replace(/^\s*(\/\/|\*|\/\*).*/, '');
    // Safety
    if (/sk-ant-|sk_live_|sb_secret_[A-Za-z0-9]|-----BEGIN [A-Z ]*PRIVATE KEY/.test(code)) add(p, n, 'a secret key is written in the code');
    if (client && /SERVICE_ROLE|SECRET_KEY|API_KEY/.test(code) && !/NEXT_PUBLIC_/.test(code)) add(p, n, 'a server key is used in code that visitors download');
    if (/SECRET\w*\s*\|\|\s*['"][^'"]/.test(code)) add(p, n, 'a secret falls back to one written in the code');
    // Looks AI-made
    if (/font-family:[^;]*["']?Inter["']?\s*[,;]|family=Inter[:&]|\bInter\s*\}?\s*from|import \{[^}]*\bInter\b[^}]*\} from ["']next\/font/.test(code)) add(p, n, 'sign 2: Inter font');
    if (/background-clip:\s*text/.test(code)) add(p, n, 'sign 10: gradient headline');
    if (/gradient\([^;]*(#8b5cf6|#7c3aed|#6366f1|#a855f7|purple|violet|indigo)/i.test(code)) add(p, n, 'sign 5: purple gradient');
    if (/backdrop-filter:\s*blur|backdropFilter/.test(code)) add(p, n, 'sign 14: frosted glass');
    if (/String\(\s*\w*[iI](dx|ndex)?\s*\+\s*1\s*\)\.padStart/.test(code) && !/'-'/.test(code)) add(p, n, 'sign 15: 01, 02, 03 labels');
    if (/\b(seamless(ly)?|supercharge|unleash|elevate your|cutting-edge|game-chang(er|ing)|effortless(ly)?|revolutioni[sz]e)\b/i.test(code) && !css) add(p, n, 'sign 6: hype word');
  });
  if (css) for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/@media print/.test(text.slice(text.lastIndexOf('\n', m.index), m.index))) continue;
    const b = m[2], at = text.slice(0, m.index + m[1].length).split('\n').length; if (/site-check ok/.test(m[0])) continue;
    if (/border-(left|top):\s*([3-9]|1\d)px solid/.test(b) && /background|border:|border-radius/.test(b) && !/quote|\bq\b/i.test(m[1])) add(p, at, 'sign 13: colored stripe on a card (' + m[1].trim().split('\n').pop().trim() + ')');
    if (/eyebrow|kicker/i.test(m[1]) && /uppercase/.test(b)) add(p, at, 'small all-caps label above a heading');
  }
}
if (found.length) { console.log(found.join('\n')); console.log('\n' + found.length + ' to fix'); process.exit(1); }
console.log('site-check: clean, ' + files.length + ' files');
