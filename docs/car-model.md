# Own 3D car model

Put a `.glb` file into `config/www` and enter `/local/<file>.glb` in the car editor under "3D". Files in `config/www` can be opened without signing in, so only use models you may use that way.

- Format: glTF 2.0 binary (`.glb`), one scene, PBR materials. No Draco compression, meshopt is fine. Aim for less than 5 MB, 150,000 triangles and textures of 2048 px at most.
- Orientation: Y up, front towards +Z, left side of the car towards +X. Size and position are adapted.
- Parts that should move are separate objects with these names. Everything else stays still.

| Name | Part | Origin of the object |
| --- | --- | --- |
| `doorFL` `doorFR` `doorRL` `doorRR` | doors, F front, R rear, L left, R right | on the hinge line, at the front edge of the door |
| `winFL` `winFR` `winRL` `winRR` | side windows | anywhere, they slide down |
| `hood` | bonnet | hinge at the windscreen |
| `hatch` | tailgate or boot lid | hinge at the upper edge |
| `cover` `top1` `top2` | convertible: lid, front and rear part of the soft top | hinges of each part |
| `wheelFL` `wheelFR` `wheelRL` `wheelRR` | wheels | centre of the wheel, axle along X |

All objects need rotation 0 when closed.
