# Caleb's Cove

A Christmas corner on the web: a 3D bonfire in the snow, a gratitude corkboard, a memories photo album, games, and Christmas music that keeps playing as you move between pages.

Static site (no build step). Hosted on GitHub Pages; shared data in Supabase.

## Set up the shared data
1. Create a free project at https://supabase.com.
2. In SQL Editor, paste `setup.sql` and run it.
3. Put the Project URL and anon public key into `config.js`.

## Credits
- Music videos play through the official YouTube player from the artists' channels.
- Fireside carols: arrangements recorded with the Salamander Grand Piano by Alexander Holm (CC BY 3.0).
- 3D: three.js (MIT).

## Pip's AI helper

Pip's chat replies come from a free Cloudflare Worker called `caleb-cove-pip`. It has no key, only a Workers AI binding named `AI`.

- `ai/pip-worker.js` is the source. `ai/pip-worker.min.js` is the built copy that gets pasted into Cloudflare (Edit code, then Deploy). Rebuild it with `npx terser ai/pip-worker.js --module -c passes=2 -m --ecma 2022 -o ai/pip-worker.min.js`.
- `pipUrl` in `config.js` points to the Worker. Leave it empty to make Pip use only written lines.
- Open the Worker's address in a browser to check it. It should say "Pip is awake."
- The Worker only answers the site's own addresses. If the site moves, add the new address to `ORIGINS`.
