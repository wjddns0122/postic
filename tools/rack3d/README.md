# rack3d

The 3D hanger on the customer rail (`public/egon/rail3d.js`, three.js) is modelled on the shop's real racks. Each rack is a brushed stainless 25 mm tube hung from the ceiling on two thin wires, with chrome S-hooks and black plastic hangers.

- `rail3d_spike.html`: standalone three.js test page used to settle the look (lighting, steel tone, shadows). It loads demo photos from `/egon/images/`.
- `render_rack.py`: Blender (5.x) script with the same shapes (tube, S-hook path, hanger hook/neck). Run it as `Blender -b --factory-startup -P render_rack.py -- <outdir> scene` to save `rack.blend`. Without `scene`, it renders transparent PNG pieces; that was the earlier sprite approach.
- `rack.blend`: saved scene, with lights named Window, Ceiling and Fill.

The S-hook and hanger-hook coordinates in `rail3d.js` are copied from `render_rack.py`. Keep them in sync if the shapes change.
