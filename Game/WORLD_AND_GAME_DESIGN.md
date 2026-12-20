# Cozy Island — World & Game Design

> **Version** · Phase 1 / World Remake  
> **Baseline** · `cf9ebd14`  
> **Target** · Zero-build Three.js ES modules, desktop and mobile  
> **Design principle** · A beautiful place to spend time, with delightful things to discover.

Cozy Island should feel like a miniature vacation destination. Walking through it, flying over a garden, finding a particularly beautiful view, and visiting a friend should be enjoyable even when there is no active quest.

The first release establishes the island, movement, camera, visual identity, and extension contracts. Future content should make this same place progressively more interesting.

## Release charter

| | (A) Build Now (v1) | (B) Future Agent Vision |
|---|---|---|
| Movement | Responsive locomotion, jumping, gliding, hovering | Specialized traversal and environmental interactions |
| Camera | Reliable, beautifully composed fixed-angle camera | Optional orbit and dedicated photography |
| World | One handcrafted island with four connected districts | Additional districts and destination islands |
| Presentation | Authored terrain, verified scenery, atmospheric lighting | Weather, seasonal transformations, richer ambience |
| Content | Preserve existing activities, quests, decorating and packs | Six independent content lanes |
| Architecture | Stable spatial, lifecycle and gameplay contracts | Independently developed feature packs |

**Explicit v1 exclusions** — Combat, stamina, hunger, skill trees, procedural world generation, elaborate crafting economies, swimming, vehicle physics, free-flight simulation, dynamic weather and additional progression currencies.

---

# 1. Game Design — Movement, Collision, Camera & Extensibility

## (A) Build Now (v1)

### 1.1 Movement identity

Cinnamoroll should feel light, responsive and slightly buoyant. The player should enjoy moving between two nearby landmarks without needing a reward at either end.

Retain the existing walking, jogging and ear-powered flying identity. Replace the current binary flight toggle and ground snapping with a small, deterministic locomotion simulation.

### 1.2 Controls

| Action | Desktop | Mobile / touch |
|---|---|---|
| Walk | WASD / arrows | Tap ground or drag to steer |
| Jog | Hold Shift | Outer 75–100% of steering range or distant tap destination |
| Jump | Press Space | Press Jump |
| Glide | Hold Space through jump | Hold Jump |
| Sustained hover / fly | Double-tap Space | Double-tap Jump |
| Descend from sustained flight | Press Space again | Press Land |
| Interact | E / Enter | Tap interactable or context button |
| Dance | F | Existing emote interface |
| Placement rotation | R | Existing placement controls |

Preserve existing menu shortcuts and tap-to-walk behavior.

**Mobile input rules**

- Reuse `#btnFly` as the contextual Jump / Glide / Land button.
- Preserve the five-button dock and its visual hierarchy.
- Give the movement action a minimum **60 × 60 CSS px** target. All other targets remain at least 44 × 44 px.
- Trigger jumping on `pointerdown`, without waiting for click or release.
- Retain the existing 18 px steering threshold and use a 64 px maximum virtual steering radius.
- Track steering and action pointers independently using pointer IDs and pointer capture.
- A finger holding movement must never prevent another finger from jumping.
- UI events cannot initiate ground movement. Clear held input on pointer cancellation, lost focus, modal opening and area changes.

Distant tap-to-walk retains the existing 4.2 m jogging threshold. Cancel the destination when manual steering begins or movement remains blocked for 350 ms.

### 1.3 Locomotion tuning

All world distances are meters. Simulation time is seconds.

| Parameter | v1 value |
|---|---:|
| Walk speed | 3.35 m/s |
| Jog speed | 5.45 m/s |
| Fly speed | 6.40 m/s |
| Glide speed cap | 5.80 m/s |
| Ground acceleration | 32 m/s² |
| Ground braking | 40 m/s² |
| Air acceleration | 18 m/s² |
| Flight acceleration / braking | 24 / 28 m/s² |
| Jump impulse | 6.00 m/s |
| Gravity | 18.00 m/s² |
| Terminal fall speed | 12.00 m/s |
| Glide descent speed | 1.50 m/s |
| Coyote time | 110 ms |
| Jump buffer | 130 ms |
| Glide hold threshold | 180 ms |
| Double-tap window | 300 ms |
| Hover clearance | 0.68 m |
| Player collision radius | 0.54 m |
| Player collision height | 1.40 m |
| Maximum walkable slope | 35° |
| Maximum automatic step | 0.22 m |
| Ground adhesion distance | 0.16 m |

A normal jump reaches **1.00 m** above takeoff after **0.333 s** and returns to level ground after approximately **0.667 s**. A jogging jump covers approximately **3.63 m**.

Use normalized input vectors and bounded velocity changes. Diagonal movement must have the same maximum speed as cardinal movement.

Run physics at a fixed **1/120 s** timestep using an accumulator. Clamp incoming frame time to 100 ms and interpolate rendered transforms between simulation states.

### 1.4 Locomotion state machine

```text
GROUNDED ── jump ────────────────► RISING
    ▲                                 │
    │                              apex
    │                                 ▼
    ├── ground contact ◄────────── FALLING
    │                                 │
    │                            held jump
    │                                 ▼
    ├── ground contact ◄────────── GLIDING
    │                                 │
    │                           double-tap
    │                                 ▼
    └── land ◄── FALLING ◄──────── HOVERING
```

| State | Behavior |
|---|---|
| `GROUNDED` | Follow terrain, accelerate quickly, accept jump and buffered input. |
| `RISING` | Apply jump impulse once and integrate gravity. Preserve horizontal momentum. |
| `FALLING` | Apply gravity until landing, gliding or flight activation. |
| `GLIDING` | Ease vertical velocity toward −1.50 m/s while held. Release returns to falling. |
| `HOVERING` | Maintain terrain-relative clearance, allow full horizontal flight control, remain active until cancelled. |

**Transition rules**

1. A valid first press jumps immediately. Double-tap detection never delays takeoff.
2. Holding through the apex enters glide once the hold threshold has elapsed.
3. Holding while falling also enters glide.
4. A second distinct press within 300 ms activates sustained flight from rising, falling or gliding.
5. Sustained flight eases toward local ground height plus 0.68 m. Limit ascent to 3.8 m/s and descent to 2.8 m/s.
6. A later press cancels sustained flight and starts a controlled descent.
7. Consume jump buffers once. A flight-toggle press cannot also queue a landing jump.
8. Landing resets airborne transition flags. Standing still while hovering remains supported.

Preserve the characteristic visual bob at `sin(t * 3.2) * 0.08`. Apply it to the visual holder only.

Flight is unlimited. There is no stamina meter, fuel system or arbitrary forced landing timer.

Inside `cottage_interior`, allow walking and jogging. Disable jump and flight while decorating or where the room ceiling would intersect the character.

### 1.5 Animation direction

Use the 16 verified clips. The skeleton remains unchanged.

| Gameplay state | Animation |
|---|---|
| Standing | `Cinnamoroll_Idle` |
| Generic idle fallback | `Idle` |
| Walking | `Walk` |
| Jogging | `Jog` |
| Jump ascent | `Cinnamoroll_FloatIdle` with procedural anticipation and pitch |
| Falling | `Cinnamoroll_FloatIdle` |
| Gliding | `Cinnamoroll_FlySlow` |
| Stationary hovering | `Cinnamoroll_FloatIdle` |
| Slow flight | `Cinnamoroll_FlySlow` |
| Fast flight | `Cinnamoroll_FastFly` |
| Social interactions | `Cinnamoroll_Wave`, `Cinnamoroll_Laugh` |
| Reward feedback | `Cinnamoroll_Celebrate` |
| Performances | `Cinnamoroll_Dance`, `Cinnamoroll_Hula`, `Cinnamoroll_Singing` |
| Rest and food | `Cinnamoroll_SitIdle`, `Cinnamoroll_Sleeping`, `Cinnamoroll_Eating` |

There is no verified Jump clip.

Create the missing jump character through restrained procedural animation on `visualHolder`.

- Takeoff squash to `0.95` vertical scale over 60 ms.
- Stretch to `1.04` during ascent, returning to neutral near the apex.
- Glide forward pitch up to 9°.
- Bank up to 7° during flight turns.
- Landing compression proportional to impact speed, capped at 7%.
- Standard locomotion crossfade of 120 ms. Air transitions use 90–160 ms.
- Rotate toward movement with a maximum turn rate of 720°/s.

Keep visual offsets separate from the authoritative physics transform, ground contact and interaction position.

### 1.6 Terrain and grounding

The world needs one authoritative surface contract.

```js
areaEnv.getGroundHeight(x, z)
areaEnv.getGroundNormal(x, z)
areaEnv.isWalkable(x, z)
areaEnv.getSurfaceType(x, z)
```

Both rendering and gameplay consume the same terrain definition.

- Build terrain from authored elevation data, path profiles and shoreline masks.
- Sample the same triangles used by the rendered terrain using barycentric interpolation.
- Resolve walkable bridge decks and platforms before underlying terrain.
- Return an explicit invalid result outside the supported world.
- Treat `player.position.y` as foot height.
- Recalculate ground height after horizontal collision resolution.

Grounded characters adhere to descending slopes within 0.16 m. Larger drops initiate falling with coyote time.

