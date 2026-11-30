import { describe, expect, it } from "vitest";
import {
  createTracker,
  type Tracker,
  type TrackerCommand,
  type TrackerEpisode,
  type TrackerSettings,
} from "../../../app/src/player/tracker";

const NEXT = "anime/season-1/episode-2.html";
const EP: TrackerEpisode = {
  durationS: 1440,
  introStartS: 90,
  introEndS: 180,
  outroStartS: 1350,
  nextPath: NEXT,
};
const OFF: TrackerSettings = { skipOpening: false, skipEnding: false, autoplay: true };

interface Logged {
  pos: number;
  now: number;
  cmd: TrackerCommand;
}

interface Sim {
  t: Tracker;
  log: Logged[];
  pos: number;
  now: number;
  /** Play from the current position to `toS` at 4 ticks/s; seek commands jump the position (like the player). */
  play(toS: number, dur?: number): void;
  idle(ms: number, playing?: boolean): void;
  feed(cmds: TrackerCommand[]): TrackerCommand[];
  types(): string[];
  of(type: string): TrackerCommand[];
}

function sim(
  episode: TrackerEpisode = EP,
  settings: Partial<TrackerSettings> = {},
  chain = 0,
  extra: { endMarked?: boolean } = {},
): Sim {
  const t = createTracker({ episode, settings: { ...OFF, ...settings }, autoplayChain: chain, ...extra });
  const s: Sim = {
    t,
    log: [],
    pos: 0,
    now: 1_000_000,
    feed(cmds) {
      for (const cmd of cmds) s.log.push({ pos: s.pos, now: s.now, cmd });
      return cmds;
    },
    play(toS, dur = episode.durationS || 0) {
      while (s.pos < toS) {
        s.pos = Math.min(toS, s.pos + 0.25);
        s.now += 250;
        const cmds = s.feed(t.tick(s.pos, dur, true, s.now));
        for (const c of cmds) if (c.type === "seek") s.pos = c.toS;
      }
    },
    idle(ms, playing = false) {
      for (let i = 0; i < ms / 250; i++) {
        s.now += 250;
        s.feed(t.tick(s.pos, episode.durationS || 0, playing, s.now));
      }
    },
    types: () => s.log.map((l) => l.cmd.type),
    of: (type) => s.log.filter((l) => l.cmd.type === type).map((l) => l.cmd),
  };
  return s;
}

const saves = (s: Sim) => s.of("save") as Array<{ positionS: number; endMarked: boolean }>;

