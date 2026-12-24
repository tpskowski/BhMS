import { PaintChartsBrowser } from "../components/PaintChartsBrowser";
import { SuppliesNavigation } from "../components/SuppliesNavigation";
import { paintChartCount, paintCharts } from "../paint-charts";

export function PaintChartsPage() {
  return <section className="page paint-charts-page">
    <header className="page-heading compact-page-heading"><span className="eyebrow">Paint reference</span><h1>Paint charts</h1><p>{paintCharts.length} PDF charts · {paintChartCount.toLocaleString()} paint swatches, rebuilt as searchable HTML.</p></header>
    <SuppliesNavigation />
    <PaintChartsBrowser />
  </section>;
}