Project desired ground movement onto the walkable tangent plane and normalize to the requested surface speed. Reject uphill motion exceeding 35° or a discontinuous step exceeding 0.22 m. Preserve lateral motion along the rejected boundary.

Primary walking routes should remain under **15°**. The 35° limit is a safety ceiling.

### 1.7 Collision architecture

Replace single-pass circle pushout with a small horizontal collision solver.

Support three primitives.

```js
{ id, type: 'circle', x, z, r }

{ id, type: 'box', x, z, halfX, halfZ, yaw }

{ id, type: 'segment', ax, az, bx, bz, radius }
```

Each may additionally declare:

```js
{
  minY: 0,
  maxY: 1.2,
  blocksFlight: true,
  ownerId: '...',
  enabled: true
}
```

Vertical bounds are absolute world heights. Existing circular colliders remain valid through an adapter.

| Object | Preferred collider |
|---|---|
| Tree or lamp | Trunk-sized circle |
| Cottage or large structure | Oriented box or perimeter segments |
| Fence | Rounded segment |
| Bridge railing | Continuous segment |
| Bench | Oriented box |
| Rock | Circle or small compound shape |
| Flowers and loose decorations | None |
| Shoreline boundary | Continuous rounded segments |
| NPC | Authored personal-space circle |

**Solver requirements**

1. Collect nearby colliders using a uniform spatial grid with 4 m cells.
2. Expand static shapes by the player radius.
3. Sweep the intended displacement against nearby shapes.
4. Advance to the earliest contact, retaining a 0.002 m separation.
5. Remove the inward component of remaining movement and velocity.
6. Repeat against additional contacts for up to six iterations.
7. Resolve initial penetrations separately using minimum translation vectors.
8. Process equal-time contacts in stable collider-ID order.

For a contact normal `n` and remaining movement `d`:

```js
d -= n * Math.min(0, dot(d, n))
```

Use rounded box corners and segment endcaps. Adjacent fence pieces should share endpoints and collision geometry.

Two nonparallel blocking normals may legitimately stop movement in a corner. The player must be able to reverse out immediately.

**Flight collision policy**

- Buildings, substantial trunks, cliff walls and world boundaries remain solid.
- Low fences and small props may be cleared when feet exceed their authored upper bound by 0.05 m and `blocksFlight` permits passage.
- Prevent descent into occupied solid volumes. Remain above a valid support surface or move back to the last valid landing position.
- Water outside authored shallow-edge and bridge surfaces remains inaccessible in v1.

Maintain a last-valid-grounded position for recovery from invalid terrain queries or numerical failure.

### 1.8 Camera direction

**Ship fixed-yaw cozy framing in v1.**

The island should be composed like a series of illustrated postcards. A stable viewing direction makes landmarks, terrain silhouettes, touch steering and spatial memory substantially easier to design.

Preserve the existing camera modes and their identity.

| Mode | Camera offset XYZ | Look target offset XYZ | Vertical FOV |
|---|---|---|---:|
| Cozy | `(0, 8.4, 11.6)` | `(0, 0.45, -1.65)` | 37° |
| Close | `(0, 5.4, 7.6)` | `(0, 0.60, -0.55)` | 37° |
| Scenic | `(0, 11.4, 15.2)` | `(0, 0.30, -2.10)` | 37° |
| Interior | `(0, 6.4, 8.8)` | Room-centered | 37° |

Retain `near = 0.1` and `far = 140`.

#### Follow behavior

Use independent, frame-rate-independent damping.

```js
alpha = 1 - Math.exp(-lambda * dt)
```

| Channel | Lambda |
|---|---:|
| Horizontal tracking | 7.5 |
| Terrain elevation | 5.5 |
| Player airborne displacement | 3.5 |
| Look-ahead | 4.5 |
| Camera obstruction recovery | 4.0 |
| Camera obstruction approach | 18.0 |

- Anchor vertical tracking to ground elevation plus 35% of airborne displacement.
- Add up to 0.85 m of movement look-ahead.
- Sample terrain 3 m forward and behind the target.
- Adjust pitch by up to ±6° according to the local elevation gradient.
- Smooth pitch independently. Avoid camera movement from individual terrain triangles.
- Snap to the correct camera pose on teleport, area entry and fresh spawn.
- Blend camera-mode changes over approximately 350 ms.

#### Occlusion management

Cast from the player’s upper body toward the desired camera position using a 0.30 m camera collision radius.

1. Fade intervening foliage, canopies and decorative occluders toward 20% opacity.
2. Fade designated foreground cottage roof sections when appropriate.
3. Shorten the camera boom against genuinely solid geometry.
4. Preserve at least 3.2 m of camera distance where geometry allows.
5. Restore normal framing smoothly after clearance.

Use independent fade materials or a per-instance shader parameter. Never change a shared template material globally.

#### Portrait adaptation

For aspect ratios below `0.75`:

- Increase boom distance continuously up to approximately 20%.
- Increase vertical FOV gradually to a maximum of 42°.
- Reduce forward look-ahead by 30%.
- Keep player feet around 60–66% of viewport height.
- Preserve the central playable region between the existing top controls and bottom dock.
- Target an ear span occupying 40–60% of screen width in Cozy mode.

Calculate the final framing using projected character bounds, including ears.

### 1.9 Engine boundaries

Keep all gameplay rules independent of Three.js and browser APIs.

| Proposed module | Responsibility |
|---|---|
| `Game/core/locomotion.js` | Fixed-step movement and state transitions |
| `Game/core/collision.js` | Primitive queries, sweeps and sliding |
| `Game/core/terrain.js` | Surface sampling and walkability |
| `Game/core/plots.js` | Plot definitions, validation and claims |
| `Game/world/character.js` | Character visuals and animation |
| `Game/world/camera_rig.js` | Camera tracking and occlusion |
| `Game/world/area_manager.js` | Area lifecycle, environmental assembly and plot instantiation |
| `Game/content/areas_manifest.js` | Declarative world data |
| `Game/main.js` | Input routing and composition |

Follow the existing repository's actual module locations where they differ. Avoid unnecessary file moves.

A movement step accepts plain data.

```js
stepLocomotion(state, input, environment, dt)
```

It produces updated state and discrete gameplay events.

```text
jumpStarted
glideStarted
flightStarted
landed
surfaceChanged
districtEntered
```

Feature packs may observe events, register interactables and request scoped movement restrictions. They must not replace the player update loop, write arbitrary player coordinates every frame or install global input handlers.

### 1.10 PR #2 follow-ups

Complete these alongside the foundational work.

- **`Game/ARCHITECTURE.md`** — Replace `python scripts/asset_catalog.py index --refresh` with `python scripts/asset_catalog.py index`. Indexing is already incremental.
- **`Game/main.js`** — Centralize save replacement. After import or reset, ensure `gameState`, `clock.data` and `features.saveData` reference the same current save object. Prefer a live getter for `features.saveData` where the registry permits it.

Add reset and import regression tests that mutate pack progress and verify persistence against the replacement save.

## (B) Future Agent Vision

Future mechanics should build upon the movement, terrain and interaction contracts.

| Extension | Existing foundation |
|---|---|
| Flower-powered updrafts | Airborne state and scoped vertical impulses |
| Wind currents | Additive environmental movement forces |
| Stepping-stone trails | Authored walkable surfaces |
| Picnic or fishing spots | Interaction anchors and temporary movement restrictions |
| Companion following | Surface queries and collision sweeps |
| Swimming | Additional surface type and locomotion state |
| Photo mode | Camera target and framing overrides |
| Optional yaw orbit | Camera rig with camera-relative input conversion |

Player-controlled orbit belongs in a later camera feature. Introduce it first in photography mode, then evaluate gameplay orbit against mobile usability, scenery backsides and occlusion behavior.

Avoid introducing speculative systems before a specific feature needs them.

---

# 2. World Design — Cloudberry Island

## (A) Build Now (v1)

### 2.1 One island, four districts

Replace both starter discs with **one contiguous, handcrafted multi-biome island**.

The player should be able to leave the cottage, cross a little wooden bridge, visit Hello Kitty at the beach, climb through the gardens and return home without a loading transition.

Keep `cottage_interior` as a separate area.

| Concept | Identifier |
|---|---|
| Outdoor area | `cloudberry_cove` |
| Home district | `cloudberry_cove` |
| Garden district | `blossom_garden` |
| Elevated district | `cloudrest_heights` |
| Beach district | `starlight_beach` |
| Indoor area | `cottage_interior` |

`areaId` identifies the loaded environment. `districtId` identifies the local neighborhood.

Maintaining `cloudberry_cove` as the outdoor area ID minimizes disruption to existing pack registration. Convert beach-specific destination and content checks to district-aware queries.

**Why this scales**

- A continuous island creates meaningful walks and recognizable spatial relationships.
- Each district owns a distinct palette, landmark, terrain profile and expansion inventory.
- New features can occupy existing scenic spaces without creating disconnected activity rooms.
- Additional islands remain possible through the existing area lifecycle.
- The core outdoor map can remain compact enough for mobile rendering.

Old starter-island saves require no compatibility layer. Introduce a new world-layout version and initialize an appropriate fresh world state for incompatible layouts.

### 2.2 Island plan

Coordinates use `+X` east, `-Z` north and `+Y` up. The default camera looks toward the north.

Water level is `Y = 0`.