describe("a 24-min episode played straight through", () => {
  it("skip off: saves every 37 s of played time, end at the outro, saves after it carry endMarked", () => {
    const s = sim();
    s.feed(s.t.start(0));
    s.play(1440);
    s.feed(s.t.ended());
    const sv = saves(s);
    expect(sv.slice(0, 4).map((x) => x.positionS)).toEqual([37, 74, 111, 148]);
    expect(sv.every((x) => x.positionS > 10)).toBe(true);
    expect(sv.filter((x) => !x.endMarked).every((x) => x.positionS < 1350)).toBe(true);
    // exactly one end mark, at the outro start, and every later save carries endMarked
    const endAt = s.log.filter((l) => l.cmd.type === "end");
    expect(endAt.length).toBe(1);
    expect(endAt[0].pos).toBe(1350);
    const afterEnd = s.log.filter((l) => l.cmd.type === "save" && l.pos >= 1350);
    expect(afterEnd.length).toBeGreaterThan(0);
    expect(afterEnd.every((l) => (l.cmd as { endMarked: boolean }).endMarked)).toBe(true);
    // the credits play on; the countdown comes only with the `ended` event
    expect(s.of("countdown")).toEqual([{ type: "countdown", seconds: 10, nextPath: NEXT }]);
    expect(s.of("next")).toEqual([]);
  });

  it("the opening toast shows for 8 s at most and the ending toast from the outro", () => {
    const s = sim();
    s.play(1440);
    const shows = s.log.filter((l) => l.cmd.type === "showSkip");
    expect(shows.map((l) => l.cmd)).toEqual([
      { type: "showSkip", kind: "opening", untilS: 180 },
      { type: "showSkip", kind: "ending", untilS: 1440 },
    ]);
    const hides = s.log.filter((l) => l.cmd.type === "hideSkip");
    expect(hides.length).toBe(2);
    expect(hides[0].pos - shows[0].pos).toBe(8); // 8 s after it appeared, not at the end of the opening
    expect(hides[1].pos - shows[1].pos).toBe(8);
  });

  it("a short opening: the toast goes away when the opening ends", () => {
    const s = sim({ ...EP, introStartS: 90, introEndS: 95 });
    s.play(120);
    const show = s.log.find((l) => l.cmd.type === "showSkip");
    const hide = s.log.find((l) => l.cmd.type === "hideSkip");
    expect(show && hide && hide.pos - show.pos).toBe(5);
  });

  it("skipOpening on: seeks over the opening when it begins, once, no toast", () => {
    const s = sim(EP, { skipOpening: true });
    s.play(300);
    expect(s.of("seek")).toEqual([{ type: "seek", toS: 180, reason: "skipOpening" }]);
    expect(s.log.find((l) => l.cmd.type === "seek")?.pos).toBe(90);
    expect(s.of("showSkip")).toEqual([]);
    // the jump is not played time: 16 s were already counted at 90, 21 more after 180
    expect(saves(s).map((x) => x.positionS)).toEqual([37, 74, 201, 238, 275]);
  });

  it("skipEnding on: end mark and the next episode at the outro start, no countdown, no toast", () => {
    const s = sim(EP, { skipEnding: true });
    s.play(1440);
    const i = s.types().indexOf("end");
    expect(s.types().slice(i, i + 2)).toEqual(["end", "next"]);
    expect(s.of("next")).toEqual([{ type: "next", nextPath: NEXT, autoplayed: true }]);
    expect(s.log.filter((l) => l.cmd.type === "end")[0].pos).toBe(1350);
    expect(s.of("countdown")).toEqual([]);
    expect(
      s.log.some((l) => l.cmd.type === "showSkip" && (l.cmd as { kind: string }).kind === "ending"),
    ).toBe(false);
    // the flow ran once even though ticks went on
    expect(s.of("next").length).toBe(1);
    expect(s.feed(s.t.ended())).toEqual([]);
  });

  it("skipEnding on and no next episode: end + finished", () => {
    const s = sim({ ...EP, nextPath: undefined }, { skipEnding: true });
    s.play(1360);
    expect(s.types().filter((t) => t === "end" || t === "finished")).toEqual(["end", "finished"]);
  });
});

describe("the end of an episode", () => {
  it.each([
    // [duration, outro, last pos without end, first pos with end]
    [1440, undefined, 1396.75, 1397],
    [300, undefined, 289.75, 290],
    [6000, undefined, 5909.75, 5910],
    [1440, 1350, 1349.75, 1350],
  ])("D=%s outro=%s ends at %s -> %s", (d, o, before, after) => {
    const t = createTracker({
      episode: { durationS: d, outroStartS: o },
      settings: OFF,
      autoplayChain: 0,
    });
    expect(t.tick(before - 0.25, d, true, 0)).toEqual([]);
    expect(t.tick(before, d, true, 250)).toEqual([]);
    expect(t.tick(after, d, true, 500)[0]).toEqual({ type: "end" });
    expect(t.tick(after + 1, d, true, 750).filter((c) => c.type === "end")).toEqual([]); // once per play
  });

  it("no outro and no duration: only the ended event ends it", () => {
    const s = sim({ nextPath: NEXT });
    s.play(100000, 0);
    expect(s.of("end")).toEqual([]);
    expect(s.feed(s.t.ended())).toEqual([
      { type: "end" },
      { type: "countdown", seconds: 10, nextPath: NEXT },
    ]);
  });

  it("the duration of the tick is used when the page had none", () => {
    const t = createTracker({ episode: {}, settings: OFF, autoplayChain: 0 });
    expect(t.tick(1396, 1440, true, 0)).toEqual([]);
    expect(t.tick(1397, 1440, true, 250)).toEqual([{ type: "end" }]);
  });

  it("the end mark is also sent when the viewer keeps watching (D3) and the end save is marked", () => {
    const s = sim();
    s.pos = 1313;
    s.feed(s.t.start(1313));
    s.play(1350);
    // 37 s of played time ends exactly at the outro: end first, the save of that tick already marked
    const i = s.types().indexOf("end");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(s.types().indexOf("save")).toBeGreaterThan(i);
    expect(saves(s)).toEqual([{ type: "save", positionS: 1350, endMarked: true }]);
  });

  it("the ended event after the end mark sends no second end", () => {
    const s = sim();
    s.play(1360);
    expect(s.feed(s.t.ended()).map((c) => c.type)).toEqual(["countdown"]);
  });

  it("a restarted play with endMarked: never sends another end, saves are marked", () => {
    const s = sim(EP, {}, 0, { endMarked: true });
    s.pos = 1360;
    s.feed(s.t.start(1360));
    s.play(1400);
    expect(s.of("end")).toEqual([]);
    expect(saves(s).every((x) => x.endMarked)).toBe(true);
    expect(saves(s).length).toBe(1);
  });
});

