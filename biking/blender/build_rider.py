"""Build a Softail-style cruiser (Harley-Davidson look, no logos) with a rider, and export GLB.

Run from the project root:
    npm run model

Blender axes: +Y is forward, +Z is up. The glTF exporter converts to Y-up,
so the bike faces -Z in three.js.

Exported nodes (three.js looks them up by name):
    Bike        frame, tank, engine, exhaust, bars, lights, saddlebags
    WheelFront  front wheel, origin at the hub
    WheelBack   rear wheel, origin at the hub
    Rider       the rider
"""

import math
import os

import bmesh
import bpy
from mathutils import Quaternion, Vector

OUT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models", "rider.glb")

WHEEL_R = 0.335  # must match WHEEL_RADIUS in src/rider.js
FRONT_HUB = Vector((0.0, 0.84, WHEEL_R))
BACK_HUB = Vector((0.0, -0.82, WHEEL_R))
HEAD = Vector((0.0, 0.5, 0.98))  # steering head


def main():
	reset_scene()
	m = make_materials()
	build_bike(m)
	build_wheel("WheelFront", FRONT_HUB, m, rotor=True)
	build_wheel("WheelBack", BACK_HUB, m, rotor=False)
	build_rider(m)
	export(OUT_PATH)


def reset_scene():
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.object.delete()
	for block in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.metaballs):
		for item in list(block):
			block.remove(item)


def make_materials():
	return {
		"paint": material("Paint", (0.012, 0.012, 0.014), metallic=0.2, roughness=0.3, coat=1.0),
		"frame": material("Frame", (0.02, 0.02, 0.022), metallic=0.4, roughness=0.35, coat=0.6),
		"chrome": material("Chrome", (0.92, 0.92, 0.94), metallic=1.0, roughness=0.06),
		"alloy": material("Alloy", (0.7, 0.7, 0.72), metallic=1.0, roughness=0.28),
		"engine": material("Engine", (0.04, 0.04, 0.045), metallic=0.6, roughness=0.45),
		"fin": material("Fin", (0.55, 0.55, 0.57), metallic=1.0, roughness=0.3),
		"tire": material("Tire", (0.02, 0.02, 0.02), roughness=0.85),
		"rubber": material("Rubber", (0.03, 0.03, 0.03), roughness=0.7),
		"seat": material("Seat", (0.025, 0.02, 0.018), roughness=0.5, coat=0.2),
		"bag": material("Saddlebag", (0.05, 0.03, 0.02), roughness=0.55, coat=0.2),
		"jacket": material("Leather", (0.016, 0.016, 0.017), roughness=0.48),
		"denim": material("Denim", (0.05, 0.08, 0.16), roughness=0.9),
		"boot": material("Boot", (0.03, 0.02, 0.015), roughness=0.45),
		"skin": material("Skin", (0.56, 0.36, 0.15), roughness=0.55),  # warm, yellowish tan
		"hair": material("Hair", (0.022, 0.016, 0.012), roughness=0.75),
		"lens": material("Lens", (0.012, 0.02, 0.014), metallic=0.4, roughness=0.04),  # dark green glass
		"gold": material("Gold", (0.8, 0.53, 0.2), metallic=1.0, roughness=0.22),
		"headlight": material("Headlight", (0.9, 0.9, 0.85), emission=(1.0, 0.95, 0.85), strength=1.5, roughness=0.05),
		"taillight": material("Taillight", (0.5, 0.0, 0.0), emission=(1.0, 0.04, 0.02), strength=1.5, roughness=0.1),
		"amber": material("Amber", (0.9, 0.45, 0.05), roughness=0.1),
		"glass": material("Gauge", (0.02, 0.03, 0.04), metallic=0.2, roughness=0.05),
	}


def material(name, color, metallic=0.0, roughness=0.5, coat=0.0, emission=None, strength=0.0):
	mat = bpy.data.materials.new(name)
	mat.use_nodes = True
	bsdf = mat.node_tree.nodes["Principled BSDF"]
	bsdf.inputs["Base Color"].default_value = (*color, 1.0)
	bsdf.inputs["Metallic"].default_value = metallic
	bsdf.inputs["Roughness"].default_value = roughness
	if coat:
		bsdf.inputs["Coat Weight"].default_value = coat
		bsdf.inputs["Coat Roughness"].default_value = 0.04
	if emission:
		bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
		bsdf.inputs["Emission Strength"].default_value = strength
	return mat


# --- Bike ---------------------------------------------------------------------


def build_bike(m):
	parts = []
	parts += front_end(m)
	parts += frame(m)
	parts += tank_and_seat(m)
	parts += engine(m)
	parts += exhaust(m)
	parts += fenders(m)
	parts += controls(m)
	parts += lights(m)
	parts += saddlebags(m)
	join(parts, "Bike")


