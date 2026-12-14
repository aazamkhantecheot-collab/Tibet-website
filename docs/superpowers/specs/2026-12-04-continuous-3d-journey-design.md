# T.I.B.E.T. continuous 3D journey — approved design

## Purpose

Replace the existing image-plane/chapter-page experience with one original, contemplative, scroll-directed Three.js world. The visitor travels through a single physical route: Nalanda learning courtyard → Himalayan passage → respectful Potala/Lhasa exterior overlook → 1959 archive map → present-day project waypoints.

The intended feeling is cinematic, archival, grounded, and respectful. Public references guide only pacing, full-screen composition, depth, and the principle of an uninterrupted journey. No reference branding, code, assets, models, copy, or layouts are reused.

## Non-negotiable acceptance criteria

1. One WebGL scene remains present for the complete journey. There are no full-screen photo planes, chapter cuts, black voids, or hard full-frame fades between locations.
2. The camera follows a curved, spatial route with lateral movement, rise, descent, look direction, and field-of-view changes. It must visibly leave Nalanda and climb a continuous physical trail toward Lhasa.
3. Nalanda, Himalayan terrain, and Potala/Lhasa use original modeled/procedural geometry. Supplied landscape images are not environment backdrops.
4. The Potala sequence stays outside and treats the landmark as a distant, respectful architectural study rather than a playable or literal reconstruction.
5. The supplied 1959 map stays a normal, unfiltered DOM image. Its pixels and file are not edited, baked into a texture, cropped, or re-coloured.
6. Projects appear as story-connected archive/waypoint objects before the final CTA; they are not a detached card grid.
7. Semantic story copy, navigation, sound control, archive information, sources, and projects remain accessible without WebGL. Copy overlays are sparse and never dominate the frame.
8. The journey works at 1440×900 and 390×844. Reduced motion provides stable equivalent content. Hash links, keyboard focus, canvas cleanup, and WebGL fallback work.

## Experience and scene choreography

### 0–22%: Nalanda — knowledge takes root

The camera begins within an atmospheric, non-literal brick learning courtyard. Modular warm brick walls, repeated arches, tiled ground, manuscript-inspired paper fragments, low sun, and dust create real foreground/midground/background depth. A pale trail begins on the floor and passes through a final arch. One short heading introduces Nalanda; the rest of the viewport belongs to the environment.

### 22–50%: Himalayas / Himachal — the passage

The courtyard path turns into a real mountain trail. The camera banks around procedural foothills, rises through layered height-field ridges, then crosses a high pass. The world changes through geometry, light, altitude, and fog rather than swapping full-frame images. The trail and transformed manuscript fragments remain the connecting motif. A small unobtrusive knowledge/refuge waypoint may appear along the route.

### 50–73%: Potala & Lhasa — cultural memory

The camera reaches an overlook. An original stepped stone/red/white/gold exterior study emerges first at a respectful distance across an actual ridge. It is a silhouette and landscape reveal, never an interior or game space. Text stays concise and speaks to cultural memory, scholarship, and continuing tradition.

### 73–88%: 1959 / exile — archival threshold

The camera rises and the physical route becomes a thin, careful line that resolves at a tangible archive surface. The canvas recedes while the untouched supplied map appears as a real semantic image, with a separately rendered route/annotation layer outside the image pixels. The 1959 chronology is sober, factual, and short.

### 88–100%: continuity — living work

The archive route becomes three illuminated project waypoints. Listening, film, and learning appear as objects/labels belonging to the archive world; the film uses the supplied poster only. The journey then settles into a calm CTA, sources, and legal entity attribution.

## Technical design

### Stack and data flow

- React controls semantic markup, data, UI, and fallback content.
- One Three.js `JourneyCanvas` owns renderer, world, route, lighting, particles, and disposal.
- One Lenis instance smooths normal wheel input only. One GSAP timeline maps the pinned scroll shell to a mutable world progress ref. No React state updates run per rendered frame.
- `SceneDirector` derives the active semantic marker only when threshold changes. A `CatmullRomCurve3` supplies position; a parallel focus curve and FOV keys provide camera framing.
- Pure scene modules construct Nalanda, terrain/pass, Potala exterior, atmosphere, archive threshold, and project waypoints. Each scene module returns its group and disposable resources.

### Performance and resilience

- DPR cap: 1 desktop 1.5 maximum; 1 mobile.
- No live shadows on mobile. Use 2–3 lights, instancing for repeated masonry, modest procedural terrain segment counts, seeded particle placement, and distance-based detail visibility.
- Pause rendering while the page is hidden; dispose geometry, materials, textures, observers, event handlers, animation frames, and renderer on cleanup.
- On WebGL failure, static semantic content with supplied imagery is immediately usable. `prefers-reduced-motion` disables Lenis and camera animation.

### Content boundaries

- Use only supplied map, poster, logo, and optional user-authorized audio. Sound is opt-in and muted by default.
- Keep factual copy qualified and sources visible. No outcomes, links, partners, locations, statistics, translations, captions, or historical claims are invented.
- Techeot Sanaatan Foundation and Techeot Solutions LLP are retained as supplied and verified by the user.

## QA plan

1. Build and runtime console scan.
2. Desktop visual QA at 1440×900 at start, Nalanda exit, mountain climb, Potala reveal, archive landing, and project finale.
3. Mobile visual QA at 390×844 at the same beats.
4. Check keyboard skip link, chapter links, focus visibility, and sound button.
5. Check reduced-motion and WebGL-fallback content.
6. Verify map checksum is unchanged after implementation.
7. Reject any scene that shows rectangular image edges, hard backdrop fade, lost route continuity, visually obscured Potala, detached project cards, or visible runtime errors.
