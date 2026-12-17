// Checks a binary glTF model before the arcade will show it. A model must be
// one self-contained file: no links to other files, bounded size and detail.
export const MODEL = {
  bytes: 2 * 1024 * 1024,
  triangles: 30000,
  nodes: 256,
  meshes: 128,
  materials: 32,
  images: 8,
  animations: 8,
}
const EXTENSIONS = ['KHR_materials_emissive_strength', 'KHR_materials_unlit', 'KHR_texture_transform']

function check(pass, message) { if (!pass) throw new Error(message) }

// Returns counts, node names and a rough size from the mesh bounds.
export function inspectGlb(bytes, name = 'model') {
  check(bytes.length >= 20 && bytes.length <= MODEL.bytes, name + ' must be a .glb file of at most ' + MODEL.bytes / 1048576 + ' MB.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  check(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2, name + ' is not a binary glTF 2.0 file.')
  check(view.getUint32(8, true) === bytes.length, name + ' has a damaged header.')
  const jsonLength = view.getUint32(12, true)
  check(view.getUint32(16, true) === 0x4e4f534a && 20 + jsonLength <= bytes.length, name + ' has no JSON chunk.')
  let gltf
  try { gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength))) }
  catch { throw new Error(name + ' has unreadable JSON.') }
  const list = key => Array.isArray(gltf[key]) ? gltf[key] : []
  // Everything must live inside this one file.
  check(list('buffers').length <= 1 && list('buffers').every(b => b.uri === undefined), name + ' must embed its data. External buffers are not allowed.')
  check(list('images').every(i => i.uri === undefined && Number.isInteger(i.bufferView) && ['image/png', 'image/jpeg', 'image/webp'].includes(i.mimeType)),
    name + ' must embed its textures as PNG, JPEG or WebP.')
  for (const ext of Array.isArray(gltf.extensionsRequired) ? gltf.extensionsRequired : [])
    check(EXTENSIONS.includes(ext), name + ' needs the unsupported extension ' + String(ext).slice(0, 40) + '.')
  for (const [key, max] of [['nodes', MODEL.nodes], ['meshes', MODEL.meshes], ['materials', MODEL.materials], ['images', MODEL.images], ['animations', MODEL.animations]])
    check(list(key).length <= max, name + ' has more than ' + max + ' ' + key + '.')
  const accessors = list('accessors')
  let triangles = 0
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const mesh of list('meshes')) for (const part of Array.isArray(mesh.primitives) ? mesh.primitives : []) {
    check(part.mode === undefined || part.mode === 4, name + ' must use triangle meshes.')
    const position = accessors[part.attributes?.POSITION]
    check(position && Number.isInteger(position.count), name + ' has a mesh without positions.')
    const count = part.indices === undefined ? position.count : accessors[part.indices]?.count
    check(Number.isInteger(count), name + ' has a damaged mesh.')
    triangles += Math.floor(count / 3)
    if (Array.isArray(position.min) && Array.isArray(position.max)) for (let i = 0; i < 3; i++) {
      if (Number.isFinite(position.min[i])) min[i] = Math.min(min[i], position.min[i])
      if (Number.isFinite(position.max[i])) max[i] = Math.max(max[i], position.max[i])
    }
  }
  check(triangles > 0, name + ' has no triangles.')
  check(triangles <= MODEL.triangles, name + ' has ' + triangles + ' triangles. The limit is ' + MODEL.triangles + '.')
  return {
    triangles, nodes: list('nodes').length, materials: list('materials').length, images: list('images').length,
    animations: list('animations').length,
    names: list('nodes').map(n => typeof n.name === 'string' ? n.name.slice(0, 64) : '').filter(Boolean),
    size: min.map((v, i) => Number.isFinite(v) && Number.isFinite(max[i]) ? max[i] - v : 0),
  }
}
