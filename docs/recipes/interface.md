# The interface

`worker/public/session.css` holds the layout, `worker/public/kerb.css` (loaded after it) the look. New colours go into `kerb.css`.

Two marks, each with one meaning:

- **The painted kerb** (`var(--kerb)`, red and white stripes at the foot) marks where you are: the open page, the open tab, the circuit, team and livery in use. Nothing else gets stripes, except the button that starts the drive.
- **White road paint** (`var(--paint)` with `var(--tar)` for the letters) marks what has been chosen: a length, a rule, a level, your own row in a table.

The rest:

- Greys come from asphalt: `--asphalt`, `--panel2`, `--raised`. No navy, no glow, no coloured outlines around boxes.
- Kerb red on its own is the one button that matters most on a page. Turquoise is for live data while driving. Yellow is the focus frame.
- Titles are Barlow in capitals, everything else is written as in a sentence. Times and distances in tables use the mono face.
- Say what a button does for the player. Technical words (STUN, relay) stay in the code.
- A finger needs 40 px on touch screens, letters at least 12 px.

Look at every screen before and after a change, through the shared queue:

```
node tools/ui-shots.mjs <folder> --sizes desk,laptop,phone,wide
```

It prints cut text, small type, things beyond the edge and buttons too small for a finger. `tools/grid-layout-check.mjs` walks the menus with a controller at many window sizes.