def front_end(m):
	parts = []
	top = HEAD + Vector((0, 0.02, 0.06))
	for x in (-0.13, 0.13):
		hub = Vector((x, FRONT_HUB.y, FRONT_HUB.z))
		crown = Vector((x, top.y, top.z))
		mid = hub.lerp(crown, 0.45)
		parts.append(rod(hub, mid, 0.044, m["alloy"], verts=24))  # lower leg
		parts.append(rod(mid, crown, 0.031, m["chrome"], verts=24))  # stanchion
		parts.append(sphere(hub, (0.05, 0.06, 0.05), m["alloy"]))
	# Triple clamps and the nacelle that covers the top of the fork.
	for z in (0.0, -0.13):
		c = top + Vector((0, -z * 0.45, z))
		parts.append(rounded_box(c, (0.32, 0.09, 0.04), m["chrome"]))
	parts.append(subsurf(sphere(top + Vector((0, 0.07, -0.08)), (0.17, 0.12, 0.1), m["paint"]), 2))
	return parts


def frame(m):
	parts = []
	pivot = Vector((0, -0.36, 0.36))
	seat_rail = Vector((0, -0.45, 0.74))
	parts.append(tube([HEAD, (0, 0.1, 1.0), (0, -0.3, 0.84), seat_rail], 0.032, m["frame"]))
	for x in (-0.08, 0.08):
		parts.append(tube([HEAD + Vector((x * 0.3, 0, -0.04)), (x, 0.4, 0.5), (x, 0.3, 0.2), (x, 0.0, 0.17), (x, -0.36, 0.22)],
						  0.026, m["frame"]))
	for x in (-0.13, 0.13):
		parts.append(rod((x, pivot.y, pivot.z), (x, BACK_HUB.y, BACK_HUB.z), 0.03, m["frame"]))  # swingarm
		parts.append(rod((x, pivot.y + 0.05, pivot.z + 0.2), (x, BACK_HUB.y + 0.12, BACK_HUB.z + 0.05), 0.02, m["frame"]))
		parts.append(tube([(x, pivot.y, pivot.z + 0.05), (x * 0.9, -0.42, 0.62), (x * 0.9, -0.7, 0.66), (x * 0.9, -1.0, 0.66)],
						  0.022, m["frame"]))
	parts.append(rod((-0.15, pivot.y, pivot.z), (0.15, pivot.y, pivot.z), 0.03, m["alloy"]))
	parts.append(rod((-0.16, BACK_HUB.y, BACK_HUB.z), (0.16, BACK_HUB.y, BACK_HUB.z), 0.018, m["alloy"]))
	# Oil tank and battery box under the seat.
	parts.append(subsurf(rounded_box((0, -0.38, 0.6), (0.24, 0.2, 0.2), m["paint"]), 2))
	return parts


def tank_and_seat(m):
	parts = []
	tank = sphere((0, 0.18, 0.99), (0.2, 0.37, 0.15), m["paint"], rot=(math.radians(-6), 0, 0), segments=40, rings=24)
	flatten_bottom(tank, 0.9)
	parts.append(subsurf(tank, 1))
	# Chrome console along the top of the tank, with a speedometer.
	parts.append(rounded_box((0, 0.15, 1.13), (0.08, 0.42, 0.02), m["chrome"], rot=(math.radians(-6), 0, 0)))
	parts.append(cylinder((0, 0.12, 1.15), 0.055, 0.025, m["chrome"], rot=(math.radians(-15), 0, 0), verts=32))
	parts.append(cylinder((0, 0.123, 1.162), 0.045, 0.006, m["glass"], rot=(math.radians(-15), 0, 0), verts=32))
	for x in (-0.09, 0.09):
		parts.append(cylinder((x, 0.36, 1.1), 0.035, 0.02, m["chrome"], rot=(math.radians(-12), 0, 0), verts=24))
	# Stepped two-up seat.
	parts.append(subsurf(rounded_box((0, -0.2, 0.8), (0.34, 0.42, 0.09), m["seat"]), 2))
	parts.append(subsurf(rounded_box((0, -0.53, 0.86), (0.26, 0.26, 0.08), m["seat"]), 2))
	return parts


