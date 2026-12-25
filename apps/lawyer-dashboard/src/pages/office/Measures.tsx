export function Measures({ items }: { items: [string, string][] }) {
  return <dl className="reg-counts">{items.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>;
}
