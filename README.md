# Peak Fowler

A first-person arena game for the browser, set in a dark fantasy world. You cast spells with your bare hand, each with its own gesture, and turn into an animal to move in ways a hunter can't. You fight bots for now, with online play to come later.

The desktop version comes first. It also plays on phones, with touch controls of its own.

## Run it

```sh
npm install
npm run dev
```

Open the address it prints. To try it on a phone, connect the phone to the same Wi-Fi and open the "Network" address.

`npm test` checks the game rules, and `npm run build` writes a static site to `dist`.

## Install it

The game can be installed as an app from any address that starts with https:

- **Chrome or Edge on a computer**: the install icon at the end of the address bar.
- **Chrome on Android**: the three dots, then Add to Home screen and Install.
- **iPhone or iPad**: the share button in Safari, then Add to Home Screen.

After the first visit it also starts without a connection, whether it is installed or not. Online it always opens the newest version.

## Controls

| | Computer | Controller | Phone |
| --- | --- | --- | --- |
| Move | W A S D, or the arrows | Left stick | Drag on the left half |
| Aim | Mouse | Right stick | Drag on the right half, or on a button |
| Cast Bolt | Tap the left button. Hold to charge, let go to cast | RT, tapped or held | The large button, tapped or held |
| Cast Ember as Tusk | The same, held for a bigger blast that burns | The same | The same |
| Other spells, or attack as an animal | Left button | RT | The large button |
| Animal form | Shift or F | B or LT | The button with your animal on it |
| Switch spell | 1, 2, 3 or the wheel | RB or Y for the next one, X for the one before, or left, up and right on the D-pad | The button with two arrows around it, or tap the triangle on the left |
| Jump, twice to go higher, or three times as the bird | Space | A or LB | The button with the arrows |
| See yourself, for checking the character | V: from behind, from the front, off. Hold C to swing the camera with the mouse, or zoom with the wheel | View for the same views. Hold the right stick down to swing the camera with it | Turn on Third person views in Settings. Tap the camera button for the same views, hold it to turn it into a stick that swings the camera, and pinch on the right half to zoom |
| Menu | Esc | Menu | The pause sign |

Every key and button can be changed in the menu, under Controls. Each action has two places, for a key, a mouse button, a turn of the wheel or a controller button. Esc and the controller's Menu button always lead to the menu. Ctrl, Alt and a few others can't be used, because the browser acts on them itself: Ctrl+W would close the game.

The buttons above are those of an Xbox controller. The game shows the names on yours if it is from PlayStation or Nintendo. Connect it and press any button, as browsers only tell of a controller after that. In the menus, the stick or the D-pad moves, A selects, B goes back, and LB and RB turn the pages. Aim assist for controllers has four strengths, and slowing down on enemies, following them and the pull towards them can each be turned off. The same page has aim speed, dead zone, vibration and more.

On a touchscreen, Auto fire is on until you turn it off under Controls in the menu. Your spell casts itself whenever your crosshair is on someone, and the crosshair turns red to show it. Hold the large button to charge instead: the charge casts once it is full and on someone, or when you let go. You can keep aiming with the thumb that holds it.

Move and resize controls, also under Controls, opens an editor for the touch controls. Resize everything or drag the whole cluster, or switch to One by one and do the same to a single control. Sideways and upright each keep their own layout.

Phones and tablets show the game sideways, menus included, even when you hold them upright. To play upright instead, turn off Always sideways in the settings.

Look down to see your own body, and your shadow on the ground.

Opponents are the hunter you didn't pick, then both hunters in their other colours: Hawk is the other Kestrel, and Ivory the other Tusk.

Kestrel can keep holding a full Bolt until it turns gold, for a stronger shot that bends slightly towards an opponent near the crosshair. Ember hurts whoever casts it a little if they stand too close, but it also throws them: aim it at your feet as you jump to reach a balcony. Tusk's charged Ember throws him further, and costs slightly more health.

## Layout