describe("save timing", () => {
  it("counts played time, not wall time: paused/buffering ticks add nothing", () => {
    const s = sim();
    s.feed(s.t.start(0));
    s.play(20);
    s.idle(60_000, false);
    s.play(36);
    expect(saves(s)).toEqual([]);
    s.play(37);
    expect(saves(s).map((x) => x.positionS)).toEqual([37]);
  });

  it("seeks do not count: a jump forward does not bring the save earlier", () => {
    const s = sim();
    s.feed(s.t.start(0));
    s.play(30);
    s.feed(s.t.seeked(30, 500));
    s.pos = 500;
    s.play(506.75);
    expect(saves(s)).toEqual([]);
    s.play(507);
    expect(saves(s).map((x) => x.positionS)).toEqual([507]);
  });

  it("a rewind is not played time either (also when the caller forgets `seeked`)", () => {
    const s = sim();
    s.feed(s.t.start(0));
    s.play(30);
    s.pos = 5; // silent jump back
    s.play(11); // about 30 + 6 s played
    expect(saves(s)).toEqual([]);
    s.play(13);
    expect(saves(s).map((x) => x.positionS)).toEqual([12]);
  });

  it("never a save for P <= 10: not by the timer, not on leave", () => {
    const s = sim();
    s.play(9);
    expect(s.feed(s.t.leave(9))).toEqual([]);
    const s2 = sim();
    expect(s2.feed(s2.t.leave(10))).toEqual([]);
    const s3 = sim();
    expect(s3.feed(s3.t.leave(11))).toEqual([{ type: "save", positionS: 11, endMarked: false }]);
  });

  it("the timer save at a position <= 10 (after a rewind) is dropped but the timer restarts", () => {
    const s = sim();
    s.play(36);
    s.feed(s.t.seeked(36, 2));
    s.pos = 2;
    s.play(3);
    expect(saves(s)).toEqual([]);
  });

  it("save positions are whole seconds", () => {
    const t = createTracker({ episode: {}, settings: OFF, autoplayChain: 0 });
    expect(t.leave(61.9)).toEqual([{ type: "save", positionS: 61, endMarked: false }]);
  });

  it("leave: one save, then the tracker is dead (no old episode id can go out later)", () => {
    const s = sim();
    s.play(100);
    const n = saves(s).length;
    expect(s.feed(s.t.leave(100)).length).toBe(1);
    expect(s.feed(s.t.leave(100))).toEqual([]);
    s.play(300);
    s.feed(s.t.ended());
    s.idle(10_000);
    expect(saves(s).length).toBe(n + 1);
    expect(s.of("end")).toEqual([]);
  });

  it("leave after the end carries endMarked; leave inside the end zone marks the end first", () => {
    const s = sim();
    s.play(1360);
    expect(s.feed(s.t.leave(1361))).toEqual([{ type: "save", positionS: 1361, endMarked: true }]);
    const s2 = sim();
    expect(s2.feed(s2.t.leave(1400))).toEqual([
      { type: "end" },
      { type: "save", positionS: 1400, endMarked: true },
    ]);
  });
});

