import { PERSONA_LABEL } from "@/lib/chart";
import { pct } from "@/lib/format";
import { evalOutcome } from "@/lib/outcome";
import type { EvalQuestion } from "@/types";
import { Panel } from "./Panel";
import { Table, Td, Th } from "./ui/table";

function Cell({ num, den, bad }: { num: number; den: number; bad?: boolean }) {
  if (!den) return <Td className="text-right text-ink-3">–</Td>;
  return (
    <Td className="px-2 text-right whitespace-nowrap">
      <span className={bad && num > 0 ? "font-semibold text-warn-dark" : "text-ink"}>{num}/{den}</span>
      <span className="ml-1.5 text-sm text-ink-3">{pct(num, den, 0)}</span>
    </Td>
  );
}

function CardRow({ label, num, den, bad }: { label: string; num: number; den: number; bad?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-ink-2">{label}</dt>
      <dd className={den ? (bad && num > 0 ? "font-semibold text-warn-dark" : "text-ink") : "text-ink-3"}>
        {den ? <>{num}/{den}<span className="ml-1.5 text-sm text-ink-3">{pct(num, den, 0)}</span></> : "–"}
      </dd>
    </div>
  );
}

export function PersonaTable({ questions, className }: { questions: EvalQuestion[]; className?: string }) {
  const personas = [...new Set(questions.map((q) => q.persona))].filter((p) => questions.some((q) => q.persona === p && q.type !== "injection"));
  const rows = personas.map((p) => {
    const qs = questions.filter((q) => q.persona === p);
    const ans = qs.filter((q) => q.type === "answerable");
    const un = qs.filter((q) => q.type === "unanswerable");
    return {
      p, n: ans.length + un.length,
      correct: ans.filter((q) => evalOutcome(q) === "correct").length, nAns: ans.length,
      refused: un.filter((q) => q.refused).length, nUn: un.length,
      falseRef: ans.filter((q) => q.refused).length,
    };
  });
  return (
    <Panel className={className} title="By persona" question="Quality by user type" flush
      info="Correct and false refusal are over answerable questions; injection items are excluded.">
      <ul className="divide-y divide-line border-t border-line md:hidden">
        {rows.map((r) => (
          <li key={r.p} className="px-6 py-3">
            <div className="flex items-baseline justify-between"><span className="text-base font-semibold text-ink">{PERSONA_LABEL[r.p] ?? r.p}</span><span className="text-sm text-ink-2 tnum">n = {r.n}</span></div>
            <dl className="mt-1 text-cell tnum">
              <CardRow label="Correct" num={r.correct} den={r.nAns} />
              <CardRow label="Refused unanswerable" num={r.refused} den={r.nUn} />
              <CardRow label="False refusal" num={r.falseRef} den={r.nAns} bad />
            </dl>
          </li>
        ))}
      </ul>
      <Table className="hidden md:table">
        <thead>
          <tr>
            <Th>persona</Th>
            <Th className="text-right">n</Th>
            <Th className="text-right whitespace-normal">correct</Th>
            <Th className="text-right whitespace-normal">refused unanswerable</Th>
            <Th className="text-right whitespace-normal">false refusal</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.p}>
              <Td className="whitespace-nowrap">{PERSONA_LABEL[r.p] ?? r.p}</Td>
              <Td className="text-right">{r.n}</Td>
              <Cell num={r.correct} den={r.nAns} />
              <Cell num={r.refused} den={r.nUn} />
              <Cell num={r.falseRef} den={r.nAns} bad />
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