- `src/sim` holds the rules, the arena and the bots. It never touches the browser or Three.js, so it can later run on a server.
    - `arsenal.ts` has every spell and hunter number, for easy tuning.
    - `room.ts` has the arena layouts: the Castle, the Mews and the practice room. Bots work out their own routes from them. A pickup marked `crowd` only appears with that many players or more.
    - `collision.ts` moves bodies and finds what is in the way. On stairs everyone follows the even slope through the middle of the steps, so that no view or aim jolts on the way up. Shots, blasts and shockwaves meet the steps themselves.
- `src/input` turns touch, mouse, keyboard and controllers into the same set of actions.
    - `bindings.ts` says what every key and button does: the defaults, what players may change and how a save is read. To add an action, add it to `ACTIONS` there. `keycaps.ts` has the names and pictures of keys and buttons, which depend on the make of the controller.
    - `gamepads.ts` follows the controllers, `stickAim.ts` turns the view with a stick, and `rumble.ts` decides what makes them shake. A charge shakes them in time with its sound, which `src/buildups.ts` reads.
    - `aimHelp.ts` is the aim assist for touch and controllers, with the strengths at the top, and `autoFire.ts` casts while the crosshair is on someone, unless Auto fire is turned off in the settings.
- `src/hud.ts` runs what is drawn over the game: the curved life bar (`lifeBar.ts`), the turning spell triangle (`spellWheel.ts`) and the crosshairs (`reticle.ts`). Each spell has its own crosshair, and one morphs into the next. Four gold blades spring out of it when you hit someone, and four larger red ones when you defeat them. A line under it names whoever you eliminate, unless that is turned off in the settings. Each hunter has their own set: gilded and feathered for Kestrel, stone, bronze and tusks for Tusk. All of it reshapes while you are an animal: the bird's crosshair counts her seeds and the jumps she has left. A soft dark edge frames the view through your hunter's eyes, and lifts while you follow the animal.
- `src/touchButtons.ts` draws the phone controls, a set for each hunter. Every button has its own shape, and the large one shows the spell in hand, its charge, and what casting does as an animal.
- `src/input/layout.ts` says where the phone controls are and how large, with what the player changed, and `src/layoutEditor.ts` is the editor for that.
- `src/screen.ts` and the start of `src/style.css` lay the page on its side on a phone held upright, because browsers rarely let a page turn the screen. Everything that needs the size of the screen, or where a finger or a box is, asks `screen.ts`, and the styles use container queries and units (`cqw`) in place of those of the window.
- `src/remap.ts` is the screen for changing keys and buttons. `src/padMenu.ts` finds the way around the menus with a controller, and `src/ahead.ts` picks what lies ahead.
- `src/menu.ts` fills in the menu. Between matches `src/render/view.ts` shows your hunter beside it, or wherever a small screen leaves room for them. Every page should fit a phone without scrolling, on its side from 580 x 320 to 960 x 330 and up to square foldables (750 x 750), and upright (390 x 664). On their side the heights are counted in rows that grow and shrink with the screen, and `--rows` in `src/style.css` says how many each page needs.
- `src/version.ts` has the version number that the menu shows, and the rule for raising it with every update. `CHANGELOG.md` lists every version since the first.
- `src/audio.ts` plays the sounds in `src/assets/sounds`: four recordings, the hunters' voices, and the rest built by `tools/bake-sounds.mjs`. `src/voice.ts` decides when the hunters use their voices.
- `src/loading.ts` runs the loading screen. `index.html` has its markup and a small script that shows the download, which works before the game's code has arrived. The game waits there for a click on Enter, because browsers only allow music after one. The optional Optimize button has `rehearse` in `src/render/view.ts` draw everything once, so nothing is left to load in the middle of a match. Players who chose it before get it when they press Play. Tips change every six seconds or on a click. Sounds and music are files of their own that download in the background, so they never hold up the way in.
- `public/manifest.webmanifest` tells browsers how to install the game, with the icons that `tools/bake-icons.mjs` draws. `src/keeper.worker.ts` is the service worker that keeps the whole game on the device, and `src/install.ts` starts it once the game has loaded. `vite.config.ts` builds it as `sw.js` and gives it the list of files, so it isn't there in `npm run dev`. To try it, use `npm run build` and `npm run preview`.
- `src/settings.ts` has the graphics presets. Phones start on Medium and everything else on High. Interactive ground fog is not part of any preset, and only High turns on the light from spells.
- `src/music.ts` loops the menu and match music. The files in `src/assets/music` end with their own opening mixed under the last notes, so the repeat is seamless.
- `src/glyphs.ts` holds the icons, and `src/style.css` the look of everything outside the 3D scene.
- `src/render` draws the game with Three.js.
    - `hero.ts` and `tusk.ts` build the two hunters. `fighter.ts` moves them both: the fighting stance, running in every direction and a casting move for each spell, with a `STYLE` for each hunter. Bodies and bones load in `body.ts` and arms are posed in `limbs.ts`, with her face in `face.ts`, the paint on her lips in `lips.ts`, hair in `hair.ts`, skin in `skin.ts` and clothes in `outfit.ts`. `garb.ts` paints her bodice and sleeves from lines read straight off her sheet, `gilding.ts` raises the gold along them, and `gem.ts` and `jewels.ts` have her stones. `boots.ts` paints and gilds her boots. Her skirt is in `skirt.ts`: `needlework.ts` cuts and trims its panels, and `fabric.ts` moves the cloth. Her cape is cut and painted in `cape.ts`. `expression.ts` decides what their faces show, from the looks in `kestrelLooks.ts` and `tuskLooks.ts`, and `mouth.ts` cuts the sculpted heads open between the lips and puts teeth and a tongue behind them.
    - `spellLight.ts` has spells and the bird's seeds light up what is around them, as strongly as they hit, and also while they are charged in the hand. Every surface goes through one short list of lights instead of using those of Three.js, and stone looks up in `shelter.ts` which walls are in the way.
    - `bird.ts` has her bird form, which always flies, tilting away from walls that come close, and only runs with its wings tucked in inside tunnels, and `palette.ts` the colours they share. Hawk, her alternate look, has every blue turned to russet.
    - `ownView.ts` is your own body as you look down at it: without the head and the casting arm, which would be in the way, and in the same light as the arm in front of you.
    - `tusk.ts` moves Tusk and `boar.ts` the boar he turns into. `tuskGear.ts` paints the gold, leather and wraps they wear, and `tuskSkirt.ts` swings the strips around his belt. `boarMoves.ts` is how that boar gallops, turns, jumps, charges and stands about. Ivory, his alternate look, has a pale hide and green straps.
    - `change.ts` has the move between hunter and animal, and `tuskChange.ts` how Tusk jumps into his boar and out of it. They go the way the player is moving, and `flurry.ts` the feathers and earth that fly off. The rules switch at once, so controls never wait for it.
    - `arm.ts` has the first-person arm and its gestures, `jointedHand.ts` how a hand's bones bend and how its skin follows and catches the light, `hand.ts` Kestrel's hand and forearm, `sleeve.ts` her sleeve up to the edge of the view, laid over her wrist like cloth whenever that bends, and `jewellery.ts` the gold chains her hand wears, fitted to the skin with `surfaceRay.ts`. `tuskHand.ts` is Tusk's hand and forearm, a model of its own, and what the same hands on his body are drawn with.
    - `heft.ts` is how that hand of Tusk's moves in first person: every cast but Ember's as a table of moments, how it takes up another gesture, how the fingers trail behind such a heavy hand, and how his claws give way to a charge. Kestrel's movements are in `arm.ts`, `flick.ts`, `lob.ts` and `recoil.ts`.
    - `unruly.ts` is the wild magic he holds: it bucks at uneven moments, harder the more there is of it, and `flare` says how hard it lashes out right now, for its light.
    - `carry.ts` is how the body carries that arm along: the swing of the steps, and its weight as you turn, stop, jump and land. `spring.ts` is what makes loose things trail and swing.
    - `recoil.ts` is what Ray's shot does to the hand that casts it, in first person and from outside.
    - `idle.ts` has what hands and bodies do at rest: breathing, shifting weight, and playing with the spell in hand after a few quiet seconds.
    - `flame.ts` is Ember's fire in the hand, for both hunters. It bends along a line that the air pushes around, so it trails behind whatever the hand does, and it grows as Tusk charges. The one in your own hand is so close that it gets a drawing of its own (`CLOSE`), with sheets of light behind each other. `firelight.ts` is the light it throws on that hand, while the lights of the arena step back. `fireball.ts` is Ember in the air, with a tail along its real path. Each is one thing to draw, and `fire.ts` has the flames and colours that they share. Tusk's burns wild: `wildfire.ts` has it surge, sway and lash out in whips, and his fire is made of those sheets of light everywhere (`SHEETS`), in his hand, as others see it and in the air.
    - `held.ts` is the spell in a hunter's hand as everyone else sees it, with a shape and a colour for each so that it can be told from across the arena. The sizes are at the top: it fits in the hand, and `LEAST` sets how small it gets on the screen from far away.
    - `shimmer.ts` bends the picture behind Ember's fire, as hot air does. It copies and redraws only the pixels around each fire, and does nothing without one.
    - `windup.ts` is how a body charges Bolt, and `gathering.ts` the light it gathers: threads that stream in and a ball that shines on whoever holds it.
    - `sparks.ts` has the trails and bursts of the hunters' spells, and the flames on whoever burns.
    - `props.ts` has the pickups and the jump pads.
    - `lob.ts` is the timing of Ember's throw, shared by the hand, the body and the fireball.
    - `hurl.ts` is how a heavy body charges and throws fire without burning itself, as everyone else sees it. `tuskHurl.ts` has Tusk's poses for it: every moment of the charge, the quick throw and the full one. How each hunter carries fire on a run, clear of their arm, is `carry` in their `STYLE`.
    - `flick.ts` is how Kestrel's hand casts Bolt in first person: the arm, the wrist and each finger, and how one shot flows into the next. Both hunters' bodies use it too.
    - `downfall.ts` is what is seen when someone is defeated.
    - `splash.ts` is a charged Bolt landing: a flash, splinters of light, and threads of it that fork over the surface it struck.
    - `shockwave.ts` is the wave that runs over the ground, up walls and around corners when the boar charges into a wall or dives at the ground, and the cracks he leaves. `dust.ts` is the dust that his blows knock up, and `wind.ts` the wind that streams past the edges of the screen as he dashes.
    - `eruption.ts` is Ember's blast: fire that turns to smoke, a wave as wide as the damage, a flash of light and a scorch mark.
    - `bloom.ts` draws the bird's seeds and the burst they open into, and `beam.ts` draws Ray.
    - `conjure.ts` is the light of Bolt and Ray in your own hand, and `bolts.ts` the Bolts in the air. What they draw is Kestrel's, who has mastered it. Tusk's is raw: `crackle.ts` is his light in the hand, `crackleBolts.ts` his shots, `crackleBeam.ts` his Ray, and `unruly.ts` the uneven moments at which it all lashes out.
    - `morph.ts` makes a hunter and their animal grow into each other: head to head, arm to wing or front leg, each part moves, turns and resizes until the two match.
    - `plumage.ts` is the feathers Kestrel's cape turns into, which open one after another along her arms.
    - `relief.ts` makes the castle's stone, wood and iron from their shape: colour, slope, shine, metal and shelter. This runs in workers (`relief.worker.ts`) while the rest of the game loads. `stonework.ts` turns those into materials and adds the damp.
    - `blocks.ts` cuts the arenas' solids into as few pieces of stone as their open sides need, with no gaps between them, and `stoneShades.ts` is the simpler stone that throws the shadows.
    - `stairs.ts` builds each flight of stairs from whole stones. `treads.ts` puts feet and hooves on the steps, and `drape.ts` folds scorch marks, cracks and waves over them.
    - `fixtures.ts` puts everything that is fixed in place into one shape. `sight.ts` leaves out hunters nobody can see, and the shadows of hunters and ornaments that stand in the shade already. `world.ts` keeps what is hidden out of the work.
    - `scenery.ts` has the arenas' surfaces and sky, `mews.ts` the ornaments of the Mews and `fires.ts` the braziers. `skyline.ts` builds the ruined castle beyond the walls in code, as four meshes with two small pictures, so it adds almost nothing to the download. `sky.ts` sets the time of day in each arena, night for the castle and sunset for the Mews: a photographed sky, which also lights the reflections, and the light that goes with it. `mist.ts` has the haze and the fog on the ground.
    - `mistGrid.ts` is the fog as something that moves, for the Interactive setting: a flat grid over the arena with how thick it is and how the air flows. `MIST` at the top has its area, cell size, damping, swirl and how strongly it is stirred. `stirring.ts` turns what hunters, animals and spells do into pushes on that grid.