describe("pause", () => {
  it("one save when paused for more than 5 s, not before, not twice", () => {
    const s = sim();
    s.play(100);
    const n = saves(s).length;
    s.now += 100;
    s.feed(s.t.paused(s.now));
    s.idle(5000);
    expect(saves(s).length).toBe(n); // exactly 5 s is not "more than"
    s.idle(250);
    expect(saves(s).length).toBe(n + 1);
    expect(saves(s)[n].positionS).toBe(100);
    s.idle(60_000);
    expect(saves(s).length).toBe(n + 1);
  });

  it("a short pause saves nothing; the next pause can save again", () => {
    const s = sim();
    s.play(100);
    const n = saves(s).length;
    s.feed(s.t.paused(s.now));
    s.idle(3000);
    s.feed(s.t.resumed(s.now));
    s.play(105);
    expect(saves(s).length).toBe(n);
    s.feed(s.t.paused(s.now));
    s.idle(6000);
    expect(saves(s).length).toBe(n + 1);
  });

  it("pause at P <= 10 never saves; a pause save after the end mark is marked", () => {
    const s = sim();
    s.play(8);
    s.feed(s.t.paused(s.now));
    s.idle(10_000);
    expect(saves(s)).toEqual([]);
    const s2 = sim();
    s2.play(1360);
    s2.feed(s2.t.paused(s2.now));
    s2.idle(6000);
    const last = saves(s2)[saves(s2).length - 1];
    expect(last).toEqual({ type: "save", positionS: 1360, endMarked: true });
  });

  it("buffering (playing=false without paused()) never saves", () => {
    const s = sim();
    s.play(100);
    const n = saves(s).length;
    s.idle(30_000, false);
    expect(saves(s).length).toBe(n);
  });
});

describe("opening skip rules", () => {
  it("starting inside the opening with skipOpening on seeks to its end", () => {
    const s = sim(EP, { skipOpening: true });
    expect(s.feed(s.t.start(100))).toEqual([{ type: "seek", toS: 180, reason: "skipOpening" }]);
    s.pos = 180;
    s.play(200);
    expect(s.of("seek").length).toBe(1);
    expect(s.of("showSkip")).toEqual([]);
  });

  it("start exactly at introStart is inside; at introEnd is not", () => {
    expect(sim(EP, { skipOpening: true }).t.start(90).length).toBe(1);
    expect(sim(EP, { skipOpening: true }).t.start(180)).toEqual([]);
    expect(sim(EP, { skipOpening: true }).t.start(89.9)).toEqual([]);
  });

  it("starting inside the opening with skipOpening off: no seek, the toast shows", () => {
    const s = sim();
    expect(s.feed(s.t.start(100))).toEqual([]);
    s.pos = 100;
    s.play(101);
    expect(s.of("showSkip")).toEqual([{ type: "showSkip", kind: "opening", untilS: 180 }]);
  });

  it("an episode started at 0 with the opening at 0 is skipped at once", () => {
    const s = sim({ ...EP, introStartS: 0, introEndS: 85 }, { skipOpening: true });
    expect(s.feed(s.t.start(0))).toEqual([{ type: "seek", toS: 85, reason: "skipOpening" }]);
  });

  it("the viewer's rewind into a skipped opening is left alone (toast only)", () => {
    const s = sim(EP, { skipOpening: true });
    s.play(300);
    expect(s.of("seek").length).toBe(1);
    s.feed(s.t.seeked(300, 120));
    s.pos = 120;
    s.play(130);
    expect(s.of("seek").length).toBe(1);
    expect(s.of("showSkip").length).toBe(1);
  });

  it("a rewind into the opening before it was ever skipped is also left alone", () => {
    const s = sim(EP, { skipOpening: true });
    s.pos = 600;
    s.feed(s.t.start(600));
    s.feed(s.t.seeked(600, 100));
    s.pos = 100;
    s.play(150);
    expect(s.of("seek")).toEqual([]);
  });

  it("an unannounced rewind into the opening is detected too", () => {
    const s = sim(EP, { skipOpening: true });
    s.pos = 600;
    s.feed(s.t.start(600));
    s.play(601);
    s.pos = 100;
    s.play(150);
    expect(s.of("seek")).toEqual([]);
  });

  it("a forward seek into the opening is skipped when skipOpening is on", () => {
    const s = sim(EP, { skipOpening: true });
    s.play(20);
    s.feed(s.t.seeked(20, 120));
    s.pos = 120;
    s.play(121);
    expect(s.of("seek")).toEqual([{ type: "seek", toS: 180, reason: "skipOpening" }]);
  });

  it("a rewind to before the opening, played into it, is not skipped again (once per play)", () => {
    const s = sim(EP, { skipOpening: true });
    s.play(300);
    s.feed(s.t.seeked(300, 10));
    s.pos = 10;
    s.play(150);
    expect(s.of("seek").length).toBe(1);
  });

  it("skipPressed in the opening seeks to its end and hides the toast", () => {
    const s = sim();
    s.play(95);
    expect(s.feed(s.t.skipPressed())).toEqual([
      { type: "hideSkip" },
      { type: "seek", toS: 180, reason: "skipOpening" },
    ]);
    s.pos = 180;
    s.play(200);
    expect(s.of("showSkip").length).toBe(1);
    expect(s.feed(s.t.skipPressed())).toEqual([]);
  });

  it("the toast re-appears on a new entry into the window, 8 s each time", () => {
    const s = sim();
    s.play(100);
    s.play(120); // timed out at 98
    s.feed(s.t.seeked(120, 50));
    s.pos = 50;
    s.play(100);
    expect(s.of("showSkip").length).toBe(2);
  });

  it("no timecodes: no toast, no skip, no seek", () => {
    const s = sim({ durationS: 1440, nextPath: NEXT }, { skipOpening: true, skipEnding: false });
    s.play(1300);
    expect(s.of("showSkip")).toEqual([]);
    expect(s.of("seek")).toEqual([]);
    expect(s.feed(s.t.skipPressed())).toEqual([]);
  });

  it("skipping the toast with the ending: while the skip is pressed the window closes after the flow", () => {
    const s = sim();
    s.play(1355);
    expect(s.log.filter((l) => l.cmd.type === "showSkip").length).toBe(2);
  });
});