```text
                              NORTH
                                ↑

              CLOUDREST HEIGHTS
           Gazebo · high meadow · overlook
                  ╱                    ╲
                 ╱                      ╲
       BLOSSOM GARDEN                 Coastal descent
       Pond · orchard                       │
             │                              │
             │      Cottage                 │
             └──── Home plaza ─── Bridge ── Beach ── Pier
                    │                        │
                Music nook               Tide pools
                    │                    Star clearing
                Soft shoreline

                                ↓
                              SOUTH
```

The principal route is a loop. The bridge is the memorable short route between home and beach. The upper path offers an alternative scenic journey.

### 2.3 Terrain authoring plan

Start from a smooth union of three authored land masses.

| Land mass | Center XZ | Ellipse radii XZ |
|---|---|---|
| Western meadow | `(-4, -1)` | `(14, 16)` |
| Northern ridge | `(1, -13)` | `(22, 8)` |
| Eastern beach | `(22, 2)` | `(10, 14)` |

Use smooth blending around overlaps, then sculpt the coastline with a small number of deterministic control points.

Carve an inlet between the meadow and beach, running north from the southern shoreline to approximately `Z = -5`. At the bridge crossing, its banks lie near `X = 8` and `X = 15.34`.

Preserve the northern land connection.

The resulting island spans approximately **50 × 37 m** before offshore details and the pier.

#### Elevation anchors

| Location | XZ | Ground Y |
|---|---|---:|
| Cottage footprint | `(0, -5.8)` | 1.60 |
| Home spawn | `(0, 4)` | 1.60 |
| Plaza center | `(0, 1)` | 1.60 |
| West garden entrance | `(-10, 2)` | 2.50 |
| Upper garden path | `(-11, -11)` | 4.50 |
| Heights gazebo | `(-11, -16)` | 4.50 |
| Ridge midpoint | `(2, -12)` | 3.40 |
| Coastal descent | `(18, -9)` | 2.00 |
| Western bridge landing | `(8, 3)` | 1.00 |
| Eastern bridge landing | `(15.34, 3)` | 1.00 |
| Beach center | `(22, 3)` | 0.55 |
| Beach activity clearing | `(22, 7.5)` | 0.55 |
| Wet sand | Authored shoreline | 0.08–0.18 |

Treat these as design targets for the new terrain. Preserve flat support pads beneath structures, NPCs and claimed plots.

Use a 0.25–0.40 m terrain sampling interval in playable areas. Refine near paths, water edges and bridge seams where required.

Author paths as splines with elevation profiles and feather their influence into the surrounding terrain.

| Route | Clear walking width |
|---|---:|
| Home plaza promenade | 3.2 m |
| Main island loop | 2.8 m |
| Garden paths | 2.2 m |
| Bridge and boardwalk | ≥2.2 m |
| Scenic side paths | ≥1.8 m |
| Doorway approach | ≥2.0 m |

Every main destination is reachable by ordinary walking.

### 2.4 District art direction and verified asset kit

Only the following verified HKIA environmental slugs are approved for this initial art pass. Retain the procedural cottage and custom terrain.

#### Cloudberry Cove — Home

**Mood** — Strawberry cream, mint, pale yellow, warm wood and soft cottage lights.

| Asset | Placement and purpose |
|---|---|
| `cherrytree_adult` | Blossom canopy framing the cottage |
| `appletree_adult` | Green canopy balancing the pink trees |
| `meadow_bench` | Home-path seating |
| `cottage_lamp` | Cottage entrance and path junction |
| `cinnamoroll_planter` | Cottage steps |
| `cinnamoroll_sign` | Home plaza wayfinding |
| `bb_flower_box` | Cottage garden boundary |
| `bb_foliage_bush_var01` | Low planting around architecture |
| `flower_daisy_bloom` | Small path-edge accents |
| `crafted_tropicalmusicbox` | Optional music nook pack |

Preserve the mushroom cottage, heart mailbox, characteristic mint door and pink scalloped roof.

The cottage remains the home district’s dominant landmark.

#### Blossom Garden — The western orchard

**Mood** — Layered blossom petals, rose stone, apple green and sheltered paths.

| Asset | Placement and purpose |
|---|---|
| `decor_spri24_sakurapond` | Garden focal point near `(-14, -4)` |
| `decor_jamj26_well` | Secondary garden accent |
| `decor_teagarden_swingingbench` | Quiet seating beneath trees |
| `decor_teagarden_stonefence_module` | Short retaining and garden boundaries |
| `cherrytree_adult` | Blossom groups |
| `appletree_adult` | Orchard groups |
| `gm_tree_large` | Lightweight background woodland |
| `decor_days24_lantern` | Low evening lights |
| `bb_foliage_rockmid_01` | Terrace bases and pond framing |

Create a winding ascent through the orchard toward the upper district. The pond should emerge gradually from behind foliage.

#### Cloudrest Heights — The northern overlook

**Mood** — Cool cream, airy lavender, pale aqua and distant ocean blue.

| Asset | Placement and purpose |
|---|---|
| `decor_ccourt_gazebo` | Principal elevated landmark near `(-11, -16)` |
| `decor_cloud_tree_pink` | Summit framing |
| `decor_cloud_tree_aqua` | Cool color contrast |
| `decor_ccourt_bench` | Lookout seating |
| `decor_ccourt_star` | Restrained crystal accent |
| `decor_cloud_floorstar_pink` | Optional scenic ground marker |
| `bb_lantern_visual` | Ridge entrances |
| `bb_foliage_rockmid_01` | Cliff silhouettes |

The gazebo should be visible during the garden ascent. Keep the ocean-facing side of the overlook open.

#### Starlight Beach — The eastern shore

**Mood** — Peach sand, turquoise water, coral accents and warm coastal lights.

| Asset | Placement and purpose |
|---|---|
| `gm_tree_palm_l_alive` | Distant beach silhouette |
| `gm_tree_palm_m_alive` | Primary palm groups |
| `gm_tree_palm_s_alive` | Small foreground palms |
| `bb_dock_walkwaywood_var01` | Bridge and pier decking |
| `decor_coastal_lampstanding` | Boardwalk lights |
| `bb_lantern_visual` | Pier entrance |
| `bb_foliage_rockmid_01` | Shore outcrops and tide pools |
| `seashell` | Collectible and beach detail |
| `sanddollar` | Collectible and beach detail |
| `starfish` | Collectible and beach detail |
| `starpickupvisual` | Existing `star_catch` pickups |
| `stardustpickupvisual` | Restrained collection feedback |

Reserve the southern beach for the existing activity. Keep its immediate surroundings free of large trunks and distracting scenery.

### 2.5 Bridge and pier construction

Use `bb_dock_walkwaywood_var01` as the primary transport module.

Measured dimensions are `2.99 × 0.42 × 3.67 m`.

For the east–west inlet bridge:

| Module | Center XZ | Yaw |
|---|---|---:|
| Western deck | `(9.835, 3)` | `π / 2` |
| Eastern deck | `(13.505, 3)` | `π / 2` |

The resulting nominal bridge length is 7.34 m.

- Align the actual top walking surface to `Y = 1.00`.
- Author a continuous logical deck across the full crossing.
- Join both ends to feathered terrain ramps.
- Place continuous side colliders outside a minimum 2.2 m clear corridor.
- Hide unavoidable visual seams with short timber joining strips.
- Continue the same visual language into a short beach pier near `(30, 3)`.

Do not infer walking height from the normalized model origin. Measure the deck’s local surface offset separately.

`decor_spri24_bridge_large` and `decor_teagarden_stonebridge` are verified alternatives for future garden crossings. Their arched surfaces require dedicated walk profiles.

Reserve `ct_dock` and `gm_bridge_new` for later destination-scale construction. Their deep structural geometry and large footprints require deliberate terrain integration.

### 2.6 AssetManager scale normalization

**Fix pickup normalization before placing new scenery.**

The current height-based normalization expands the flat seashell to approximately 1.84 m wide.

Introduce explicit sizing modes in `Game/core/assets.js`.

```js
{
  slug: 'seashell',
  sizing: {
    mode: 'footprint',
    target: 0.38,
    maxHeight: 0.18
  }
}
```

| Mode | Uniform scale |
|---|---|
| `height` | `target / H` |
| `width` | `target / W` |
| `footprint` | `target / max(W, D)` |
| `maxDimension` | `target / max(W, H, D)` |
| `native` | `1` |
| `uniform` | Explicit authored multiplier |

Measure transformed template bounds after normalization and before applying per-instance scale.

```js
function computeUniformScale(size, sizing) {
  const { x: w, y: h, z: d } = size

  const dimensions = {
    height: h,
    width: w,
    footprint: Math.max(w, d),
    maxDimension: Math.max(w, h, d)
  }

  if (sizing.mode === 'native') return 1
  if (sizing.mode === 'uniform') return sizing.target

  const basis = dimensions[sizing.mode]

  if (!Number.isFinite(basis) || basis <= 1e-6) {
    throw new Error('Invalid prop sizing basis')
  }

  let scale = sizing.target / basis

  if (sizing.maxHeight != null && h > 1e-6) {
    scale = Math.min(scale, sizing.maxHeight / h)
  }

  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Invalid prop scale')
  }

  return scale
}
```

Reject invalid configurations during content validation. Use the registered procedural fallback if runtime mesh bounds are unusable.

#### Canonical pickup sizing