def engine(m):
	parts = []
	crank = Vector((0, 0.0, 0.42))
	parts.append(cylinder(crank, 0.17, 0.28, m["alloy"], rot=(0, math.radians(90), 0), verts=40))
	# 45-degree V-twin: each cylinder leans 22.5 degrees from vertical.
	for lean in (22.5, -22.5):
		a = math.radians(lean)
		axis = Vector((0, math.sin(a), math.cos(a)))
		base = crank + axis * 0.12
		top = crank + axis * 0.4
		parts.append(rod(base, top, 0.075, m["engine"], verts=28))
		for i in range(11):
			c = base + axis * (0.03 + i * 0.024)
			parts.append(rod(c - axis * 0.004, c + axis * 0.004, 0.11 - i * 0.0012, m["fin"], verts=32))
		head = top + axis * 0.03
		parts.append(subsurf(rounded_box(head, (0.2, 0.17, 0.07), m["fin"], rot=(-a, 0, 0)), 2))
		parts.append(subsurf(rounded_box(head + axis * 0.06, (0.17, 0.15, 0.06), m["chrome"], rot=(-a, 0, 0)), 2))
		# Pushrod tubes on the right side.
		parts.append(rod(crank + Vector((0.09, math.sin(a) * 0.06, 0.05)), head + Vector((0.08, 0, -0.03)), 0.012,
						 m["chrome"], verts=12))
	# Round air cleaner on the right, oval primary cover on the left.
	parts.append(cylinder((0.165, 0.02, 0.7), 0.13, 0.07, m["chrome"], rot=(0, math.radians(90), 0), verts=48))
	parts.append(cylinder((0.205, 0.02, 0.7), 0.06, 0.02, m["fin"], rot=(0, math.radians(90), 0), verts=32))
	primary = cylinder((-0.15, -0.16, 0.38), 0.16, 0.08, m["chrome"], rot=(0, math.radians(90), 0), verts=48)
	primary.scale = (1, 1.55, 1)
	parts.append(primary)
	parts.append(cylinder((-0.195, -0.06, 0.4), 0.07, 0.015, m["alloy"], rot=(0, math.radians(90), 0), verts=32))
	parts.append(cylinder((0.15, 0.04, 0.38), 0.07, 0.03, m["chrome"], rot=(0, math.radians(90), 0), verts=32))
	parts.append(subsurf(rounded_box((0.02, -0.28, 0.4), (0.2, 0.2, 0.18), m["alloy"]), 2))  # transmission
	return parts


def exhaust(m):
	"""Staggered shotgun duals on the right side."""
	parts = []
	front_port = Vector((0.08, 0.2, 0.62))
	rear_port = Vector((0.08, -0.1, 0.62))
	parts.append(tube([front_port, (0.15, 0.3, 0.5), (0.2, 0.18, 0.3), (0.21, -0.2, 0.28), (0.22, -0.45, 0.3)],
					  0.03, m["chrome"]))
	parts.append(tube([rear_port, (0.17, -0.08, 0.55), (0.21, -0.18, 0.42), (0.22, -0.45, 0.45)], 0.03, m["chrome"]))
	for z in (0.3, 0.45):
		parts.append(rod((0.22, -0.42, z), (0.23, -1.15, z + 0.06), 0.046, m["chrome"], verts=32))
		parts.append(cylinder((0.23, -1.16, z + 0.06), 0.04, 0.01, m["rubber"], rot=(math.radians(85), 0, 0), verts=24))
	parts.append(rod((0.215, 0.05, 0.27), (0.218, -0.25, 0.27), 0.038, m["chrome"], verts=24))  # heat shield
	return parts


def fenders(m):
	return [
		subsurf(fender(FRONT_HUB, 0.13, 0.05, m["paint"], start=0.05, end=2.45), 1),
		subsurf(fender(BACK_HUB, 0.16, 0.06, m["paint"], start=0.45, end=3.45), 1),
	]


def controls(m):
	parts = []
	bar_y = HEAD.y + 0.02
	parts.append(rod(HEAD + Vector((0, 0.02, 0.08)), (0, bar_y - 0.02, 1.16), 0.02, m["chrome"]))
	# Pullback bars.
	bar = [(-0.4, 0.3, 1.2), (-0.32, 0.4, 1.21), (-0.12, bar_y, 1.17), (0.12, bar_y, 1.17), (0.32, 0.4, 1.21),
		   (0.4, 0.3, 1.2)]
	parts.append(tube(bar, 0.016, m["chrome"]))
	for side in (-1, 1):
		parts.append(rod((side * 0.4, 0.3, 1.2), (side * 0.5, 0.25, 1.19), 0.021, m["rubber"], verts=16))
		parts.append(subsurf(rounded_box((side * 0.33, 0.4, 1.23), (0.06, 0.05, 0.04), m["chrome"]), 1))
		parts.append(tube([(side * 0.34, 0.4, 1.24), (side * 0.43, 0.34, 1.23), (side * 0.47, 0.28, 1.2)], 0.007,
						  m["alloy"]))  # lever
		parts.append(rod((side * 0.3, 0.4, 1.23), (side * 0.38, 0.38, 1.36), 0.008, m["chrome"], verts=10))  # mirror stem
		parts.append(cylinder((side * 0.39, 0.375, 1.39), 0.05, 0.02, m["chrome"], rot=(math.radians(80), 0, 0)))
		# Rider floorboards and passenger pegs.
		parts.append(subsurf(rounded_box((side * 0.29, 0.28, 0.3), (0.11, 0.3, 0.025), m["rubber"]), 1))
		parts.append(rod((side * 0.235, 0.14, 0.3), (side * 0.235, 0.42, 0.3), 0.008, m["chrome"]))
		parts.append(rod((side * 0.18, -0.55, 0.38), (side * 0.3, -0.58, 0.36), 0.012, m["chrome"]))
	return parts


