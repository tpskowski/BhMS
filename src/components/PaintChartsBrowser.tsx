import { useMemo, useState } from "react";
import { ExternalLink, Search, X } from "lucide-react";
import { filterPaintChart, paintChartCount, paintCharts } from "../paint-charts";
import { paintSwatchStyle } from "../paint-colors";

export function PaintChartsBrowser() {
  const [range, setRange] = useState("pro-acryl");
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("source");
  const charts = useMemo(() => paintCharts.filter((chart) => range === "all" || chart.id === range), [range]);
  const types = useMemo(() => [...new Set(charts.flatMap((chart) => chart.paints.map((paint) => paint.subtype)))].sort(), [charts]);
  const results = useMemo(() => charts.map((chart) => ({ chart, paints: filterPaintChart(chart, query, type, sort) })), [charts, query, type, sort]);
  const count = results.reduce((sum, result) => sum + result.paints.length, 0);

  function reset() { setQuery(""); setType("all"); setSort("source"); }

  return <section className="paint-charts-browser" aria-label="Paint charts">
    <div className="chart-controls">
      <label className="filter-field"><span>Chart</span><select aria-label="Choose paint chart" value={range} onChange={(event) => { setRange(event.target.value); setType("all"); }}>
        <option value="all">All charts · {paintChartCount.toLocaleString()} paints</option>
        {paintCharts.map((chart) => <option key={chart.id} value={chart.id}>{chart.brand} — {chart.name} ({chart.paints.length})</option>)}
      </select></label>
      <label className="search-field"><Search size={16} aria-hidden="true" /><input aria-label="Search paint charts" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names, codes, colours…" />{query && <button type="button" aria-label="Clear chart search" onClick={() => setQuery("")}><X size={14} /></button>}</label>
      <label className="filter-field"><select aria-label="Filter chart by paint type" value={type} onChange={(event) => setType(event.target.value)}><option value="all">All types</option>{types.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="filter-field"><select aria-label="Sort chart paints" value={sort} onChange={(event) => setSort(event.target.value)}><option value="source">Chart order</option><option value="name">Name A–Z</option><option value="code">Product code</option></select></label>
    </div>
    <div className="chart-summary"><span role="status">{count.toLocaleString()} {count === 1 ? "paint" : "paints"} shown</span><span>Approximate PDF colours; finishes and physical paint may differ.</span></div>
    {results.filter(({ paints }) => paints.length).map(({ chart, paints }) => <section key={chart.id} className="paint-chart" aria-labelledby={`chart-heading-${chart.id}`}>
      <header className="paint-chart-heading"><div><span className="eyebrow">{chart.brand}</span><h2 id={`chart-heading-${chart.id}`}>{chart.name} <small>{paints.length} / {chart.paints.length}</small></h2></div>
        <a href={`${chart.source.url}#page=${chart.pages[0]}`} target="_blank" rel="noreferrer">Source PDF · {chart.pages.length > 1 ? "pages" : "page"} {chart.pages.join(", ")} <ExternalLink size={13} /></a>
      </header>
      <details className="chart-coverage"><summary>Chart coverage</summary><p>{chart.coverage} This reflects the supplied PDF, including its known gaps.</p></details>
      {chart.paints[0]?.colorFaces && <p className="chart-face-key">Three-part dots show the cube’s top, left and right colours. Secondary names appear below the official names.</p>}
      <ul className="paint-chart-grid" aria-label={`${chart.name} swatches`}>
        {paints.map((paint) => <li key={paint.id}>
          <span className={`chart-colour${paint.colorFaces ? " chart-colour-faces" : ""}`} style={paintSwatchStyle(paint.colorHex, paint.colorFaces)} role="img" aria-label={paint.colorFaces ? `Approximate colours: top ${paint.colorFaces.top}, left ${paint.colorFaces.left}, right ${paint.colorFaces.right}` : `Approximate colour ${paint.colorHex}`} title={paint.colorFaces ? `Top ${paint.colorFaces.top} · Left ${paint.colorFaces.left} · Right ${paint.colorFaces.right} · PDF page ${paint.page}` : `${paint.colorHex} · PDF page ${paint.page}`} />
          <div><strong>{paint.name}</strong>{paint.secondaryName && <small className="paint-secondary-name">{paint.secondaryName}</small>}<small>{[paint.productCode, paint.subtype === "Unspecified" ? "Type unspecified" : paint.subtype].filter(Boolean).join(" · ")}</small></div>
        </li>)}
      </ul>
    </section>)}
    {!count && <div className="table-empty"><p>No paints match these filters.</p><button className="button-secondary" type="button" onClick={reset}>Reset chart filters</button></div>}
  </section>;
}