describe("ending skip and the next episode", () => {
  it("skipPressed on the ending toast: end + next (not autoplayed)", () => {
    const s = sim();
    s.play(1352);
    expect(s.feed(s.t.skipPressed())).toEqual([
      { type: "hideSkip" },
      { type: "next", nextPath: NEXT, autoplayed: false },
    ]);
    expect(s.of("end").length).toBe(1);
  });

  it("skipPressed on the ending toast with no next episode: finished", () => {
    const s = sim({ ...EP, nextPath: undefined });
    s.play(1352);
    expect(s.feed(s.t.skipPressed()).map((c) => c.type)).toEqual(["hideSkip", "finished"]);
  });

  it("skipPressed after the toast timed out does nothing", () => {
    const s = sim();
    s.play(1362);
    expect(s.feed(s.t.skipPressed())).toEqual([]);
  });

  it("nextPressed goes next without an end mark and is not autoplayed", () => {
    const s = sim();
    s.play(500);
    expect(s.feed(s.t.nextPressed())).toEqual([{ type: "next", nextPath: NEXT, autoplayed: false }]);
    expect(s.of("end")).toEqual([]);
    expect(sim({ durationS: 100 }).t.nextPressed()).toEqual([]);
  });
});

describe("autoplay at the end of the video", () => {
  it("autoplay on + next: 10 s countdown; elapsed -> next autoplayed", () => {
    const s = sim();
    s.play(1440);
    expect(s.feed(s.t.ended())).toEqual([{ type: "countdown", seconds: 10, nextPath: NEXT }]);
    expect(s.t.countdownElapsed()).toEqual([{ type: "next", nextPath: NEXT, autoplayed: true }]);
  });

  it("a viewer who cancels the countdown stays: nothing fires afterwards", () => {
    const s = sim();
    s.play(1440);
    s.feed(s.t.ended());
    expect(s.t.cancelCountdown()).toEqual([]);
    expect(s.t.countdownElapsed()).toEqual([]);
    expect(s.feed(s.t.ended())).toEqual([]);
    s.idle(60_000, true);
    expect(s.of("next")).toEqual([]);
  });

  it("autoplay off + next: the end screen, no countdown", () => {
    const s = sim(EP, { autoplay: false });
    s.play(1440);
    expect(s.feed(s.t.ended())).toEqual([{ type: "endScreen", nextPath: NEXT }]);
  });

  it("no next episode: finished, no countdown (also with autoplay off)", () => {
    for (const autoplay of [true, false]) {
      const s = sim({ ...EP, nextPath: undefined }, { autoplay });
      s.play(1440);
      expect(s.feed(s.t.ended())).toEqual([{ type: "finished" }]);
    }
  });

  it("the ended event alone (no timecodes) gives end + countdown", () => {
    const s = sim({ nextPath: NEXT });
    expect(s.feed(s.t.ended())).toEqual([
      { type: "end" },
      { type: "countdown", seconds: 10, nextPath: NEXT },
    ]);
  });
});

