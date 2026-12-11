"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesPoint } from "../lib/progress";

/** Planned vs reported overall progress, week by week. */
export default function ProgressChart({
  series,
  currentWeek,
}: {
  series: SeriesPoint[];
  currentWeek: number;
}) {
  return (
    <div className="h-56 w-full" role="img" aria-label="Line chart of planned versus reported project progress by week">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.15} />
          <XAxis dataKey="label" tick={{ fill: "currentColor", fontSize: 11 }} />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            unit="%"
            tick={{ fill: "currentColor", fontSize: 11 }}
          />
          <Tooltip
            formatter={(value, name) => [`${value}%`, name === "planned" ? "Planned" : "Reported"]}
            contentStyle={{
              background: "rgba(255,255,255,0.97)",
              color: "#111",
              borderRadius: 8,
              fontSize: 12,
              border: "1px solid #ddd",
            }}
          />
          <Legend
            formatter={(value) => (value === "planned" ? "Planned" : "Reported")}
            wrapperStyle={{ fontSize: 12 }}
          />
          <ReferenceLine
            x={`W${currentWeek}`}
            stroke="#6366f1"
            strokeOpacity={0.5}
            strokeDasharray="2 4"
            label={{ value: "Now", position: "top", fill: "#6366f1", fontSize: 11 }}
          />
          <Line
            type="monotone"
            dataKey="planned"
            stroke="#9ca3af"
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="actual"
            stroke="#6366f1"
            strokeWidth={2.5}
            dot={{ r: 4 }}
            connectNulls
            name="actual"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