| Slug | Measured dimensions | Rule | Approx. scale |
|---|---|---|---:|
| `seashell` | `0.552 × 0.126 × 0.552` | Footprint 0.38 m | 0.6884 |
| `sanddollar` | `0.614 × 0.161 × 0.605` | Footprint 0.34 m | 0.5537 |
| `starfish` | `0.007 × 0.007 × 0.001` | Maximum dimension 0.36 m | 51.4286 |
| `cinnamon_roll` | `1.114 × 0.369 × 1.134` | Footprint 0.38 m | 0.3351 |
| `starpickupvisual` | `0.746 × 0.721 × 0.239` | Maximum dimension 0.44 m | 0.5898 |
| `stardustpickupvisual` | `0.438 × 0.602 × 0.438` | Maximum dimension 0.26 m | 0.4319 |

Use actual measured bounds at runtime. The table is the acceptance reference for the supplied measurements.

For `starfish`, orient the shallow dimension vertically when placing it flat on sand. Recompute the oriented bounding box and adjust the base to ground level after rotation.

Never silently clamp legitimate large correction factors such as the starfish’s approximately 51× multiplier.

Additional rules:

- Preserve uniform scaling and source proportions.
- Keep cached templates immutable.
- Normalize both extracted and procedural assets through the same sizing contract.
- Use separate interaction radii. Small pickups should still be easy to collect.
- Keep collectible ground lift around 0.02–0.05 m.
- Reserve bobbing for active collectible feedback.
- Ground scenery automatically through `getGroundHeight()` unless a dedicated structural anchor is specified.

### 2.7 Named Expansion Plots

**Every substantial future feature receives a curated scenic location.**

A feature pack requests a named plot and describes its local arrangement. The world owns placement, elevation, clearance and surrounding scenery.

#### Proposed manifest schema

Define plot data in `Game/content/areas_manifest.js`.

```js
{
  plotId: 'cove.music_nook',
  districtId: 'cloudberry_cove',

  x: 3.2,
  z: 7.4,
  radius: 1.65,

  ground: {
    rule: 'terrain',
    offset: 0,
    maxSlopeDeg: 3,
    maxHeightDelta: 0.06
  },

  facingYaw: -Math.PI / 2,

  theme: 'cottage-garden',
  tags: ['music', 'small-shrine', 'quiet'],

  clearance: {
    outerMargin: 0.60,
    maxHeight: 2.20,
    approachWidth: 1.80,
    approachDepth: 2.20,
    interactionDistance: 1.55
  },

  reserved: {
    owner: 'pack.tropical_music_box',
    permanent: true,
    allowCoreScenery: false
  }
}
```

All distances are meters. Yaw is radians about `+Y`, with local `+Z` as the plot’s facing direction.

Supported ground rules:

| Rule | Behavior |
|---|---|
| `terrain` | Sample authoritative terrain at placement |
| `surface` | Resolve a named platform or deck |
| `fixed` | Use a validated, explicitly authored elevation |

Terrain plots require a suitably level authored pad. Runtime plot claims must never deform terrain to accommodate an oversized feature.

#### Initial plot inventory

These coordinates are proposed world-authoring anchors. Validate them against final terrain and collision data before release.

| Plot ID | Center XZ | Radius | Target Y | Facing yaw | Theme |
|---|---|---:|---:|---:|---|
| `cove.music_nook` | `(3.2, 7.4)` | 1.65 | 1.60 | `−π/2` | Music shrine |
| `garden.picnic` | `(-10, 7)` | 2.25 | 2.50 | `π` | Picnic and social |
| `heights.stargazer` | `(3, -16.5)` | 1.80 | 3.40 | `0` | Scenic lookout |
| `beach.shell_stage` | `(27, -3)` | 2.00 | 0.55 | `−π/2` | Coastal activity |

Reserve an additional 0.60 m outer margin around every plot.

Author unobstructed connections from each approach to the nearest public path. Unclaimed plots should read as attractive natural clearings.

#### AreaManager API

Expose the following through `area_manager.js` and a scoped pack context.

```js
areaManager.listPlots({ districtId, tags })
areaManager.getPlot(plotId)

areaManager.claimPlot({
  plotId,
  ownerId,
  footprintRadius,
  height,
  tags
})

areaManager.releasePlot(plotId, ownerId)
```

A successful claim returns a scoped placement handle.

```js
{
  plotId,
  districtId,
  origin,
  facingYaw,

  toWorld(localX, localZ),
  groundAt(localX, localZ),

  placeProp(spec),
  addCollider(spec),
  addInteractable(spec),

  dispose()
}
```

The handle transforms local coordinates into world coordinates.

```js
worldX = origin.x + localX * cosYaw + localZ * sinYaw
worldZ = origin.z - localX * sinYaw + localZ * cosYaw
```

All placement operations validate bounds before committing resources.

**Claim invariants**

- Plot IDs are unique within the world.
- A plot accepts at most one active owner.
- Reserved plots accept only their designated owner.
- An owner may acquire its own existing claim idempotently.
- Validate tag compatibility, geometry footprint, maximum height and approach clearance.
- Reject claims exceeding the plot’s usable radius.
- Resolve simultaneous requests in deterministic registration order, with explicit reservations taking priority.
- A failed claim produces a descriptive content error and leaves no partial registration.
- Releasing a claim removes every associated object, collider, interaction, listener and scheduled callback.
- Pack disablement never leaves behind invisible obstacles or inaccessible quest markers.
- Save data stores stable plot and feature IDs, never derived world coordinates.

Core scenery placement must exclude the reserved plot envelope and approach corridor before foliage and prop generation.

### 2.8 Exact music box migration

Migrate `Game/content/packs/tropical_music_box.js` from its hardcoded `(2.45, 2.65)` placement to `cove.music_nook`.

Retain all public content identifiers.

| Contract | Existing ID |
|---|---|
| Pack | `pack.tropical_music_box` |
| Item | `tmb.tropical_music_box` |
| Quest | `tmb.sound_of_the_cove` |
| Activity | `tmb.melody_chime` |
| Outdoor area | `cloudberry_cove` |
| New plot | `cove.music_nook` |
| Prop | `crafted_tropicalmusicbox` |

The existing area hook should use this proposed placement pattern.

```js
function mountMusicBox(ctx) {
  const plot = ctx.areaManager.claimPlot({
    plotId: 'cove.music_nook',
    ownerId: 'pack.tropical_music_box',
    footprintRadius: 0.75,
    height: 1.10,
    tags: ['music']
  })

  plot.placeProp({
    slug: 'crafted_tropicalmusicbox',
    localX: 0,
    localZ: 0,
    sizing: { mode: 'height', target: 0.92 }
  })

  plot.addCollider({
    type: 'circle',
    localX: 0,
    localZ: 0,
    r: 0.38,
    blocksFlight: false,
    height: 0.92
  })

  plot.addInteractable({
    id: 'tmb.music_box_shrine',
    localX: 0,
    localZ: 0,
    radius: 1.80,
    activityId: 'tmb.melody_chime'
  })

  return () => plot.dispose()
}
```

Adapt the interaction callback to the existing activity and quest dispatch contracts.

The music box center becomes `(3.2, 7.4)`. Its designated interaction approach is `(1.65, 7.4)`.

With `?disable=pack.tropical_music_box`, the plot remains a quiet garden clearing. No shrine, collision, quest, activity or pack-specific UI survives.

### 2.9 Existing content continuity

| NPC | District | Proposed XZ | Existing scale | Quest |
|---|---|---|---:|---|
| `pekkle` | Cloudberry Cove | `(4.15, -0.65)` | 1.28 | `pekkle_cloudberries` |
| `mymelody` | Cloudberry Cove | `(-5.3, 4.9)` | 1.22 | `mymelody_decorate` |
| `hellokitty` | Starlight Beach | `(19.2, 1.4)` | 1.22 | `hellokitty_shells` |
| `pompompurin` | Starlight Beach | `(25.6, 2.6)` | 1.18 | `pompom_starcatch` |

Beach NPC positions preserve their approximate relationship to the relocated beach center at `(22, 3)`.

Additional continuity requirements:

- Re-author cloudberry pickup positions along accessible orchard and cove paths.
- Keep shell collection on accessible sand.
- Preserve existing quest IDs, completion conditions, dialogue and rewards.
- Recenter `star_catch` on `(22, 7.5)` with a clear playable radius of 4.25 m.
- Replace activity octahedrons with `starpickupvisual`.
- Preserve the activity’s existing scoring and timing.
- Keep Explore destinations for home and beach, resolving them to safe outdoor arrival anchors.
- Allow ordinary walking between their districts.
- Preserve `cottage_interior` dimensions of 9.4 × 8.4 m, existing furniture placement and open-front composition.
- Anchor cottage entry to the actual door threshold and author a separate clear exterior return point.
- Maintain clock continuity and active quest progression during area changes.

## (B) Future Agent Vision

The outdoor world becomes a collection of individually authored neighborhoods.

| Expansion | Candidate verified assets | Spatial requirement |
|---|---|---|
| Festival meadow | `eventstand_luckandlanterns_visual`, `bday_cinnamoroll_balloonsthemed` | Dedicated large plaza |
| Garden tea court | `decor_teagarden_fountain`, `decor_teagarden_stonebridge_rose` | Water garden and level seating |
| Cloud wishing plaza | `fwishingwell_cloudisland_visual`, `decor_cloud_twinstar` | Wide elevated terrace |
| Storybook farm | `decor_jamj26_windmill`, `decor_jamj26_well` | Windmill silhouette and orchard |
| Meadow gathering space | `me_gazebo` | Approximately 10 m clear diameter |
| Harbor destination | `ct_dock`, `gm_bridge_new` | Dedicated shoreline and deep structural foundations |