- `tools/bake-kestrel-hand.mjs` builds Kestrel's first-person hand and forearm, from the same source files as the bodies below. `sculpt-kestrel-hand.mjs` gives a real woman's hand her slender proportions, pads and nails, after her jewellery sheet, and `kestrel-hand-skin.mjs` draws the folds of her palm and joints and her colours. `real-hand.mjs` finds the joints and decides how the skin follows them, `paint.mjs` makes the pictures and the model, and `noise.mjs` has the patterns.
- `tools/bake-tusk-hand.mjs` builds Tusk's, from the same source files as the bodies below. `sculpt-tusk-hand.mjs` starts from a real man's hand with all its joints, and makes a brute's hand with claws of it, after the close-ups on his sheet. `tusk-hand-skin.mjs` draws the folds, wrinkles, veins and colours, `tusk-bracer.mjs` winds the leather and the gold band around his arm, and `tusk-hair.mjs` grows the hair. `solid.mjs` tells what lies near any place on it, and `unfold.mjs` lays it all out flat for its pictures.
- `tools/bake-sounds.mjs` builds the spell, hit and movement sounds from filtered noise, rough tones, struck stone and echo, each to a set loudness. Name some, as in `node tools/bake-sounds.mjs bolt`, to build only those.
- `tools/cut-voice.mjs` cuts Kestrel's voice out of longer recordings, which are not in the repository, and evens out how loud the takes are. It also turns them into Tusk's voice, which needs an ffmpeg with `rubberband`.
- `tools/bake-body.mjs` builds her body, with the stylised face shaped by `tools/sculpt-face.mjs`, the sleeves of `sew-sleeves.mjs` and the boots of `make-boots.mjs`. The top of the file says where to get its source files.
- `tools/bake-bird.mjs` builds her bird, feather by feather. `bird-eyes.mjs` gives it her eyes and `gilding.mjs` its gold trim. They need no source files.
- `tools/bake-tusk.mjs` builds Tusk from the same source files. `clay.mjs` is the sculpting kit, `sculpt-tusk.mjs` his head and back, `tusk-chest.mjs` his chest, `sculpt-boar.mjs` the boar, `tusk-parts.mjs` their fur, horn and metal, `tusk-body-hands.mjs` puts his first-person hand and its leather on both arms (so make that one first), `simplify.mjs` takes away the triangles that change nothing you can see, and `mesh.mjs` is what all the body tools share.

## Credits

The music is by Rabih, and so are the sounds of a charged Ember, Kestrel's second Bolt charge, its release and a takedown.

Kestrel's voice was made by Rabih with [ElevenLabs](https://elevenlabs.io) text to speech, and Tusk's is made out of the same recordings. The `voice-` files are part of this game. ElevenLabs' terms apply to them, which among other things rule out training AI on them.

The way the joints of Kestrel's first-person hand rest and turn comes from the generic hand in [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles), under the MIT licence in `public/hand-license.txt`.

The bodies of the main character and Tusk, and the hands that both see in front of them, start from the [MakeHuman](http://www.makehumancommunity.org/) base body, which is public domain (CC0). Their proportions, clothes and hair, her face, and his claws, head, feet and boar are our own.

The lettering is [Grenze](https://github.com/Omnibus-Type/Grenze) and [Grenze Gotisch](https://github.com/Omnibus-Type/Grenze-Gotisch), under the SIL Open Font License in `public/font-license.txt`.

Both skies start from a daytime HDRI by [Poly Haven](https://polyhaven.com/hdris), as packed in [@pmndrs/assets](https://github.com/pmndrs/assets), in the public domain (CC0).
