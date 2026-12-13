# UI recommendations

Every claim below was measured in Chromium at four viewport widths rather than guessed, with the
numbers and the source line quoted. The file is 8309 lines with 100 calculator panels and 613 element
ids, so the layout machinery is already decent: no horizontal document overflow at any width from
1440 down to 390, zero page errors, and `.calc-grid` collapses 4 columns at 1440 to 2 at 1024 and 768
to 1 at 390 cleanly.

The problems are not layout breakage. They are that the most safety-relevant text is the smallest text
on the page, that 100 panels have no structure to scan, and that nothing an engineer types is
shareable.

# 1. The caveats are set in the smallest type on the page - DONE (730aa4b)

Measured font sizes in the calculator panels, identical at 1440 and 390:

| element | size before | size now | line |
|---|---|---|---|
| `.calc h4` | 11px | **12px** | 159 |
| `.calc .out` | 11px | **12px** | 169 |
| `.calc .hint` | **9px** | **11px** | 174 |
| `.calc-search input` | 12px | 12px | 161 |

The hint is the text that carries the caveats, and it is the smallest thing on the page. Read what
those hints actually say in the panels built recently:

- the intrinsic carrier density panel: holding `Eg` constant ignores the Varshni narrowing and
  **understates the rise**, and absolute `n_i` needs `Nc` and `Nv`, so no carrier figure is printed
- the subthreshold panel: the body-effect factor is left out entirely because no oxide thickness exists
- the E12 capacitor panel: tolerance stacks on top of the rounding

These are the sentences that stop someone from trusting a number they should not trust, and they rendered
at 9px in muted colour, which is the least readable combination available. A muted colour paired with 9px
is where low contrast and small type compound, and the accessibility suite measures contrast ratios rather
than size, so it cannot catch this.

Shipped as 11px for the hint rather than 11-12px, so the hierarchy is title 12px >= figure 12px >= hint
11px: the caveat stays visibly a caveat but is no longer the smallest text on the page. Checking the
hints afterwards surfaced a real bug in the part weight panel, which concatenated the strength figure
into the caveat with no delimiter for alloys and printed "215 MPaSimple shapes only"; the figure is now
its own `.out` block. A test now asserts title >= figure >= hint in every caveated panel, and that no
two sentences abut without a delimiter, with chemistry and unit tokens (NaCl, pKa, kPa, kWh, kHz) named
explicitly so the rule stays quiet.

# 2. 100 panels in one flat grid, with nothing to scan - DONE (730aa4b)

`.calc-grid` is `repeat(auto-fill, minmax(340px, 1fr))` at line 157, so every panel is the same visual
weight and there are no section headings between them. There is a filter (`toolsSearch`, line 6931) that
matches title plus hint text and ANDs whitespace-separated tokens, which works correctly - "noise" leaves
6 of 100 visible, "bandgap" leaves 1.

But a filter requires knowing the term, and it gives no orientation: `toolsFilterInfo` is **empty when no
query is entered**, so on opening the tab the user sees 100 undifferentiated cards and no count. Two
changes:

- group panels under domain headings (electrical, thermal, mechanical, fluids, semiconductors) so the tab
  can be scanned rather than searched, which also fixes the "bandgap" case above - a user hunting for
  semiconductor panels gets one card because only one card happens to contain that word
- show the total when the query is empty, so the filter reports "100 calculators" rather than nothing

Shipped: seven headings - Chemistry and materials, Electrical and power distribution, Electronics and
semiconductors, Thermal and heat, Mechanical and structural, Fluids and process, Reference - spanning the
full grid width, plus the visible count. The groups live in one `CALC_DOMAINS` list applied by regrouping
the cards at render time, so the render literal is untouched and an unlisted title falls into a "More
calculators" bucket the test asserts is empty. Headings hide when every card beneath them is filtered out,
so "weld" narrows to 3 of 100 under two headings with no orphan heading left visible.

# 3. Wide tables scroll on mobile with no affordance

At 390px the tools tab contains a 10-column sortable quick-reference table measuring **432px wide inside
a 344px parent with `overflow-x: auto`**. Its last column sits at 455px, which is **65px past the fold**,
and the document itself does not scroll (`scrollWidth` stays 390), so nothing in the viewport signals
that there is more to see. A user on a phone simply does not know those columns exist.

