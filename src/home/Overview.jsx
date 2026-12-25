/**
 * =============================================================================
 * src/home/Overview.jsx — "The controls" on the home page
 * =============================================================================
 * A short tour of the common controls, in place of the old glass UI lab
 * (the Playground and the Config builder do everything the lab did, and
 * more). Each tile is a small see-through window onto the same photo the
 * Playground uses, with ONE live control in it, a line about it, and a link
 * to its Playground page for the knobs and the code.
 *
 * The demos are the Playground's own (docs/controls.jsx, CONTROLS[].Demo),
 * run with each page's starting knob values — so a tile always shows exactly
 * what its Playground page opens with, and there's one place to fix a demo.
 *
 * The photo: global.backgroundImage (a preset pack, so the page's own config
 * stays on top) — the base glass canvas refracts it, and each tile shows a
 * CSS copy of it fixed to the window and clipped to the tile (docs.css
 * .docBackdrop / .docBackdropImg, the same trick as the Playground's stage).
 * As there, nothing may set z-index / overflow / transform on a tile window:
 * the controls' HTML has to stack with the glass canvases.
 * =============================================================================
 */
import { GlassButton } from 'glassparency';
import { PAGES } from '../docs/pages';
import { hrefFor } from '../docs/route';
import { BACKDROPS } from '../lab/backdrops';
import './overview.css';

/** The tiles, in order: a Playground page id + the line shown under it. */
// Bento (overview.css): `size` = the tile's place in the grid — big (2 × 2), wide (2 × 1) or
// one cell. The tab bar gets the big tile: it is 362 px wide and needs the room.
const TILES = [
  { id: 'tab-bar', size: 'big', text: 'The floating tab bar: press or drag the selection and it lifts into a lens that follows your finger.' },
  { id: 'button', values: { set: 'pair' }, text: 'Apple’s .glass and .glassProminent buttons, in every control size.' },
  { id: 'switch', text: 'Apple’s toggle: the knob turns into clear glass while you drag it.' },
  { id: 'slider', size: 'wide', text: 'Drag the knob or tap the track; the fill shows through the glass.' },
  { id: 'segmented', size: 'wide', text: 'One glass lens slides between the options.' },
  { id: 'menu', size: 'wide', text: 'Menus grow out of their button as one piece of glass, and shrink back into it.' },
];

/** A Playground page's starting knob values (as docs/Playground.jsx opens it). */
const startValues = (page) => Object.fromEntries((page.knobs || []).map((k) => [k.key, k.type === 'glass' ? null : k.value]));

/** One tile: the live control over the photo, then its name, line and link. */
function Tile({ page, text, size, values }) {
  const Demo = page.Demo;
  return (
    <article className={`ovTile${size ? ` ovTile-${size}` : ''}`}>
      <div className="docStage ovStage">
        <div className="docBackdrop" aria-hidden="true" data-glass-ignore="">
          <div className="docBackdropImg" data-glass-ignore="" data-glass-backdrop="" style={{ backgroundImage: `url("${BACKDROPS.lake.url}")` }} />
        </div>
        {page.dim > 0 && <div className="docDim" aria-hidden="true" style={{ background: `rgba(0,0,0,${page.dim})` }} />}
        {/* data-glass-in-picture: the controls stay in the page picture, so the nav bar refracts them */}
        <div className="docStageBody ovStageBody" data-glass-in-picture="">{Demo ? <Demo v={{ ...startValues(page), ...values }} /> : null}</div>
      </div>
      <div className="ovText">
        <h3>{page.title}</h3>
        <p>{text}</p>
        <a className="ovLink" href={hrefFor('playground', page.id)}>
          Open in the Playground <span aria-hidden="true">→</span>
        </a>
      </div>
    </article>
  );
}

/**
 * The section. Its call to action is a 2.0 GlassButton (the tuned
 * .glassProminent button), like the nav's.
 */
export default function Overview() {
  // (2.0: no global.backgroundImage — 1.5's base canvas painted it under the whole page; the
  // tile windows' own photos are drawn as glass backdrops, [data-glass-backdrop])
  const tiles = TILES.map((t) => ({ ...t, page: PAGES.find((p) => p.id === t.id) })).filter((t) => t.page);
  return (
    <section className="overview" id="controls">
      <div className="wrap">
        <div className="ovHead">
          <p className="kicker">The controls</p>
          <h2 className="ovTitle">Every control, in glass.</h2>
          <p className="ovLede">
            Glassparency 2.0: Apple’s iOS 27 Liquid Glass controls, measured against SwiftUI. Buttons, switches,
            sliders, tab bars, menus, sheets and more. Here are six; the Playground has all of them, with live
            settings and React code to copy.
          </p>
        </div>
        <div className="ovGrid">
          {tiles.map((t) => (
            <Tile key={t.id} page={t.page} text={t.text} size={t.size} values={t.values} />
          ))}
        </div>
        <div className="ovCta">
          <GlassButton buttonStyle="glassProminent" label="Open the Playground" action={() => { window.location.hash = '#/playground'; }} />
        </div>
      </div>
    </section>
  );
}