Future world changes should add district manifests, route connections and new named plots.

Use an actual area transition when a destination requires an independent environment, substantial rendering resources or fundamentally different gameplay rules.

---

# 3. World Polish — Making It Beautiful

## (A) Build Now (v1)

### 3.1 Baseline visual critique

#### `cove_overview.png`

**Keep**

- Cinnamoroll’s appealing proportions and silhouette.
- The pink cottage and mint entrance.
- The warm cream-and-brown interface.
- The richer material detail of the meadow bench and music box.

**Improve**

- The circular ground disc and symmetrical path layout make the environment feel like a display stand.
- The flat plaza, uniform green grass and repeated pale path bands provide little depth.
- The large spherical tree crowns visually compete with the cottage.
- Trees, fences, pickups and decorations feel individually placed.
- Broad, dark shadows and muted surfaces flatten color separation.
- The holiday pine appears disconnected from the surrounding environment.

Replace the dominant spherical trees with verified fruit and blossom trees. Add deliberate planting groups, curved paths, partially concealed destinations and a visible elevation hierarchy.

#### `beach_activity.png`

**Keep**

- The warm sunset palette.
- Palm silhouettes against the water.
- The clear central activity composition.
- The compact activity HUD.

**Improve**

- The giant teal shells dominate the scene.
- The geometrically circular beach reads as a sand arena.
- Large empty areas lack shoreline structure and environmental storytelling.
- The flat water boundary and simple umbrella weaken the sense of place.
- Octahedron pickups resemble debugging geometry.
- The palm shadows are excessively dominant.

Create a sheltered inlet, tide pools, layered sand colors, a recognizable boardwalk and a more deliberate arrangement of palms and rocks.

#### `mobile_cove.png`

**Keep**

- Large, readable character expression.
- The compact two-row top controls.
- Clear bottom navigation and comfortable touch targets.
- Cream panels, rounded edges and familiar icon language.

**Improve**

- The cottage roof occupies too much of the portrait composition.
- The oversized foreground character leaves little room to anticipate movement.
- The repetitive roof texture becomes conspicuous at close range.
- The background provides limited navigational information.

Pull portrait framing back slightly, preserve the character’s face and create visible path entrances on both sides of the home composition.

### 3.2 Composition rules

Each district should have three readable depth layers.

| Layer | Function | Examples |
|---|---|---|
| Foreground | Frame the player and introduce motion | Low flowers, cropped foliage, path edges |
| Midground | Present interactive destinations | Friends, cottage entrance, bridge, seating |
| Background | Establish identity and depth | Gazebo, ridge canopy, palms, ocean |

Use one dominant landmark and up to two secondary accents in each major composition.

At the fresh spawn:

- Cinnamoroll occupies the lower-middle screen.
- The cottage door is immediately recognizable.
- The garden route is visible to the left.
- The bridge route is visible to the right.
- Both existing home NPCs can be discovered without searching behind large scenery.
- The music box feels like a nearby detail.
- No substantial foreground object intersects the character’s face.

The player should recognize a district from its silhouette before reading its name.

### 3.3 Topography and path readability

Build terrain in visible elevation bands.

| Elevation | Visual character |
|---|---|
| 0.00–0.18 m | Water edge and damp sand |
| 0.25–0.75 m | Beach, tide pools and shells |
| 0.90–1.20 m | Timber crossings and coastal banks |
| 1.40–1.80 m | Home meadow |
| 2.20–3.00 m | Garden terraces |
| 3.20–4.60 m | Ridge and gazebo overlook |

Use grass-covered slopes between walkable terraces. Use low clustered rocks and retaining edges where the terrain becomes steeper.

Paths should follow the terrain directly.

- Build conforming path ribbons or terrain material masks.
- Vary path width gradually by approximately 10%.
- Feather the outer 0.15–0.30 m with irregular edges.
- Use occasional stones, petal clusters and exposed earth.
- Keep path centers clear and consistently brighter than adjoining grass.
- Avoid parallel contour bands resembling a painted highway.
- Use a subtle 0.01–0.02 m geometric offset only where required to avoid depth fighting.

Paths should naturally converge at destinations. Avoid evenly spaced radial spokes.

### 3.4 Scale bible

Cinnamoroll stands approximately 1.4 m tall, with an ear span around 1.8 m.

| Object | Target world size |
|---|---|
| Cinnamoroll | 1.30–1.45 m tall |
| Existing NPCs | Preserve authored relative scale |
| Cottage doorway | ≥1.90 m high, ≥1.80 m clear width |
| Bench | 1.7–2.1 m wide |
| Low shrub | 0.35–0.75 m tall |
| Flower accent | 0.18–0.38 m tall |
| Fruit tree | 3.3–4.4 m tall |
| Cloud tree | 2.4–3.4 m tall |
| Coastal palm | 3.5–6.5 m tall |
| Path lamp | 2.2–3.0 m tall |
| Low lantern | 0.45–0.75 m tall |
| Fence | 0.75–1.05 m tall |
| Landmark pavilion | 4.0–5.4 m tall |
| Standard collectible | 0.26–0.44 m dominant dimension |

Vary natural props within authored ranges. Keep manufactured items consistent across districts.

Measure final world bounds after all parent transforms.

### 3.5 Foliage and environmental grouping

Plant in small compositions.

**Example orchard cluster**

- One full-size blossom or fruit tree.
- One smaller secondary tree, offset 2.5–3.5 m.
- Two or three low shrubs.
- One irregular flower patch.
- An occasional stone, planter or fallen-petal detail.

**Example coastal cluster**

- One medium palm.
- One smaller palm offset toward the shoreline.
- Two differently scaled rocks.
- A sparse shell or tide-pool accent.

Use deterministic seeded variation for rotation, scale and small placement offsets.

| Parameter | Target |
|---|---:|
| Tree scale variation | ±12% |
| Bush scale variation | ±18% |
| Rock scale variation | ±25% |
| Tree trunk distance from main path edge | ≥0.75 m |
| Large prop distance from NPC approach | ≥1.0 m |
| Foreground planting height in important sightlines | ≤0.65 m |

Avoid evenly spaced tree rings and continuous walls of vegetation.

Allow canopy overlap where it creates a convincing silhouette. Keep trunk collisions and walking routes distinct.

### 3.6 Lighting and atmosphere

Retain the four existing clock phases. Replace the fixed fog treatment with coordinated sky, water, lighting and fog palettes.

The following are starting art-direction values for Three.js r164. Tune final exposure against both extracted and fallback assets.

| Property | Morning | Day | Golden | Starlight |
|---|---|---|---|---|
| Clock | 06:00–11:00 | 11:00–17:00 | 17:00–20:30 | 20:30–06:00 |
| Sky top | `#9FDDEF` | `#84D7F4` | `#F7A78E` | `#354374` |
| Horizon | `#FFF1D9` | `#E6FAF5` | `#FFE0B2` | `#9C91CA` |
| Fog | `#D9EEE9` | `#C9EDEC` | `#F5D4B5` | `#777EAB` |
| Water base | `#70C9CE` | `#49C7CE` | `#75B6BA` | `#4774A3` |
| Sun color | `#FFF0D0` | `#FFF5E2` | `#FFCC96` | `#CCD8FF` |
| Hemisphere intensity | 1.65 | 1.80 | 1.45 | 1.05 |
| Directional intensity | 1.90 | 2.15 | 1.65 | 0.72 |
| Rim intensity | 0.45 | 0.40 | 0.62 | 0.55 |
| Fog near / far | 24 / 66 m | 30 / 78 m | 23 / 62 m | 18 / 52 m |

Use a gradient sky dome or equivalent lightweight background shader.

- Morning has warm side lighting and gentle mist.
- Day has the clearest separation between pastel materials.
- Golden hour introduces peach highlights and longer, softer shadows.
- Starlight preserves readable faces, cool terrain and warm pools of lantern light.

Interpolate continuously around phase boundaries over approximately 20 in-game minutes. Forced `?time=` modes should produce stable reference compositions.

Use consistent color management. Mark color textures appropriately and preserve linear handling for data textures.

#### Shadows

Retain one primary shadow-casting directional light.

- Desktop shadow map of 2048².
- Mobile shadow map of 1024² where necessary.
- Follow the active camera region with a stabilized shadow projection.
- Begin with the existing approximately 19 m shadow-camera half-extent.
- Snap shadow projection movement to texel increments.
- Enable shadows selectively for characters, large vegetation and architecture.
- Use soft contact details beneath small props.

Avoid fully black shadow regions and floating characters. Preserve the soft material colors visible in the original character models.

#### Lanterns

Use emissive lantern surfaces and small translucent ground glows. Limit simultaneous real local lights to the nearest few significant sources.

Avoid a separate point light per lantern.

### 3.7 Water and coastline

Replace the flat cyan boundary with a shallow-to-deep water treatment.

- Pale turquoise shoreline.
- Slightly darker offshore water.
- Irregular foam ribbons following authored coastline contours.
- Slow, low-amplitude moving highlights.
- Restrained translucent shallows around exposed rocks.
- Small ripples around pier posts.
- Two or three distant island silhouettes beyond the playable coast.