describe("autoplay chain: «Вы ещё смотрите?»", () => {
  it.each([
    [0, "countdown"],
    [1, "countdown"],
    [2, "countdown"],
    [3, "stillWatching"],
    [5, "stillWatching"],
  ])("chain %s at the end -> %s", (chain, want) => {
    const s = sim(EP, {}, chain);
    s.play(1440);
    const cmds = s.feed(s.t.ended());
    expect(cmds.map((c) => c.type)).toEqual([want]);
  });

  it("any key press in this episode resets the chain", () => {
    const s = sim(EP, {}, 3);
    s.play(500);
    s.feed(s.t.userInput());
    s.play(1440);
    expect(s.feed(s.t.ended()).map((c) => c.type)).toEqual(["countdown"]);
  });

  it("a chain of 3 simulated: episodes 2, 3, 4 autoplayed, the end of 4 asks", () => {
    const results: string[] = [];
    let chain = 0;
    for (let n = 1; n <= 4; n++) {
      const s = sim(EP, {}, chain);
      s.play(1440);
      const cmds = s.feed(s.t.ended());
      results.push(cmds[0].type);
      if (cmds[0].type === "countdown") {
        const next = s.t.countdownElapsed()[0];
        if (next.type === "next" && next.autoplayed) chain++;
      }
    }
    expect(results).toEqual(["countdown", "countdown", "countdown", "stillWatching"]);
  });

  it("answering «да» resets the chain and goes on with the countdown (or the end screen)", () => {
    const s = sim(EP, {}, 3);
    s.play(1440);
    s.feed(s.t.ended());
    expect(s.t.confirmStillWatching()).toEqual([{ type: "countdown", seconds: 10, nextPath: NEXT }]);
    expect(s.t.confirmStillWatching()).toEqual([]);
    const off = sim(EP, { autoplay: false }, 3);
    off.play(1440);
    expect(off.feed(off.t.ended()).map((c) => c.type)).toEqual(["endScreen"]);
  });

  it("autoplay off never asks", () => {
    const s = sim(EP, { autoplay: false }, 7);
    s.play(1440);
    expect(s.feed(s.t.ended()).map((c) => c.type)).toEqual(["endScreen"]);
  });

  it("the auto ending skip also asks after 3 in a row", () => {
    const s = sim(EP, { skipEnding: true }, 3);
    s.play(1360);
    expect(s.types().filter((t) => t === "end" || t === "stillWatching" || t === "next")).toEqual([
      "end",
      "stillWatching",
    ]);
    expect(s.t.confirmStillWatching().map((c) => c.type)).toEqual(["countdown"]);
  });
});

describe("degenerate input", () => {
  it("no duration known, no timecodes: only saves", () => {
    const s = sim({});
    s.play(200, 0);
    expect(saves(s).map((x) => x.positionS)).toEqual([37, 74, 111, 148, 185]);
    expect(s.types().filter((t) => t !== "save")).toEqual([]);
  });

  it("bad numbers do not throw or save", () => {
    const t = createTracker({ episode: {}, settings: OFF, autoplayChain: 0 });
    expect(t.tick(NaN, NaN, true, 0)).toEqual([]);
    expect(t.leave(NaN)).toEqual([]);
  });

  it("a tracker that never got start() still works", () => {
    const t = createTracker({ episode: EP, settings: OFF, autoplayChain: 0 });
    expect(t.tick(50, 1440, true, 0)).toEqual([]);
  });

  it("a full session with all settings on is internally consistent", () => {
    const s = sim(EP, { skipOpening: true, skipEnding: true, autoplay: true });
    s.feed(s.t.start(0));
    s.play(1440);
    expect(s.of("end").length).toBe(1);
    expect(s.of("seek").length).toBe(1);
    expect(s.of("next").length).toBe(1);
    expect(saves(s).every((x) => x.positionS > 10)).toBe(true);
  });
});