def lights(m):
	parts = []
	lamp = Vector((0, HEAD.y + 0.18, HEAD.z - 0.01))
	parts.append(subsurf(sphere(lamp, (0.12, 0.11, 0.12), m["chrome"]), 1))
	parts.append(cylinder(lamp + Vector((0, 0.1, 0)), 0.1, 0.012, m["headlight"], rot=(math.radians(90), 0, 0), verts=40))
	parts.append(torus(lamp + Vector((0, 0.1, 0)), 0.104, 0.012, m["chrome"], axis="Y"))
	# Light bar with two passing lamps and bullet turn signals.
	parts.append(tube([(-0.22, lamp.y - 0.02, 0.84), (0, lamp.y + 0.02, 0.86), (0.22, lamp.y - 0.02, 0.84)], 0.013,
					  m["chrome"]))
	for side in (-1, 1):
		p = Vector((side * 0.22, lamp.y + 0.02, 0.84))
		parts.append(subsurf(sphere(p, (0.065, 0.06, 0.065), m["chrome"]), 1))
		parts.append(cylinder(p + Vector((0, 0.055, 0)), 0.052, 0.01, m["headlight"], rot=(math.radians(90), 0, 0)))
		parts.append(rod((side * 0.16, lamp.y - 0.08, 0.95), (side * 0.3, lamp.y - 0.04, 0.95), 0.009, m["chrome"]))
		parts.append(subsurf(sphere((side * 0.32, lamp.y - 0.04, 0.95), (0.03, 0.045, 0.03), m["chrome"]), 1))
		parts.append(sphere((side * 0.32, lamp.y, 0.95), (0.022, 0.015, 0.022), m["amber"]))
		parts.append(subsurf(sphere((side * 0.19, -1.1, 0.6), (0.028, 0.045, 0.028), m["chrome"]), 1))
		parts.append(sphere((side * 0.19, -1.14, 0.6), (0.02, 0.012, 0.02), m["amber"]))
	# Tail light on the back of the rear fender, license plate below it.
	parts.append(subsurf(rounded_box((0, -1.12, 0.66), (0.12, 0.06, 0.06), m["chrome"]), 1))
	parts.append(rounded_box((0, -1.155, 0.66), (0.1, 0.02, 0.045), m["taillight"]))
	parts.append(rounded_box((0, -1.2, 0.5), (0.2, 0.01, 0.1), m["alloy"], rot=(math.radians(-20), 0, 0)))
	return parts


def saddlebags(m):
	parts = []
	for side in (-1, 1):
		bag = subsurf(rounded_box((side * 0.27, -0.78, 0.62), (0.15, 0.46, 0.3), m["bag"]), 2)
		parts.append(bag)
		lid = subsurf(rounded_box((side * 0.275, -0.78, 0.78), (0.17, 0.48, 0.05), m["bag"]), 2)
		parts.append(lid)
		for y in (-0.92, -0.64):
			parts.append(rounded_box((side * 0.355, y, 0.7), (0.012, 0.04, 0.14), m["boot"]))  # strap
			parts.append(rounded_box((side * 0.36, y, 0.66), (0.012, 0.045, 0.035), m["chrome"]))  # buckle
	return parts