Use a lightweight shader or animated tiled textures. Avoid real-time reflection rendering and expensive full-screen water effects.

Keep visual water animation independent of ground collision.

### 3.8 Ambient detail

Small motion should communicate that the island is alive.

| Detail | Direction |
|---|---|
| Blossom petals | Sparse drifting curved petals near blossom trees |
| Grass and leaves | Subtle phase-offset sway |
| Water | Slow highlights and occasional foam |
| Cottage | Warm window emission at dusk |
| Lamps | Gentle brightness variation |
| Collectibles | Small glint and restrained movement |
| Stars | Occasional sparkle during starlight |
| NPCs | Existing idle animations with varied starting phases |

Remove the impression of permanently falling white geometric confetti.

Limit ambient particles to approximately 40 visible sprites on desktop and 20 on mobile. Keep particles away from faces and dialogue text.

Support reduced motion by suppressing decorative bobbing, camera effects and high-frequency ambient movement.

### 3.9 Procedural fallback contract

`?fallback=1` is a supported presentation mode.

Every prop slug must register a builder.

```js
assets.registerProceduralFallback(slug, builder)
```

Fallback builders should preserve visual meaning and footprint.

| Category | Fallback treatment |
|---|---|
| Blossom and fruit trees | Tapered trunks, branching silhouettes, layered irregular crowns |
| Palms | Curved segmented trunks and broad shaped fronds |
| Shrubs | Low overlapping leaf masses |
| Rocks | Faceted, flattened, rounded stone shapes |
| Gazebo | Raised platform, posts and layered roof |
| Deck | Timber beams and individual planks |
| Fences | Repeated connected posts and rails |
| Lanterns | Warm emissive core, cap and supporting stem |
| Seashell | Ribbed fan-shaped shell |
| Starfish | Rounded five-arm radial shape |
| Pickup star | Extruded five-point star |
| Music box | Small hinged box, decorative lid and musical centerpiece |

Requirements:

- No extracted asset requests in forced fallback mode.
- No empty builders, error cubes or invisible interactables.
- Match the same dimensions, orientation, anchor and ground contact rules.
- Reuse shared geometries and materials where appropriate.
- Preserve identical collision geometry and gameplay behavior.
- Maintain district palettes and recognizable silhouettes.
- Keep extracted GLB and PNG files in gitignored `extracted/`. Never commit them.

### 3.10 Resource ownership and disposal

Fix `AreaManager._clearCurrentArea()` as part of the remake.

Removing an object from the scene graph does not release its GPU resources.

Define explicit resource ownership.

| Resource | Owner | Disposal point |
|---|---|---|
| Cached GLB template geometry | AssetManager | Cache eviction or application shutdown |
| Shared template material and textures | AssetManager | Last reference released and cache eviction |
| Area terrain and paths | Area scope | Area teardown |
| Unique prop materials | Instance or area scope | Instance or area teardown |
| Procedural geometry | Registered owning scope | Scope teardown |
| Area lights and shadow targets | Area scope | Area teardown |
| Particle buffers | Ambient system scope | Scope teardown |
| Pack listeners and interactions | Pack claim scope | Pack disablement or area teardown |
| Camera fade overrides | Camera scope | Occlusion end or area teardown |

Area teardown order:

1. Invalidate pending asynchronous area construction.
2. Dispose active area hooks and plot handles.
3. Unregister interactions, collisions and scheduled callbacks.
4. Stop animation actions and uncache retired mixer roots.
5. Remove scene objects.
6. Dispose owned geometries, materials, textures, render targets and instance buffers exactly once.
7. Release references to shared cached resources.
8. Clear area registries and references.

Track ownership explicitly. Avoid blindly traversing cloned GLBs and disposing resources shared by other live instances.

Use an area-generation token so a late asset-loading promise cannot repopulate a retired area.

### 3.11 Rendering budgets

Start with these measurable targets for normal outdoor gameplay.

| Metric | Desktop | Mobile |
|---|---:|---:|
| Target frame rate | 60 FPS | ≥30 FPS |
| Visible render calls | ≤300 | ≤180 |
| Visible triangles | ≤650k | ≤350k |
| Device pixel ratio cap | 2.0 | 1.5 |
| Shadow-casting directional lights | 1 | 1 |
| Simultaneous local lights | ≤4 | ≤2 |
| Ambient particles | ≤40 | ≤20 |

Use instancing for repeated static meshes where compatible. Merge compatible terrain decorations, cull distant clusters and reduce decorative density on constrained devices.

Preserve character quality, interaction readability and primary landmarks before preserving distant decorative detail.

## (B) Future Agent Vision

Extend the visual language through small, coherent environmental changes.

- District-specific ambient audio.
- Butterflies, occasional seabirds and garden visitors.
- Interactive water ripples.
- Seasonal foliage swaps.
- Rainy cottage evenings and limited weather presets.
- Fireflies, meteor showers and special starlight events.
- Animated windmills and fountain details.
- Photography filters and postcard compositions.
- Distant destination islands visible from the ridge.

Each addition should have an explicit rendering budget, cleanup scope and fallback treatment.

---

# 4. Content Design — Future Agent Lanes

## (A) Build Now (v1)

Preserve the existing playable content and establish the contracts needed for expansion.

| Existing experience | v1 treatment |
|---|---|
| Exploration | Continuous outdoor island and recognizable landmarks |
| NPC dialogue | Preserve all four friends and existing quest progression |
| Cloudberry gathering | Redistribute along attractive paths |
| Shell collecting | Correct pickup scale and create natural beach placement |
| Cottage decorating | Preserve interior and furniture placement |
| `star_catch` | Improve visuals and placement while retaining gameplay |
| Tropical music box | Move onto a named plot and preserve the untimed melody activity |

Do not add a second substantial minigame during the world remake.

Every future feature pack should be able to provide:

- Stable namespaced content IDs.
- Declarative location or plot requirements.
- Interaction registration.
- Optional activity UI using `renderFlexibleActivityHud`.
- Scoped event subscriptions.
- Save-state initialization.
- Deterministic cleanup.
- A meaningful disabled state.
- Pure-JS validation coverage and real-input browser coverage.

Preserve the established UI kit.

| Token | Value |
|---|---|
| Cream | `#fffcf5` |
| Brown ink | `#5a4035` |
| Pink accent | `#e56a9d` |
| Mint | `#dff6ec` |
| Minimum touch target | 44 CSS px |

Prefer contextual interactions, world-space feedback and small activity-specific panels. Avoid permanent new HUD meters.

## (B) Future Agent Vision

### Lane 1 — Environmental puzzles and secrets

**Primary verbs** — Observe, interpret, arrange, reveal.

Example features:

- Rotate three garden ornaments until their shadows form a flower.
- Play a short sequence suggested by wind chimes around the island.
- Discover a hidden viewpoint by aligning two landmark silhouettes.
- Restore a dry garden fountain through a simple water-routing puzzle.

**Reward** — A visible world transformation, shortcut, keepsake or dialogue discovery.

**Distinctive requirement** — The player must learn or infer something about the environment.

### Lane 2 — NPC hangouts, routines and quests

**Primary verbs** — Visit, converse, accompany, choose, remember.

Example features:

- Help My Melody plan a picnic and select its decorations.
- Join Pekkle for a short dance rehearsal.
- Meet Hello Kitty on the pier during golden hour.
- Choose a comfortable resting spot with Pompompurin.

Later agents may introduce locally available additional friends when suitable.

**Reward** — A changed conversation, shared moment, small gift or new routine.

**Distinctive requirement** — The central interaction must involve a character's personality or preference.

Avoid mandatory real-world schedules and missed-event penalties.

### Lane 3 — Untimed cozy activities

**Primary verbs** — Compose, tend, prepare, experiment, relax.

Example features:

- Arrange a bouquet using color harmony.
- Decorate a cinnamon roll.
- Compose a tiny melody with different instruments.
- Prepare a tea tray for a friend.
- Tend a garden through watering and placement choices.

**Reward** — A personalized result that can be displayed, replayed or gifted.

**Distinctive requirement** — The player controls the pace and can finish without a countdown.

### Lane 4 — Scenic photography

**Primary verbs** — Frame, pose, discover, capture.

Example features:

- Photograph the gazebo beneath a starlight sky.
- Find a composition containing the cottage and flowering orchard.
- Arrange a beach portrait with a friend.
- Capture postcards from designated scenic viewpoints.

**Reward** — A postcard, album entry, pose or displayable picture.

**Distinctive requirement** — Composition and observation determine success.

### Lane 5 — Unlockable landmarks and seasonal plaza takeovers

**Primary verbs** — Restore, decorate, transform, celebrate.

Example features:

- Restore a storybook windmill.
- Open a tea garden pavilion.
- Transform a plaza into a lantern festival.
- Decorate a celebration arch for a friend's birthday.

**Reward** — Persistent environmental change and newly available interactions.

**Distinctive requirement** — The player should recognize the result when returning to that location later.

Seasonal decorations replace scoped scenery cleanly. They cannot permanently block paths, portals or other claimed plots.

### Lane 6 — Furniture and wardrobe sets

**Primary verbs** — Collect, combine, personalize, display.

Example sets:

- Strawberry cottage furnishings.
- Blossom garden picnic collection.
- Coastal sailor accessories.
- Cloudrest evening wardrobe.
- Music-themed bedroom decorations.

