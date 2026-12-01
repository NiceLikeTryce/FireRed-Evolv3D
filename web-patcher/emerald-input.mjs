// Verified retail identities from Emerald 3DS, builder/emerald3ds_builder/rom.py.
const profiles = new Map([
  ['BPEE', ['English', 'f3ae088181bf583e55daf962a92bb46f4f1d07b7']],
  ['BPES', ['Spanish', 'fe1558a3dcb0360ab558969e09b690888b846dd9']],
  ['BPEF', ['French', 'ca666651374d89ca439007bed54d839eb7bd14d0']],
  ['BPEI', ['Italian', '1692db322400c3141c5de2db38469913ceb1f4d4']],
  ['BPED', ['German', '61c2eb2b380b1a75f0c94b767a2d4c26cd7ce4e3']],
  ['BPEJ', ['Japanese', 'd7cf8f156ba9c455d164e1ea780a6bf1945465c2']],
]);

const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');

export async function identifyEmerald(bytes) {
  const code = String.fromCharCode(...bytes.subarray(0xac, 0xb0));
  const profile = profiles.get(code);
  if (bytes.length !== 16777216 || !profile ||
      hex(await crypto.subtle.digest('SHA-1', bytes)) !== profile[1]) {
    throw Error('Choose a clean retail Emerald ROM.');
  }
  return profile[0];
}

async function matchingBlock(rom, part, hash) {
  const prefix = Uint8Array.from(part.prefix.match(/../g), pair => parseInt(pair, 16));
  async function matches(at) {
    if (at < 0 || at + part.size > rom.length || !prefix.every((b, i) => rom[at+i] === b)) return false;
    return await hash(rom.subarray(at, at + part.size)) === part.sha256;
  }
  if (await matches(part.source)) return rom.subarray(part.source, part.source + part.size);
  for (let at = rom.indexOf(prefix[0]); at >= 0; at = rom.indexOf(prefix[0], at + 1)) {
    if (at !== part.source && prefix.every((b, i) => rom[at+i] === b) && await matches(at)) {
      return rom.subarray(at, at + part.size);
    }
  }
  throw Error('This Emerald revision does not contain the required data for this release.');
}

export async function restoreRuntimePatch(rom, recipe, size, load, inflate, hash) {
  // Authentication of the patched game is independent of these offsets.
  if (recipe?.file !== 'runtime-emerald-remainder.gz' || !Array.isArray(recipe.parts) ||
      !recipe.parts.length || recipe.parts.length > 64 || !Number.isSafeInteger(recipe.decoded_size) ||
      recipe.decoded_size <= 0 || recipe.decoded_size >= size) throw Error('Invalid Emerald recipe.');
  const data = await load(recipe.file);
  if (data.byteLength !== recipe.size || await hash(data) !== recipe.sha256) throw Error('Incomplete patch download.');
  const residual = new Uint8Array(recipe.decoded_size);
  await inflate(data, residual.length, (block, at) => residual.set(block, at));
  const patch = new Uint8Array(size);
  let dest = 0, used = 0;
  for (const part of recipe.parts) {
    if (![part.position, part.source, part.size].every(Number.isSafeInteger) ||
        part.position < dest || part.size < 1 || part.position + part.size > size ||
        part.source < 0 || part.source + part.size > rom.length ||
        !/^[a-f0-9]{24}$/.test(part.prefix) || !/^[a-f0-9]{64}$/.test(part.sha256)) throw Error('Invalid Emerald range.');
    const gap = part.position - dest;
    if (used + gap > residual.length) throw Error('Incomplete Emerald recipe.');
    patch.set(residual.subarray(used, used + gap), dest);
    patch.set(await matchingBlock(rom, part, hash), part.position);
    used += gap;
    dest = part.position + part.size;
  }
  if (residual.length - used !== size - dest) throw Error('Incomplete Emerald recipe.');
  patch.set(residual.subarray(used), dest);
  return patch;
}
