export type Event = {
  account: string;
  seq: number;
  kind: "activated" | "locked" | "unlocked";
  target?: string;
};
export type State = { target: string; locked: boolean; seq: number };

export function project(events: readonly Event[]): Map<string, State> {
  const states = new Map<string, State>();
  for (const e of events) {
    states.set(e.account, { target: e.target!, locked: e.kind === "locked", seq: e.seq });
  }
  return states;
}
