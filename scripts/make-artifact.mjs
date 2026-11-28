// dist-artifact/<진입 html>(단일 파일 빌드)을 Claude Artifact 형식으로 바꾼다.
// 진입 파일은 vite.config.ts와 같은 ARTIFACT_ENTRY (기본 kite.html = 연날리기만).
// Artifact는 <html>/<head>/<body> 골격을 직접 씌우므로 title·style·root·script만 남긴다.
import { readFileSync, writeFileSync } from 'node:fs';

const entry = process.env.ARTIFACT_ENTRY ?? 'kite.html';
const src = readFileSync(`dist-artifact/${entry}`, 'utf8');
const styles = [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
const scripts = [...src.matchAll(/<script type="module"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (scripts.length === 0) throw new Error('번들 스크립트를 찾지 못했습니다');

const out = `<title>설맞이 연날리기</title>
<style>${styles.join('\n')}</style>
<div id="root"></div>
${scripts.map((s) => `<script type="module">${s.replace(/<\/script/gi, '<\\/script')}</script>`).join('\n')}
`;
writeFileSync('dist-artifact/kite-artifact.html', out);
console.log(`kite-artifact.html ${(out.length / 1024).toFixed(0)} KB`);