**Reward** — Personal expression inside the cottage and throughout exploration.

**Distinctive requirement** — Items should combine into a coherent visual collection with meaningful placement or appearance choices.

### 4.1 Anti-convergence rubric

**Do not clone `star_catch`. Do not create another timed lantern, shell, star or floating-item collection activity.**

Before implementing a feature, write down its five-part interaction signature.

| Dimension | Question |
|---|---|
| Primary verb | What does the player actually do? |
| Decision | What meaningful choice or inference does the player make? |
| Spatial structure | Where does the interaction happen? |
| Completion condition | What ends the experience? |
| Reward | What visibly changes afterward? |

Compare the proposed signature with existing activities.

A new activity must differ in at least **three of five dimensions**, including the primary verb or decision.

#### Automatic rejection criteria

Reject or redesign an activity when any of these apply:

- Its rules can be summarized as collecting N objects before time expires.
- Replacing the pickup model and activity title would reproduce an existing activity.
- Its central challenge is moving over spawned objects at speed.
- It introduces an arbitrary countdown to create difficulty.
- It requires another generic collectible currency.
- Its only reward is a score increase without a meaningful creative, social or environmental outcome.
- It requires a permanent new HUD panel for a temporary feature.
- Disabling the pack leaves the island less navigable or existing content broken.

#### Example evaluations

| Proposal | Decision | Reason |
|---|---|---|
| Catch 20 pink lanterns in 40 seconds | Reject | Same activity structure as `star_catch` |
| Gather floating musical notes before sunset | Reject | Movement-driven timed collection |
| Arrange lantern colors to reconstruct a pattern | Accept | Observation and spatial arrangement |
| Create a picnic layout for an NPC | Accept | Personalized decoration and social feedback |
| Compose a melody from environmental clues | Accept | Listening, inference and sequence construction |
| Photograph a friend beneath the gazebo | Accept | Framing, timing and character interaction |

Each new activity should have a one-sentence identity that remains distinctive after removing its theme, character names and decorative assets.

---

# 5. Mathematical & Verification Acceptance Criteria

## (A) Build Now (v1)

These are release gates. Validate both the normal extracted-asset experience and forced procedural fallback.

### 5.1 Deterministic simulation

Run locomotion tests directly in Node without rendering or browser dependencies.

| Test | Acceptance |
|---|---|
| Idle on level ground for 60 s | Position drift ≤0.001 m |
| Full walk speed | 3.35 ±0.01 m/s |
| Full jog speed | 5.45 ±0.01 m/s |
| Full flight speed | 6.40 ±0.01 m/s |
| Diagonal movement | Speed difference ≤0.1% |
| Ground acceleration to jog | ≤0.18 s |
| Jog braking distance | ≤0.40 m |
| Level jump apex | 1.00 ±0.03 m |
| Time to apex | 0.333 ±0.012 s |
| Total level jump duration | 0.667 ±0.020 s |
| Coyote input at 100 ms | Accepted |
| Coyote input at 125 ms | Rejected |
| Buffered jump 120 ms before landing | Accepted exactly once |
| Buffered jump 150 ms before landing | Rejected |
| Held glide descent | Settles to −1.50 ±0.05 m/s |
| Sustained hover on level terrain | 0.68 ±0.03 m physical clearance |
| Replay at 30, 60 and 120 render FPS | Final simulation positions within 0.01 m |

Run identical timestamped input sequences with the same fixed simulation ticks.

Test rapid button taps, key-repeat events, simultaneous movement and jump, modal interruption, pointer cancellation, returning from background and resetting during flight.

### 5.2 Grounding and terrain continuity

For a grounded actor at `(x, y, z)`:

```text
abs(y - getGroundHeight(x, z)) ≤ 0.005 m
```

For an airborne actor:

```text
y ≥ getGroundHeight(x, z) - 0.005 m
```

For scenery using a ground anchor:

```text
abs(worldBaseY - groundHeight - authoredOffset) ≤ 0.01 m
```

Verify:

- Every active surface query returns finite coordinates and normals.
- All ground normals are normalized within `1e-4`.
- Ground samples match the rendered terrain within 0.01 m.
- Main route grades remain below 15°.
- Walkable free terrain grades remain at or below 35°.
- A 0.20 m test step is traversable.
- A discontinuous 0.25 m step rejects ordinary walking.
- Bridge and terrain height differences at seams are ≤0.02 m.
- A complete bridge crossing never enters falling state.
- Every walkable plot satisfies its maximum slope and height-delta declaration.

Test bridge seams at 0.05 m intervals across the full usable deck width.

### 5.3 Collider mathematics

Let `p` be the player center in XZ and `R = 0.54`.

For a circular collider:

```text
clearance = length(p - center) - colliderRadius - R
```

For a segment:

```text
q = closestPointOnSegment(p, a, b)

clearance = length(p - q) - segmentRadius - R
```

For an oriented box, transform the player into local box space and evaluate the signed distance.

```text
q = abs(localPoint) - halfExtents

SDF = length(max(q, 0)) + min(max(q.x, q.z), 0)

clearance = SDF - R
```

After resolving a simulation step:

```text
minimum active collider clearance ≥ -0.003 m
```

Apply collision tests only when the relevant vertical intervals overlap or the collider explicitly blocks flight.

#### Required fixtures

| Fixture | Acceptance |
|---|---|
| Jog diagonally into a straight wall | Retains tangential movement |
| Jog into a convex corner | Slides around without snagging |
| Enter a concave corner | Stops without oscillation |
| Reverse from a blocked corner | Moves away on the next simulation step |
| Pass a rounded fence endpoint | No launch, teleport or sticky contact |
| Cross adjacent fence seams | No repeated impact jitter |
| Traverse a 1.40 m corridor | Passes reliably |
| Attempt a 1.00 m corridor | Cannot enter |
| Start inside two overlapping obstacles | Resolves or restores safe position |
| Fly over an eligible low object | Passes with sufficient clearance |
| Fly into a cottage wall | Remains blocked |
| Rapid movement at maximum speed | No tunneling |

A wall slide at constant input should preserve at least 95% of the expected tangential velocity after acceleration settles.

### 5.4 Spatial content validation

Extend `Game/core/validator.js` and `tools/validate_content.mjs` with pure-data spatial checks.

#### Spawn clearance

For every player spawn, teleport destination and exterior arrival anchor:

```text
distanceToNearestSolidSurface ≥ 0.54 + 0.15 m
```

Ground must be valid, walkable and sufficiently level.

#### NPC and interaction clearance

For each NPC and interactive structure:

- Validate its own ground anchor.
- Define an explicit approach point or approach arc.
- Require at least one legal player position inside interaction range.
- Keep an additional 0.10 m clearance from unrelated solids.
- Confirm that no blocking wall separates the player from the interaction target.
- Check reachability from the district entrance.

#### Plot clearance

For plots with centers `a`, `b`, usable radii `ra`, `rb` and outer margins `ma`, `mb`:

```text
distance(a, b) ≥ ra + ma + rb + mb
```

For each core collider:

```text
signedDistance(plotCenter, collider) ≥ plotRadius + outerMargin
```

Validate approach corridors independently.

For every placed plot object:

```text
distance(localCenter, origin) + footprintRadius ≤ plotRadius
```

For boxes and compound objects, use actual transformed bounds or a conservative bounding radius.

Reject:

- Duplicate plot identifiers.
- Unauthorized reservations.
- Overlapping active claims.
- Oversized objects.
- Unsupported ground rules.
- Inaccessible plot approaches.
- Feature objects protruding into core paths.
- Unintended solid-object intersections.

Explicitly authored structural joins, terrain embedding and decorative canopy overlap require declared exceptions.

#### Reachability

Retain the existing content-graph BFS and add a spatial navigation validation pass.

- Rasterize walkable space at 0.20 m resolution.
- Inflate obstacles by the player radius plus 0.05 m.
- Check terrain slope and step limits.
- Prevent diagonal corner cutting.
- Flood-fill from the home spawn.
- Validate actual swept connections between adjacent samples.

Require reachable walking paths to:

1. All four NPC interaction approaches.
2. Every required quest pickup location or sufficient reachable pickup supply.
3. Cottage entrance and return anchor.
4. Both bridge landings.
5. Beach activity clearing.
6. All district destinations.
7. Every active plot approach.
8. The garden and ridge return route.

Repeat validation with the music box enabled and disabled.

No required destination may depend on flying.

### 5.5 Asset normalization tests

Add fixture-based tests using the measured Phase 0 dimensions.

| Test | Acceptance |
|---|---|
| `seashell` footprint | 0.38 ±0.005 m |
| `seashell` height | Approximately 0.0867 m |
| `sanddollar` footprint | 0.34 ±0.005 m |
| `starfish` maximum dimension | 0.36 ±0.005 m |
| Flat starfish orientation | Thin axis approximately vertical |
| `cinnamon_roll` footprint | 0.38 ±0.005 m |
| `starpickupvisual` dominant dimension | 0.44 ±0.005 m |
| Cached template after repeated instantiation | Unchanged bounds and transforms |
| Invalid or empty mesh | Deterministic fallback |
| Missing fallback registration | Content validation failure |

Test negative source offsets and transformed parent nodes. Pay particular attention to large architectural assets and normalized deck surfaces.

### 5.6 Camera acceptance

Measure projected positions in actual browser viewports.