def fender(hub, half_width, valance, mat, start, end):
	"""A deep, valanced fender: a curved shell over the wheel from angle start to end (0 = forward)."""
	mesh = bpy.data.meshes.new("Fender")
	bm = bmesh.new()
	steps, across = 28, 10
	thickness = 0.012
	grid_out, grid_in = [], []
	for i in range(steps + 1):
		a = start + (end - start) * i / steps
		dy, dz = math.cos(a), math.sin(a)
		row_out, row_in = [], []
		for k in range(across + 1):
			t = k / across * 2 - 1  # -1..1 across the width
			# Crowned on top, wrapping down at the sides (the valance).
			r = WHEEL_R + 0.06 - valance * (t ** 4)
			x = t * half_width
			row_out.append(bm.verts.new((x, hub.y + dy * r, hub.z + dz * r)))
			row_in.append(bm.verts.new((x * 0.97, hub.y + dy * (r - thickness), hub.z + dz * (r - thickness))))
		grid_out.append(row_out)
		grid_in.append(row_in)
	for i in range(steps):
		for k in range(across):
			bm.faces.new((grid_out[i][k], grid_out[i + 1][k], grid_out[i + 1][k + 1], grid_out[i][k + 1]))
			bm.faces.new((grid_in[i][k], grid_in[i][k + 1], grid_in[i + 1][k + 1], grid_in[i + 1][k]))
	for i in range(steps):  # side edges
		for k in (0, across):
			bm.faces.new((grid_out[i][k], grid_in[i][k], grid_in[i + 1][k], grid_out[i + 1][k]))
	for i in (0, steps):  # end edges
		for k in range(across):
			bm.faces.new((grid_out[i][k], grid_out[i][k + 1], grid_in[i][k + 1], grid_in[i][k]))
	bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
	bm.to_mesh(mesh)
	bm.free()
	obj = bpy.data.objects.new("Fender", mesh)
	bpy.context.collection.objects.link(obj)
	return finish(obj, mat)


def build_wheel(name, hub, m, rotor):
	"""A solid disc wheel with five holes, Fat Boy style, and a fat tire."""
	parts = []
	tire = torus((0, 0, 0), WHEEL_R - 0.078, 0.078, m["tire"], axis="X", major_segments=64, minor_segments=20)
	tire.scale = (1, 1, 1.45)  # local Z is the axle after the rotation
	parts.append(tire)
	parts.append(cylinder((0, 0, 0), WHEEL_R - 0.085, 0.13, m["alloy"], rot=(0, math.radians(90), 0), verts=64))
	for side in (-1, 1):
		parts.append(subsurf(sphere((side * 0.055, 0, 0), (0.025, 0.24, 0.24), m["alloy"], segments=48, rings=24), 1))
		parts.append(cylinder((side * 0.082, 0, 0), 0.05, 0.02, m["chrome"], rot=(0, math.radians(90), 0), verts=32))
		for i in range(5):
			a = i * 2 * math.pi / 5
			parts.append(cylinder((side * 0.075, math.cos(a) * 0.15, math.sin(a) * 0.15), 0.028, 0.012, m["engine"],
								  rot=(0, math.radians(90), 0), verts=24))
	if rotor:
		for side in (-1, 1):
			parts.append(cylinder((side * 0.095, 0, 0), 0.15, 0.006, m["fin"], rot=(0, math.radians(90), 0), verts=48))
	obj = join(parts, name)
	obj.location = hub


# --- Rider ----------------------------------------------------------------------


def build_rider(m):
	"""Body parts are metaball capsules so joints blend smoothly, then converted to meshes."""
	hip = Vector((0, -0.24, 0.92))
	chest = Vector((0, -0.17, 1.34))
	neck = Vector((0, -0.15, 1.5))
	head = Vector((0, -0.12, 1.64))
	parts = []

	jacket = [("ball", chest, 0.19, (1.15, 0.85, 1.0)), ("cap", hip + Vector((0, 0, 0.08)), chest, 0.16)]
	jeans = [("ball", hip, 0.16, (1.15, 1.0, 0.75))]
	boots, gloves = [], []
	for side in (-1, 1):
		shoulder = Vector((side * 0.2, -0.17, 1.42))
		elbow = Vector((side * 0.31, 0.05, 1.27))
		wrist = Vector((side * 0.38, 0.26, 1.21))
		grip = Vector((side * 0.42, 0.3, 1.2))
		jacket += [("ball", shoulder, 0.1, (1, 1, 1)), ("cap", shoulder, elbow, 0.065), ("cap", elbow, wrist, 0.055)]
		gloves.append(("ball", grip, 0.052, (0.9, 1.2, 0.9)))

		thigh = hip + Vector((side * 0.11, 0.02, -0.02))
		knee = Vector((side * 0.21, 0.2, 0.86))
		ankle = Vector((side * 0.27, 0.26, 0.4))
		toe = Vector((side * 0.28, 0.42, 0.34))
		jeans += [("cap", thigh, knee, 0.09), ("cap", knee, ankle - Vector((0, 0, -0.08)), 0.062)]
		boots += [("cap", ankle + Vector((0, 0, 0.06)), ankle, 0.06), ("cap", ankle, toe, 0.052)]

	jacket_mesh = metaball_mesh("Jacket", jacket, m["jacket"])
	parts.append(jacket_mesh)
	parts.append(metaball_mesh("Jeans", jeans, m["denim"]))
	parts.append(metaball_mesh("Boots", boots, m["boot"]))
	parts.append(metaball_mesh("Gloves", gloves, m["jacket"]))
	parts.append(metaball_mesh("Neck", [("cap", chest, neck + Vector((0, 0.01, 0.05)), 0.06)], m["skin"]))
	parts += jacket_details(jacket_mesh, hip, chest, neck, m)
	parts += build_head(head, m)
	join(parts, "Rider")


