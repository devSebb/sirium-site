"""Build the Sirium portico in Blender. Run from the repository root.
blender -b --factory-startup -t 4 --python tools/blender/portico.py
The front plane is Z=26 in Three.js. One Blender unit is one metre.
"""
import bpy
import math
from pathlib import Path
from collections import defaultdict

bpy.ops.wm.read_factory_settings(use_empty=True)
parts = defaultdict(lambda: ([], []))
sine, cosine, pi = math.sin, math.cos, math.pi
spring = 3.92

def stone(name, r0, r1, z0, z1, start=0.0, end=pi, n=48, uprights=False, bevel=0.007):
    """Sweep a chamfered section around the arch and down its two jambs."""
    vertices, faces = parts[name]
    b = min(bevel, .24 * (r1-r0), .24 * (z1-z0))
    section = [(r0, z1-b), (r0+b, z1), (r1-b, z1), (r1, z1-b), (r1, z0), (r0, z0)]
    stations = [(start+(end-start)*i/n, spring) for i in range(n+1)]
    if uprights:
        stations = [(0, -.01)] + stations + [(pi, -.01)]
    m = len(section)
    for i, (angle, base) in enumerate(stations):
        offset = len(vertices)
        for radius, depth in section:
            vertices.append((radius*cosine(angle), -depth, base+radius*sine(angle)))
        if not i:
            faces.append(list(range(offset, offset+m)))
        else:
            for j in range(m):
                a, c = offset+j, offset+(j+1)%m
                faces.append((a-m, a, c, c-m))
    faces.append(list(reversed(range(offset, offset+m))))

# The lining is a sequence of bronze returns increasingly far from the sun.
# Narrow reflecting chamfers are part of the profile, including on the underside.
stone('Oxide', 3.051, 3.21, 22.57, 26.01, uprights=True)
for i in range(18):
    z = 25.955 - i * .19
    inner = 2.925 - .038 * math.cos(i*pi/6)
    stone('Bronze', inner, 3.074, z-.136, z, uprights=True, bevel=.022)
    stone('Gilt', inner-.007, inner+.018, z-.065, z-.04, uprights=True)
    if i in (0,5,11,17):
        stone('Lumen', inner-.009, inner+.058, z-.123, z-.104, uprights=True)
stone('Gilt', 3.025, 3.202, 25.987, 26.124, uprights=True, bevel=.016)
stone('Oxide', 3.191, 3.40, 26.001, 26.047, uprights=True)
stone('Lumen', 3.225, 3.252, 26.045, 26.05, uprights=True)
stone('Bronze', 3.308, 3.4, 26.044, 26.105, uprights=True)
stone('Gilt', 3.511, 3.537, 25.992, 26.042, uprights=True)
# A fine meridian scale engraved around the face.
for i in range(121):
    a = (i+.5)*pi/121
    outer = 3.681 if i%10 == 0 else 3.58 if i%2 == 0 else 3.544
    width = .005 if i%10 == 0 else .0023
    stone('Gilt' if i%10 else 'Bronze', 3.44, outer, 26, 26.062, a-width, a+width, 1)
# Travertine archivolt with radial joints between the voussoirs.
for i in range(33):
    a, b = i*pi/33, (i+1)*pi/33
    stone('Ivory', 3.714, 4.166, 25.984, 26.049 + (i==16)*.08, a+.0014, b-.0014, 4)

for name, (vertices, faces) in parts.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    # Winding is computed per solid so the inner and outer lips light correctly.
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = {'Oxide':(.14,.058,.021,1),'Gilt':(.95,.66,.28,1),
        'Ivory':(.92,.81,.67,1),'Lumen':(1,.91,.72,1),'Bronze':(.52,.22,.067,1)}[name]
    obj.data.materials.append(mat)
    # Use planar metre UVs on the exposed stone. The metal uses the reflection probe.
    uv = mesh.uv_layers.new()
    for loop in mesh.loops:
        v = mesh.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (v.x, v.z)
target = Path.cwd() / 'public/models/portico.glb'
target.parent.mkdir(exist_ok=True,parents=True)
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True, export_texcoords=True)
print('Exported', target, target.stat().st_size)