This reproduces across repeated runs, so it is not a transient measurement. Options, cheapest first: a
scroll-shadow or edge gradient on the container, which CSS can do without JS; or collapsing the widest
tables to fewer columns under the existing 700px breakpoint that `.dgrid` already uses at line 101.

# 4. Nothing an engineer types is shareable

Hash state exists and works: `state.tab` is persisted (`h.t` at line 1889 and restored at 1970), and
`restoreHash` at line 1936 guards against truncated escapes so a hand-typed `#q=50%` cannot blank the
page. But it covers tab, search, filter, colour-by and comparison only. **No calculator input is in the
hash, and no panel has an anchor.**

So an engineer who has filled in an RC panel or a bandgap reference cannot send a colleague a link that
reproduces it, which is the main reason a calculation tool gets used in a team rather than alone. The
fix follows existing machinery rather than inventing new: add the calculator values to the hash object
and give each panel an id anchor so `#calc=rc` can open the tab, scroll to that card and focus it.

# 5. Reset does not touch the calculators - DONE

The global `Reset` button (line 320, wired at 8240) clears search, filter, colour-by, cell value,
temperature unit and comparison, all of which are table state. It leaves every one of the 100 calculator
inputs untouched, so after working through several panels there is no way back to defaults short of
reloading.

Shipped as the per-panel reset, which is what someone actually wants when one field is wrong: all **98
panels with inputs** now carry a `reset` button beside the title, each labelled `Reset <panel> to its
defaults`. The defaults are captured from the rendered markup once, before `restoreToolsState()` can
overwrite them with stored ones, so a panel left non-default by an earlier visit still resets to the
value it was rendered with rather than to a hand-written copy that could drift. The reset writes through
`fireField`, the same path a typed value takes, so the report, the saved state and the storage all
follow it; the test asserts `ptTools` holds the restored formula after the click. The button sits beside
the title in a new `.calc-head` row rather than inside `<h4>`, because the title text is what the filter
indexes and what the domain headings are keyed by, so a button inside the heading would corrupt both.

Fixing this exposed a second defect that had nothing to do with reset: a report rewrites its panel with
`innerHTML`, which discards the `.scroll-x` wrapper and the per-table CSV button that `wrapWideTables()`
added at render, so **typing into any panel silently removed its export button** until the tab was
rebuilt. Molar mass measured `{scroll-x: true, csvbtn: true}` before an edit and `{false, false}` after,
with no duplicate nodes. A delegated `wrapWideTables(card)` on the tools view now restores both after any
field or chain-button write, and is idempotent.

# 6. The filter indexes titles and hints but not labels or synonyms

`toolsFilter` at line 6913 builds its haystack from `h4` plus `.hint` only. Field labels and computed
output are not indexed, and there is no synonym map, so a search for "cap" misses capacitor panels while
"bandgap" returns exactly one card. Indexing the field labels is cheap and would make the filter match
what a user would type from the panel in front of them.

Note the grouping in 2 softens this but does not replace it: the headings give orientation, while the
missing synonym map still means "cap" finds nothing.

# What is already fine, and should not be touched

Worth saying, because a UI pass tends to churn working code:

- responsive collapse at 1440, 1024, 768 and 390 is clean, with no horizontal document overflow at any
  of them
- the tab strip wraps (`flex-wrap` at line 36) and the tabs are keyboard-reachable with `role="tablist"`,
  `aria-selected` and `tabindex`
- hash restoration is defensive about malformed input, with a comment explaining why a bad pair is
  skipped rather than thrown
- the accessibility suite measures contrast and keyboard operation, so colour and focus are covered even
  though type size is not

# Suggested order

1. **Hint typography** - done. One CSS edit, and it makes the caveats legible.
2. **Section headings plus a visible count** - done. 100 panels are now scannable, not searchable-only.
3. **Per-panel reset** - done. 98 panels escape a wrong figure without reloading, and the fix repaired the
   export button that edits were dropping.
4. **Mobile scroll affordance** - the 65px of hidden table is real but needs a design decision.
5. **Calculator values in the hash** - the largest change, and the one that makes results shareable.
6. **Broader filter indexing** - smallest, do it last.