def jacket_details(jacket, hip, chest, neck, m):
	"""Biker jacket: an off-center zip from the left hip up to the right chest, collar, and pocket zips."""
	parts = []
	zip_points = []
	for i in range(9):
		t = i / 8
		z = hip.z + 0.06 + t * (chest.z + 0.06 - hip.z - 0.06)
		x = -0.05 + t * 0.12  # the zip leans across the chest
		hit = surface_point(jacket, Vector((x, 0.5, z)), Vector((0, -1, 0)))
		if hit:
			zip_points.append(hit + Vector((0, 0.004, 0)))
	parts.append(tube(zip_points, 0.0035, m["chrome"]))
	for side in (-1, 1):
		start = surface_point(jacket, Vector((side * 0.07, 0.5, hip.z + 0.15)), Vector((0, -1, 0)))
		end = surface_point(jacket, Vector((side * 0.15, 0.5, hip.z + 0.2)), Vector((0, -1, 0)))
		if start and end:
			parts.append(rod(start + Vector((0, 0.003, 0)), end + Vector((0, 0.003, 0)), 0.004, m["chrome"]))
	# Stand-up collar, open at the front.
	collar = torus(neck + Vector((0, -0.005, -0.03)), 0.078, 0.016, m["jacket"], axis="Z")
	collar.scale = (1.0, 1.0, 2.4)
	parts.append(subsurf(collar, 1))
	return parts


def surface_point(obj, origin, direction):
	"""Where a ray from `origin` first hits `obj`, in world space."""
	inv = obj.matrix_world.inverted()
	hit, loc, _, _ = obj.ray_cast(inv @ origin, (inv.to_3x3() @ direction).normalized())
	return obj.matrix_world @ loc if hit else None


def build_head(head, m):
	"""A bare head with short curly hair and sunglasses."""
	face = [
		("ball", head + Vector((0, 0, 0.01)), 0.1, (0.92, 1.06, 1.15)),  # skull
		("ball", head + Vector((0, 0.03, -0.06)), 0.07, (1.0, 1.05, 0.85)),  # jaw
		("cap", head + Vector((-0.04, 0.088, 0.035)), head + Vector((0.04, 0.088, 0.035)), 0.016),  # brow
		("cap", head + Vector((0, 0.1, 0.016)), head + Vector((0, 0.11, -0.022)), 0.0105),  # nose
	]
	parts = [metaball_mesh("Head", face, m["skin"], resolution=0.006)]
	for side in (-1, 1):
		ear = sphere(head + Vector((side * 0.092, -0.01, -0.005)), (0.012, 0.022, 0.032), m["skin"], segments=16, rings=8)
		parts.append(subsurf(ear, 1))
	parts.append(hair(head, m["hair"]))
	parts += sunglasses(head, m)
	return parts


def sunglasses(head, m):
	"""Squared aviators: thin gold wire frame, double bridge, and lenses that curve the reverse way (concave)."""
	parts = []
	half_w, half_h = 0.027, 0.022
	for side in (-1, 1):
		center = head + Vector((side * 0.035, 0.108, 0.012))
		outline = []
		for i in range(48):
			a = i / 48 * math.tau
			c, s_ = math.cos(a), math.sin(a)
			# Squared outline: a superellipse, with the outer bottom corner dropped like an aviator.
			x = half_w * math.copysign(abs(c) ** 0.6, c)
			z = half_h * math.copysign(abs(s_) ** 0.6, s_)
			if z < 0 and x * side > 0:
				z *= 1 + 0.25 * (x * side / half_w)
			if z < 0 and x * side < 0:
				z *= 1 - 0.3 * (-x * side / half_w) ** 2  # rises toward the nose
			outline.append((x, z))
		parts.append(lens_mesh(center, outline, side, m["lens"]))
		ring = [lens_point(center, x, z, side) for x, z in outline]
		parts.append(tube(ring + [ring[0]], 0.0014, m["gold"]))
		# Temple arm from the outer top corner back to the ear.
		hinge = lens_point(center, side * half_w, half_h * 0.7, side)
		parts.append(rod(hinge, head + Vector((side * 0.095, -0.01, 0.014)), 0.0016, m["gold"]))
	# Double bridge: a straight bar along the top and a lower bridge over the nose.
	top = [lens_point(head + Vector((side * 0.035, 0.108, 0.012)), -side * half_w * 0.75, half_h * 0.95, side) for side in (-1, 1)]
	parts.append(rod(top[0], top[1], 0.0014, m["gold"]))
	nose = [lens_point(head + Vector((side * 0.035, 0.108, 0.012)), -side * half_w, half_h * 0.35, side) for side in (-1, 1)]
	mid = (nose[0] + nose[1]) / 2 + Vector((0, 0.002, 0.004))
	parts.append(tube([nose[0], mid, nose[1]], 0.0014, m["gold"]))
	return parts


