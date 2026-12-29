"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import type { ChartRow } from "@/lib/chart";

const CellBarChart = dynamic(
  () =>
    import("@/components/report/bar-chart").then(
      (module) => module.CellBarChart,
    ),
  { ssr: false },
);

const HEIGHT = 224;
const HEIGHT_PER_VALUE = 28;

/**
 * Keeps the space for a chart and draws it once it comes into view. A file can
 * have hundreds of columns, and a closed one is never in view.
 */
export function LazyChart({
  rows,
  horizontal = false,
}: {
  rows: ChartRow[];
  horizontal?: boolean;
}) {
  const place = useRef<HTMLDivElement>(null);
  const [wasSeen, setWasSeen] = useState(false);

  useEffect(() => {
    if (!place.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setWasSeen(true);
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(place.current);
    return () => observer.disconnect();
  }, []);

  const height = horizontal ? rows.length * HEIGHT_PER_VALUE + 10 : HEIGHT;
  return (
    <div ref={place} style={{ height }}>
      {wasSeen && <CellBarChart rows={rows} horizontal={horizontal} />}
    </div>
  );
}
