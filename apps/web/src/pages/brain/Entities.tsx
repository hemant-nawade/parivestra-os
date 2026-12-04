import { useState } from 'react';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { fetchEntities, fetchEntityFacts } from '@/lib/brain';
import { useQuery } from '@/lib/useQuery';

export default function Entities() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const entities = useQuery(() => fetchEntities(search || undefined), [search]);
  const facts = useQuery(
    () => (selected ? fetchEntityFacts(selected) : Promise.resolve([])),
    [selected]
  );

  if (entities.error) return <ErrorBox error={entities.error} />;

  const rows = entities.data ?? [];
  const current = rows.find((r) => r.id === selected) ?? null;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Entity cards</h1>
        <p className="mt-0.5 text-[13.5px] text-muted">
          Har brand, partner, network aur person ka live card. Har fact apne source ke saath.
        </p>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by name…"
        className="h-9 w-full max-w-sm rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-navy"
      />

      <div className="flex gap-3.5">
        <Card className="w-[340px] shrink-0" title="Cards" right={`${rows.length}`}>
          {rows.length === 0 ? (
            <Empty>Koi card nahi mila.</Empty>
          ) : (
            <ul className="max-h-[520px] divide-y divide-line/60 overflow-y-auto">
              {rows.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(e.id)}
                    className={`w-full px-1 py-2 text-left ${
                      selected === e.id ? 'bg-canvas' : ''
                    }`}
                  >
                    <div className="text-[13.5px] font-semibold">{e.name}</div>
                    <div className="text-[11.5px] text-muted">
                      {e.kind}
                      {e.industry ? ` · ${e.industry}` : ''}
                      {e.track ? ` · ${e.track}` : ''}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex-1" title={current ? current.name : 'Select a card'}>
          {!current && <Empty>Left se koi card choose karo.</Empty>}
          {current && (
            <>
              {current.summary && (
                <p className="mb-3 text-[13.5px] leading-relaxed text-[#3B4A62]">
                  {current.summary}
                </p>
              )}
              {(facts.data ?? []).length === 0 ? (
                <Empty>Is card pe abhi koi current fact nahi.</Empty>
              ) : (
                <table className="w-full border-collapse">
                  <tbody className="text-[13px]">
                    {(facts.data ?? []).map((f) => (
                      <tr key={f.id} className="border-b border-line/60 last:border-0">
                        <td className="w-[180px] py-2 pr-3 font-semibold text-navy">{f.label}</td>
                        <td className="py-2 pr-3 text-[#40506B]">{f.value}</td>
                        <td className="py-2 text-right text-[11px] text-muted">
                          {f.source_note ?? (f.doc_id ? 'doc' : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