def lens_point(center, x, z, side):
	"""A point on a lens. Reverse curve: the rim sits forward of the middle, and the lens wraps a little toward the temple."""
	depth = 0.006 * ((x / 0.027) ** 2 + (z / 0.022) ** 2) - 0.012 * max(0.0, x * side) / 0.027 * abs(x * side) / 0.027
	return center + Vector((x, depth, z))


def lens_mesh(center, outline, side, mat):
	"""A lens filled from its center to the outline, as a fan of triangles."""
	rings = 6
	verts = [lens_point(center, 0, 0, side)]
	for r in range(1, rings + 1):
		t = r / rings
		verts += [lens_point(center, x * t, z * t, side) for x, z in outline]
	n = len(outline)
	faces = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
	for r in range(rings - 1):
		a, b = 1 + r * n, 1 + (r + 1) * n
		faces += [(a + i, b + i, b + (i + 1) % n, a + (i + 1) % n) for i in range(n)]
	mesh = bpy.data.meshes.new("Lens")
	mesh.from_pydata([tuple(v) for v in verts], [], faces)
	obj = bpy.data.objects.new("Lens", mesh)
	bpy.context.collection.objects.link(obj)
	return finish(obj, mat)


def hair(head, mat):
	"""A cap over the skull, cut at the hairline, with noise bumps for short curls."""
	obj = sphere(head + Vector((0, -0.01, 0.018)), (0.098, 0.114, 0.12), mat, segments=64, rings=32)
	bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
	bm = bmesh.new()
	bm.from_mesh(obj.data)
	gone = []
	for v in bm.verts:
		y, z = v.co.y, v.co.z
		# Hairline: high on the forehead, above the ears at the sides, low at the nape.
		front = max(0.0, min(1.0, (y + 0.02) / 0.09))
		line = -0.08 + front * 0.135
		if z < line:
			gone.append(v)
	bmesh.ops.delete(bm, geom=gone, context="VERTS")
	bm.to_mesh(obj.data)
	bm.free()
	subsurf(obj, 1)
	tex = bpy.data.textures.new("Curls", type="CLOUDS")
	tex.noise_basis = "VORONOI_F1"
	tex.noise_scale = 0.012
	tex.noise_depth = 1
	disp = obj.modifiers.new("Curls", "DISPLACE")
	disp.texture = tex
	disp.strength = -0.012
	disp.mid_level = 0.6
	bpy.ops.object.modifier_apply(modifier=disp.name)
	bpy.ops.object.shade_smooth()
	return obj


def metaball_mesh(name, elements, mat, resolution=0.016):
	mb = bpy.data.metaballs.new(name)
	mb.resolution = resolution
	mb.render_resolution = resolution
	mb.threshold = 0.6
	for el in elements:
		if el[0] == "ball":
			_, co, r, scale = el
			e = mb.elements.new(type="ELLIPSOID")
			e.co = co
			e.radius = r * 1.6
			e.size_x, e.size_y, e.size_z = scale
		else:
			_, a, b, r = el
			a, b = Vector(a), Vector(b)
			e = mb.elements.new(type="CAPSULE")
			e.co = (a + b) / 2
			e.radius = r * 1.6
			e.size_x = (b - a).length / 2
			e.rotation = Vector((1, 0, 0)).rotation_difference((b - a).normalized())
		e.stiffness = 2.0
	obj = bpy.data.objects.new(name, mb)
	bpy.context.collection.objects.link(obj)
	bpy.ops.object.select_all(action="DESELECT")
	obj.select_set(True)
	bpy.context.view_layer.objects.active = obj
	bpy.ops.object.convert(target="MESH")
	mesh_obj = bpy.context.active_object
	mesh_obj.data.materials.clear()
	mesh_obj.data.materials.append(mat)
	bpy.ops.object.shade_smooth()
	dec = mesh_obj.modifiers.new("Decimate", "DECIMATE")
	dec.ratio = 0.35
	bpy.ops.object.modifier_apply(modifier=dec.name)
	return mesh_obj