| Scenario | Acceptance |
|---|---|
| Desktop Cozy mode | Player readable, cottage entrance visible, both primary routes identifiable |
| Portrait Cozy mode | Player ear span approximately 40–60% of viewport width |
| Portrait walking | Character and navigation remain visible above dock |
| Normal jump | Camera absorbs most short vertical displacement |
| Ground elevation transition | Smooth tracking without stepwise judder |
| Foreground tree crossing | Character becomes readable within 200 ms |
| Occlusion clears | Normal opacity restored within 1 s |
| Camera mode switch | Smooth transition without target discontinuity |
| Area transition | No frame showing previous area camera position |
| Interior | Furniture placement remains visible and accessible |

A faded tree instance must not cause other instances sharing the source asset to fade.

### 5.7 Lifecycle and memory verification

Instrument resource creation and disposal through scoped ownership records.

Run at least **20 complete outdoor → cottage → outdoor cycles**.

Warm the asset cache for three cycles before collecting steady-state measurements.

Verify:

- Every retired area-owned geometry receives exactly one disposal.
- Every retired area-owned material receives exactly one disposal.
- Owned textures, render targets and instance buffers are released.
- Shared template resources remain valid while referenced.
- No retired area's animation mixers continue updating.
- No inactive plot retains a collider, interaction or event subscription.
- Late asynchronous asset loads cannot append objects to retired containers.
- Active scene object counts return to a stable range.

After rendering equivalent settled outdoor frames:

```text
renderer.info.memory.geometries ≤ warm baseline + 5
renderer.info.memory.textures   ≤ warm baseline + 3
```

Investigate sustained upward trends even when individual checks remain below the threshold.

Also perform repeated feature mount and unmount tests.

### 5.8 Save-state verification

Preserve existing `SaveManager` tests and add:

1. Fresh save initializes valid world and district state.
2. Entering the cottage and returning preserves progress.
3. Imported data immediately becomes the feature registry's active save data.
4. Reset data immediately becomes the feature registry's active save data.
5. Quest progress recorded after reset modifies the replacement object.
6. Export after import or reset includes the latest pack mutations.
7. Disabled packs do not register gameplay objects.
8. Re-enabling a pack produces exactly one valid instance.
9. Incompatible old starter layouts initialize safely under the new world version.

Where applicable, assert reference identity.

```js
assert.strictEqual(features.saveData, currentSaveData)
assert.strictEqual(clock.data, currentSaveData)
```

### 5.9 Real-input Playwright acceptance

Browser acceptance tests must play through the public controls.

**Never use `window.__DEBUG__` to teleport, grant items, advance quests, force completion, mutate physics or bypass gameplay.**

Use:

- `page.keyboard.down()` and `page.keyboard.up()`.
- Timed Space presses with controlled intervals.
- Pointer movement and ground clicks.
- Actual touch dispatch for multitouch steering and jumping.
- Accessible buttons, interaction prompts and visible activity controls.
- Browser screenshots and visible UI state.
- Read-only test instrumentation where needed for numerical observation.

Start ordinary-play tests without `?debug=1`.

Use isolated save keys and reproducible startup parameters.

```text
?fresh=1&saveKey=e2e-world-desktop&time=day
?fresh=1&saveKey=e2e-world-mobile&time=morning
?fresh=1&saveKey=e2e-world-fallback&fallback=1
?fresh=1&saveKey=e2e-world-disabled&disable=pack.tropical_music_box
```

#### Required browser scenarios

| ID | Scenario | Observable result |
|---|---|---|
| E01 | Load fresh home | Cottage, player and normal HUD render |
| E02 | Walk and jog with keyboard | Smooth acceleration and stopping |
| E03 | Tap Space | Visible jump and landing |
| E04 | Hold Space | Jump transitions into glide |
| E05 | Double-tap Space | Sustained flight activates |
| E06 | Land from flight | Grounded controls resume |
| E07 | Walk against cottage and fences | Sliding without clipping |
| E08 | Walk across bridge | Continuous arrival at beach |
| E09 | Walk through garden and ridge | Complete the return loop |
| E10 | Interact with each friend | Correct dialogue and quest UI |
| E11 | Collect available shells | Appropriate scale and quest progress |
| E12 | Play `star_catch` | Recognizable stars, functional score and finish |
| E13 | Enter and decorate cottage | Placement, rotation and persistence work |
| E14 | Visit music nook | Existing melody activity launches |
| E15 | Load with music box disabled | Clearing is accessible and pack UI is absent |
| E16 | Mobile tap-to-walk | Destination reached without UI interference |
| E17 | Mobile steer and jump simultaneously | Both pointers work independently |
| E18 | Cancel touch during movement | No stuck input |
| E19 | Reset and import through UI | Correct save state and feature progress |
| E20 | Repeat core route in fallback mode | Gameplay remains equivalent |

Verify that ordinary play exposes neither developer UI nor `window.__DEBUG__`.

Allow no uncaught exceptions, unhandled promise rejections, unexpected asset failures or WebGL errors.

### 5.10 Visual regression matrix

Capture reference screenshots at these minimum viewports.

| Device | Viewport |
|---|---|
| Desktop baseline | 1280 × 800 |
| Wide desktop | 1920 × 1080 |
| Portrait phone | 390 × 844 |
| Small portrait phone | 360 × 740 |
| Tablet | 768 × 1024 |

Capture all four lighting phases for home and beach. Include the following compositions across the suite:

- Fresh home arrival.
- Cottage close approach.
- Garden pond reveal.
- Ridge gazebo.
- Bridge crossing.
- Beach arrival.
- Beach activity.
- Music nook.
- Cottage interior.
- Home and beach procedural fallbacks.
- Foreground tree occlusion.
- Mobile jump and flight controls.

Review silhouettes, material colors, grounding, camera obstruction, path readability, pickup scale and UI overlap.

Use deterministic seeds and fixed time parameters for visual comparisons. Exclude moving particles and animation phases from strict pixel-level thresholds.

### 5.11 Required validation commands

```sh
npm test
npm run test:validate
```

Include new pure-JS movement, collision, plot, terrain and save-reference tests in the existing test workflow.

Add browser acceptance coverage using the project's Playwright infrastructure.

## (B) Future Agent Vision

Every new content pack should extend validation in proportion to its features.

| Feature type | Additional acceptance requirement |
|---|---|
| Puzzle | Deterministic solution and reset coverage |
| NPC routine | Reachable interaction at every supported routine location |
| Cozy activity | Complete without countdown pressure or mandatory failure loop |
| Photography | Valid framing across supported aspect ratios |
| Seasonal event | Mount, clear and restore prior scenery without leaks |
| Furniture | Footprint, rotation, persistence and overlap checks |
| New district | Bidirectional route reachability and rendering budget |
| New locomotion | Fixed-step replay and existing movement regression coverage |

Require a short interaction-signature review for every new activity and validate its disabled state independently.

---

# 6. Implementation Sequence

## (A) Build Now (v1)

Implement in dependency order. Maintain a playable build after each milestone.

| Milestone | Deliverable | Exit gate |
|---|---|---|
| **1. Foundation** | PR #2 fixes, asset sizing modes, resource ownership | Save-reference and scale tests pass |
| **2. Movement** | Fixed-step movement, jump, glide, sustained flight and touch controls | Deterministic locomotion tests pass |
| **3. Collision** | Rounded primitives, sliding, grounding and slope behavior | Collision fixtures and terrain tests pass |
| **4. World skeleton** | Unified island, four districts, terrain, bridge and interior connection | Complete walking loop and spatial BFS |
| **5. Expansion contracts** | Named plots, claims, pack migration and NPC continuity | Enabled and disabled validation pass |
| **6. Art pass** | Verified landmarks, foliage groups, path materials and shoreline | District compositions are recognizable |
| **7. Camera and atmosphere** | Damping, portrait framing, occlusion, lighting, sky and water | Visual regression matrix reviewed |
| **8. Release hardening** | Fallback parity, disposal, performance and real-input browser tests | All release gates pass |

### Definition of done

- [ ] Cinnamoroll feels delightful to walk, jog, jump, glide and fly.
- [ ] Keyboard, pointer and multitouch controls behave consistently.
- [ ] Solid scenery supports reliable sliding and collision.
- [ ] Terrain is authoritative across rendering and gameplay.
- [ ] The outdoor island contains four visually distinct connected districts.
- [ ] The cottage, garden, gazebo, bridge and beach provide memorable landmarks.
- [ ] All four existing NPCs and quests remain functional.
- [ ] Cottage decorating remains functional.
- [ ] Shells, starfish and other pickups have intentional world dimensions.
- [ ] The music box uses a named plot and disables cleanly.
- [ ] Future packs can claim clearings without editing world coordinates.
- [ ] Morning, day, golden and starlight each look intentional.
- [ ] Mobile portrait composition preserves gameplay and the established HUD.
- [ ] Procedural fallback is attractive and fully playable.
- [ ] Area transitions release owned resources.
- [ ] Pure-JS validation and real-input browser acceptance pass.
- [ ] No extracted proprietary assets are committed.

## (B) Future Agent Vision

Once these foundations are stable, future agents should be able to create a meaningful feature by writing a small content pack, claiming an appropriate plot, registering its interactions and supplying its tests.

The island should become richer through recognizable places, memorable friendships, creative choices and carefully composed discoveries.

**The ultimate quality test is whether the player wants to take the long way home.**