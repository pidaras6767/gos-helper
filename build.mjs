// Сборка Windows-версии: npm run build. С флагом --public встроенная база законов не попадает в сборку.
import { packager } from '@electron/packager';
const pub = process.argv.includes('--public');
const skip = [...(pub ? [/^\/data($|\/)/] : []), /^\/(dist|dist-public|docs|scripts|\.git)($|\/)/, /^\/(README\.md|\.gitignore)$/, /^\/test($|\/)/, /^\/build\.mjs$/, /onnxruntime-web/, /napi-v6\/(darwin|linux)/, /win32\/arm64/, /transformers\/(dist\/.*(web|min|wasm)|src|types)/, /\.map$/];
const [out] = await packager({ dir: '.', name: 'GOS HELPER', platform: 'win32', arch: 'x64', out: pub ? 'dist-public' : 'dist', overwrite: true, icon: 'ui/icon.ico',
  asar: { unpackDir: '{models,node_modules/onnxruntime-node,node_modules/@img}' }, ignore: p => skip.some(r => r.test(p)) });
console.log('Готово: ' + out);
