"use client";

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { STATUS_LABEL, type RowStatus } from "../lib/health";

const COLORS: Record<RowStatus, string> = {
  green: "#16a34a",
  amber: "#d97706",
  red: "#dc2626",
  planning: "#9ca3af",
};

const ORDER: RowStatus[] = ["red", "amber", "green", "planning"];

export default function HealthPieChart({ counts }: { counts: Record<RowStatus, number> }) {
  const data = ORDER.filter((s) => counts[s] > 0).map((s) => ({
    key: s,
    name: STATUS_LABEL[s],
    value: counts[s],
  }));
  const summary = ORDER.map((s) => `${counts[s]} ${STATUS_LABEL[s].toLowerCase()}`).join(", ");

  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-neutral-500">No projects to chart yet.</p>;
  }

  return (
    <div className="h-56 w-full" role="img" aria-label={`Project health: ${summary}`}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={45}
            outerRadius={80}
            paddingAngle={2}
            stroke="none"
          >
            {data.map((d) => (
              <Cell key={d.key} fill={COLORS[d.key]} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value, name) => [`${value} project${value === 1 ? "" : "s"}`, String(name)]}
            contentStyle={{
              background: "rgba(255,255,255,0.97)",
              color: "#111",
              borderRadius: 8,
              fontSize: 12,
              border: "1px solid #ddd",
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
