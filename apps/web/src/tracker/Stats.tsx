import { rejectStages, statuses, type Statistics } from "@tracker/shared";
export function Stats({ stats }: { stats: Statistics }) {
  return <><h1>Statistics</h1><div className="metrics">{[
    ["Total applied", stats.totalApplied], ["Reached interview", stats.interviewed],
    ...statuses.map(s => [s, stats.counts[s]])
  ].map(([label, n]) => <div key={label}><span>{label}</span><strong>{n}</strong></div>)}</div>
  <section><h2>Rejections by stage</h2><table><thead><tr><th>Stage at rejection</th><th>Applications</th></tr></thead>
  <tbody>{rejectStages.map(s => <tr key={s}><td>{s}</td><td>{stats.rejected[s]}</td></tr>)}</tbody></table></section></>;
}
