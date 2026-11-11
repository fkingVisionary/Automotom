import { describe, expect, it, vi } from "vitest";

import {
  openSessionChannel,
  SESSION_CHANNEL_NAME,
  type SessionChannel,
  type SessionEvent,
} from "./channel.js";

// The channel between this browser's tabs: what it posts, what it lets
// through, and that it works with the platform's own BroadcastChannel.

function fakeBroadcastChannel() {
  const target = new EventTarget();
  const posted: unknown[][] = [];
  let closed = false;
  const channel = {
    postMessage: (...message: unknown[]): void => {
      posted.push(message);
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    close: (): void => {
      closed = true;
    },
  };
  return {
    channel: channel as unknown as BroadcastChannel,
    /** The arguments of every postMessage call, in order. */
    posted,
    isClosed: () => closed,
    /** A message from another tab, whatever it carries. */
    deliver: (data: unknown): void => {
      target.dispatchEvent(new MessageEvent("message", { data }));
    },
  };
}

/** Everything a listener of the channel is called with. */
function listen(channel: SessionChannel) {
  const heard: SessionEvent[] = [];
  const stop = channel.subscribe((event) => {
    heard.push(event);
  });
  return { heard, stop };
}

describe("the session channel", () => {
  it("does nothing in a browser without BroadcastChannel: every call is accepted, and no listener is called", () => {
    const channel = openSessionChannel(undefined);
    const { heard, stop } = listen(channel);

    channel.post("changed");
    channel.post("ended");
    stop();
    channel.close();

    expect(heard).toEqual([]);
  });

  it("opens exactly one BroadcastChannel, under the name every tab uses", () => {
    const opened: string[] = [];

    openSessionChannel((name) => {
      opened.push(name);
      return fakeBroadcastChannel().channel;
    });

    expect(opened).toEqual([SESSION_CHANNEL_NAME]);
  });

  it.each(["changed", "ended"] as const)(
    "posts %j as the bare word, with nothing attached",
    (event) => {
      const fake = fakeBroadcastChannel();

      openSessionChannel(() => fake.channel).post(event);

      expect(fake.posted).toStrictEqual([[event]]);
    },
  );

  it("passes on the session events of other tabs, in order, and posts nothing itself", () => {
    const fake = fakeBroadcastChannel();
    const { heard } = listen(openSessionChannel(() => fake.channel));

    fake.deliver("changed");
    fake.deliver("ended");
    fake.deliver("changed");

    expect(heard).toEqual(["changed", "ended", "changed"]);
    expect(fake.posted).toEqual([]);
  });

  it.each([
    ["an object that names an event", { type: "ended" }],
    ["an object that carries a token", { event: "changed", csrfToken: "not-a-real-token" }],
    ["an array holding an event", ["ended"]],
    ["another word", "signed-out"],
    ["an event in capitals", "ENDED"],
    ["a number", 1],
    ["null", null],
    ["nothing", undefined],
  ])("ignores %s", (_name, data) => {
    const fake = fakeBroadcastChannel();
    const { heard } = listen(openSessionChannel(() => fake.channel));

    fake.deliver(data);
    // What follows is still heard: the message was ignored, not fatal.
    fake.deliver("ended");

    expect(heard).toEqual(["ended"]);
  });

  it("calls every listener, until it unsubscribes", () => {
    const fake = fakeBroadcastChannel();
    const channel = openSessionChannel(() => fake.channel);
    const stopped = listen(channel);
    const kept = listen(channel);
    fake.deliver("changed");

    stopped.stop();
    fake.deliver("ended");

    expect(stopped.heard).toEqual(["changed"]);
    expect(kept.heard).toEqual(["changed", "ended"]);
  });

  it("closes the BroadcastChannel when it is closed, and not before", () => {
    const fake = fakeBroadcastChannel();
    const channel = openSessionChannel(() => fake.channel);
    channel.post("changed");
    listen(channel).stop();
    expect(fake.isClosed()).toBe(false);

    channel.close();

    expect(fake.isClosed()).toBe(true);
  });

  it("lets a tab hear what the others post on a real BroadcastChannel, but not what is no session event or what it posted itself", async () => {
    const opened: BroadcastChannel[] = [];
    // Real channels reach every thread of this process, so the test adds a name of its own.
    const suffix = crypto.randomUUID();
    const open = (name: string): BroadcastChannel => {
      const channel = new BroadcastChannel(`${name}.${suffix}`);
      opened.push(channel);
      return channel;
    };
    try {
      const thisTab = openSessionChannel(open);
      const here = listen(thisTab);
      const there = listen(openSessionChannel(open));
      // Something else on this origin that writes to the same channel.
      const stranger = open(SESSION_CHANNEL_NAME);

      stranger.postMessage({ type: "ended", csrfToken: "not-a-real-token" });
      stranger.postMessage("changed");
      thisTab.post("ended");

      // Messages of one sender arrive in order: the object came before "changed".
      await vi.waitFor(() => {
        expect(here.heard).toEqual(["changed"]);
        expect([...there.heard].sort()).toEqual(["changed", "ended"]);
      });
    } finally {
      // An open BroadcastChannel keeps the process alive.
      for (const channel of opened) {
        channel.close();
      }
    }
  });
});
