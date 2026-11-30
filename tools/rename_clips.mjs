// Rename animation clips of a GLB in order: node rename_clips.mjs in.glb out.glb Name1 Name2 ...
// The Aholo retarget service names combined clips animation_1, animation_2, ... in request order.
// Run from a directory where @gltf-transform/core and @gltf-transform/extensions are installed.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [, , src, dst, ...names] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
doc.getRoot().listAnimations().forEach((a, i) => {
  if (names[i]) { console.log(`${a.getName()} -> ${names[i]}`); a.setName(names[i]); }
});
await io.write(dst, doc);
