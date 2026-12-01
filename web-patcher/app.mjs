import {detectROM, validateManifest, ROM_SIZE} from './builder.mjs';
import {identifyEmerald} from './emerald-input.mjs';

const $ = id => document.getElementById(id);
let manifest, busy = false, pending = 0, downloadURL;
const inputs = new Map();
let queue = Promise.resolve();

function status(message, error = false) {
  $('status').textContent = message;
  $('status').dataset.state = error ? 'error' : '';
}
function setTheme(value) {
  document.documentElement.dataset.theme = value;
  $('theme').textContent = value === 'dark' ? 'Light mode' : 'Dark mode';
  $('theme').setAttribute('aria-pressed', String(value === 'dark'));
}
try { setTheme(localStorage.getItem('firered-evolved-theme') === 'light' ? 'light' : 'dark'); }
catch { setTheme('dark'); }
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  try { localStorage.setItem('firered-evolved-theme', next); } catch {}
};

function ready() {
  return inputs.has('firered') && (!manifest.emerald_input || inputs.has('emerald'));
}
function clearDownload() {
  if (downloadURL) URL.revokeObjectURL(downloadURL);
  downloadURL = null;
  $('download').removeAttribute('href');
  $('download').hidden = true;
  $('apply').hidden = true;
}
function build() {
  if (busy || pending || !ready()) return;
  busy = true;
  $('rom').disabled = true;
  $('apply').hidden = true;
  status('Building your game on this device…');
  let worker;
  function finish(error) {
    worker?.terminate();
    busy = false;
    $('rom').disabled = false;
    if (error) {
      status(error, true);
      $('apply').hidden = false;
    }
  }
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url));
    worker.onerror = () => finish('The builder stopped. You can retry with the same files.');
    worker.onmessage = ({data}) => {
      if (data.progress) { status(data.progress); return; }
      if (data.error) { finish(data.error); return; }
      if (!(data.output instanceof ArrayBuffer)) { finish('The download was incomplete.'); return; }
      clearDownload();
      downloadURL = URL.createObjectURL(new Blob([data.output], {type:'application/octet-stream'}));
      const link = $('download');
      link.href = downloadURL;
      link.download = 'FireRed_Evolv3D_' + manifest.version + '.3dsx';
      link.hidden = false;
      link.click();
      status('Your .3dsx is ready. Open it in Azahar or copy it to your 3DS.');
      finish();
    };
    const rom = inputs.get('firered').buffer.slice(0);
    const emerald = inputs.get('emerald')?.buffer.slice(0);
    worker.postMessage({rom, emerald, manifest}, emerald ? [rom, emerald] : [rom]);
  } catch (error) { finish(error.message); }
}

async function identify(file) {
  if (file.size !== ROM_SIZE) throw Error('Choose an uncompressed 16 MiB GBA ROM.');
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const code = String.fromCharCode(...bytes.subarray(0xac, 0xb0));
  if (code.startsWith('BPE')) {
    if (!manifest.emerald_input) throw Error('This older release uses only FireRed.');
    return {kind:'emerald', buffer, label:'Emerald (' + await identifyEmerald(bytes) + ')'};
  }
  if (code.startsWith('BPR') && code !== 'BPRE') {
    throw Error('This FireRed region is recognized. This release requires English FireRed v1.0 or v1.1.');
  }
  if (code !== 'BPRE') throw Error('Choose FireRed or Emerald.');
  const index = await detectROM(buffer, manifest);
  return {kind:'firered', buffer, label:'FireRed ' + manifest.sources[index].revision};
}

function select(fileList) {
  const files = Array.from(fileList);
  if (!manifest || busy || !files.length) return;
  // Serialize selections so two quick separate drops can complete a pair.
  pending++;
  queue = queue.then(async () => {
    clearDownload();
    status('Checking your ROMs…');
    if (files.length > (manifest.emerald_input ? 2 : 1)) throw Error('Add one copy of each requested game.');
    const checked = await Promise.all(files.map(identify));
    if (new Set(checked.map(file => file.kind)).size !== checked.length) throw Error('Add one copy of each game.');
    for (const file of checked) inputs.set(file.kind, file);
    if (!ready()) {
      const missing = inputs.has('firered') ? 'Emerald' : 'FireRed';
      status(checked[0].label + ' ready. Add ' + missing + ' to build.');
    }
    return true;
  }).catch(error => { status(error.message, true); return false; }).then(ok => {
    pending--;
    if (ok && !pending && ready()) build();
  });
}
$('rom').onchange = () => { select($('rom').files); $('rom').value = ''; };
$('drop-zone').ondragover = event => { event.preventDefault(); if (!busy) $('drop-zone').dataset.dragging = 'true'; };
$('drop-zone').ondragleave = () => delete $('drop-zone').dataset.dragging;
$('drop-zone').ondrop = event => { event.preventDefault(); delete $('drop-zone').dataset.dragging; select(event.dataTransfer.files); };
$('apply').onclick = build;

try {
  const response = await fetch('release.json', {cache:'no-store'});
  if (!response.ok) throw Error('The patcher could not load this release. Reload to try again.');
  manifest = validateManifest(await response.json());
  if (!manifest.emerald_input) {
    $('selected').textContent = 'Drop your FireRed ROM';
    $('rom').multiple = false;
    $('input-help').textContent = 'This release uses a clean English FireRed v1.0 or v1.1 ROM.';
  }
  $('version').textContent = manifest.version;
  $('rom').disabled = false;
  status('');
} catch (error) { status(error.message, true); }
