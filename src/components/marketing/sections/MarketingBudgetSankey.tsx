"use client";

// The landing page's Budget Sankey (G45-D): the Budget Tracker's own SVG renderer (BudgetSankeySvg) over a graph the server already built and
// reconciled, with only the hover/selection state the renderer needs. Inside the marketing page's dark theme scope, so its var(--text-*) labels
// resolve to the dark palette whatever the visitor's app theme is. The renderer's draw-in animation already stops under prefers-reduced-motion.

import { useMemo, useState } from "react";
import BudgetSankeySvg, { type SankeyHover } from "@/components/budget/BudgetSankeySvg";
import { layoutSankey, type SankeyGraph } from "@/lib/budget/budgetSankey";

export default function MarketingBudgetSankey({ graph, fiscalYear, totalResources }: { graph: SankeyGraph; fiscalYear: string; totalResources: number }) {
  const layout = useMemo(() => layoutSankey(graph, { height: 620 }), [graph]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hover, setHover] = useState<SankeyHover | null>(null);
  return (
    <div className="overflow-x-auto">
      <BudgetSankeySvg layout={layout} graph={graph} selectedId={selectedId} hover={hover} totalResources={totalResources} fiscalYear={fiscalYear} onSelect={setSelectedId} onHover={setHover} />
    </div>
  );
}
