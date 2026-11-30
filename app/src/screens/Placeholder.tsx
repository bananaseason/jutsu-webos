// Temporary stub for home / search / catalog / anime / player: WP-B and WP-V replace these in screens/index.ts.
// It also doubles as a small gallery of the shared UI (rows, cards) for visual checks.
import { nav } from "../nav";
import { FocusZone } from "../focus";
import { Button } from "../ui/Button";
import { EpisodeCard, PosterCard } from "../ui/Cards";
import { Row } from "../ui/Row";
import { Skeleton } from "../ui/Feedback";
import { useState } from "preact/hooks";

const DEMO = Array.from({ length: 14 }, (_x, i) => i);
// > 40 items: exercises the lazy window of Row
const MANY = Array.from({ length: 80 }, (_x, i) => i);

export function Placeholder(props: { name: string; [k: string]: unknown }) {
  const [n, setN] = useState(0);
  return (
    <div class="placeholder">
      <h1 class="title">{props.name}</h1>
      <FocusZone id="ph-actions" kind="row">
        <div class="placeholder-actions">
          <Button id="ph-open" primary autoFocus onEnter={() => nav.push("anime", { slug: "demo" })}>
            push anime
          </Button>
          <Button id="ph-count" onEnter={() => setN(n + 1)}>
            {"count " + n}
          </Button>
        </div>
      </FocusZone>
      <Row
        id="ph-posters"
        title="Posters"
        items={MANY}
        itemWidth={216}
        renderItem={(i) => (
          <PosterCard
            id={"ph-p-" + i}
            title={"Title number " + (i + 1) + " with a long name"}
            label={"Ep " + (i + 1)}
            badge={i % 3 === 0 ? "NEW" : undefined}
            progressPct={i % 2 ? 40 : 0}
          />
        )}
      />
      <Row
        id="ph-eps"
        title="Episodes"
        items={DEMO}
        itemWidth={344}
        renderItem={(i) => (
          <EpisodeCard
            id={"ph-e-" + i}
            number={i + 1}
            label={"Episode " + (i + 1)}
            watched={i < 3}
            filler={i === 5}
            plus={i === 7}
            progressPct={i === 4 ? 50 : 0}
            current={i === 3}
          />
        )}
      />
      <Skeleton kind="poster" count={8} delay={0} class="placeholder-skeleton" />
    </div>
  );
}