# --- Primitive helpers -------------------------------------------------------------


def rod(p1, p2, radius, mat, verts=20):
	p1, p2 = Vector(p1), Vector(p2)
	d = p2 - p1
	bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=d.length, location=(p1 + p2) / 2)
	obj = bpy.context.active_object
	obj.rotation_mode = "QUATERNION"
	obj.rotation_quaternion = d.to_track_quat("Z", "Y")
	return finish(obj, mat, hard=True)


def tube(points, radius, mat):
	"""A smooth bent pipe through the given points."""
	curve = bpy.data.curves.new("Tube", "CURVE")
	curve.dimensions = "3D"
	curve.bevel_depth = radius
	curve.bevel_resolution = 4
	curve.resolution_u = 10
	curve.use_fill_caps = True
	spline = curve.splines.new("BEZIER")
	spline.bezier_points.add(len(points) - 1)
	for bp, p in zip(spline.bezier_points, points):
		bp.co = p
		bp.handle_left_type = bp.handle_right_type = "AUTO"
	obj = bpy.data.objects.new("Tube", curve)
	bpy.context.collection.objects.link(obj)
	bpy.ops.object.select_all(action="DESELECT")
	obj.select_set(True)
	bpy.context.view_layer.objects.active = obj
	bpy.ops.object.convert(target="MESH")
	obj = bpy.context.active_object
	return finish(obj, mat, hard=True)


def cylinder(loc, radius, depth, mat, rot=(0, 0, 0), verts=24):
	bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
	return finish(bpy.context.active_object, mat, hard=True)


def sphere(loc, scale, mat, rot=(0, 0, 0), segments=32, rings=16):
	bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=loc, rotation=rot)
	obj = bpy.context.active_object
	obj.scale = scale
	return finish(obj, mat)


def rounded_box(loc, size, mat, rot=(0, 0, 0)):
	bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
	obj = bpy.context.active_object
	obj.scale = size
	bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
	bevel = obj.modifiers.new("Bevel", "BEVEL")
	bevel.width = min(size) * 0.3
	bevel.segments = 3
	bpy.ops.object.modifier_apply(modifier=bevel.name)
	return finish(obj, mat)


def torus(loc, major, minor, mat, axis="X", major_segments=48, minor_segments=12):
	rot = {"X": (0, math.radians(90), 0), "Y": (math.radians(90), 0, 0), "Z": (0, 0, 0)}[axis]
	bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=major_segments,
									 minor_segments=minor_segments, location=loc, rotation=rot)
	return finish(bpy.context.active_object, mat)


def flatten_bottom(obj, keep):
	"""Squash the lower part of a sphere so the tank sits on the frame."""
	for v in obj.data.vertices:
		if v.co.z < -keep * 0.5:
			v.co.z = -keep * 0.5 + (v.co.z + keep * 0.5) * 0.3


def cut_below(obj, z_world):
	"""Delete vertices below a world height (used for the open-face helmet)."""
	bm = bmesh.new()
	bm.from_mesh(obj.data)
	mw = obj.matrix_world
	bmesh.ops.delete(bm, geom=[v for v in bm.verts if (mw @ v.co).z < z_world], context="VERTS")
	bm.to_mesh(obj.data)
	bm.free()


def subsurf(obj, levels):
	bpy.ops.object.select_all(action="DESELECT")
	obj.select_set(True)
	bpy.context.view_layer.objects.active = obj
	mod = obj.modifiers.new("Subsurf", "SUBSURF")
	mod.levels = levels
	bpy.ops.object.modifier_apply(modifier=mod.name)
	bpy.ops.object.shade_smooth()
	return obj


def finish(obj, mat, hard=False):
	obj.data.materials.clear()
	obj.data.materials.append(mat)
	bpy.ops.object.select_all(action="DESELECT")
	obj.select_set(True)
	bpy.context.view_layer.objects.active = obj
	if hard:
		bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
	else:
		bpy.ops.object.shade_smooth()
	return obj


def join(parts, name):
	bpy.ops.object.select_all(action="DESELECT")
	for p in parts:
		p.select_set(True)
	bpy.context.view_layer.objects.active = parts[0]
	bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
	bpy.ops.object.join()
	obj = bpy.context.active_object
	obj.name = name
	obj.data.name = name
	# Move the origin to the world origin so joined parts keep their positions.
	bpy.context.scene.cursor.location = (0, 0, 0)
	bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
	return obj


def export(path):
	os.makedirs(os.path.dirname(path), exist_ok=True)
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True,
							  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7)
	print(f"Exported {path}")


main()
