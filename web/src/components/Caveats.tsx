import { getEvalCaveats } from "@/api";
import { useAsync } from "@/lib/useAsync";
import { SkeletonRows } from "./StateViews";
import { Panel } from "./Panel";

/** Methodology honesty: the caveats scripts/render_readme.py computes for the README, served by the API. */
export function Caveats({ session, className }: { session: number; className?: string }) {
  const c = useAsync(getEvalCaveats, [session]);
  return (
    <Panel className={className} title="Caveats" question="What these numbers don't show"
      info="Same text as the README's Evaluation section, computed from the same run.">
      {c.loading && <SkeletonRows rows={3} cols={1} />}
      {c.data && (
        <ul className="max-w-[80ch] list-disc space-y-2 pl-5 text-base text-ink-2 marker:text-ink-3">{c.data.caveats.map((t, i) => <li key={i}>{t}</li>)}</ul>
      )}
      {c.error && (
        <p className="text-base text-ink-2">
          Caveats could not be computed for this report ({c.error.message}). See the README's Evaluation section.
        </p>
      )}
    </Panel>
  );
}
