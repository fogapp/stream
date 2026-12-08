import type { ReactNode } from "react";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { BELL_POLL_MS, POLL_MS, RemoteListener } from "@/components/remote/RemoteListener";
import type { RelayConnection, RemoteCommand } from "@/types";

// A stand-in for mqtt.js: the test drives the broker's side.
type Handler = (...args: unknown[]) => void;
const broker = vi.hoisted(() => ({
  clients: [] as { handlers: Record<string, Handler[]>; published: [string, string][]; subscribed: string[]; options: unknown }[],
}));
vi.mock("mqtt", () => ({
  default: {
    connect: (_url: string, options: unknown) => {
      const c = {
        handlers: {} as Record<string, Handler[]>,
        published: [] as [string, string][],
        subscribed: [] as string[],
        options,
        connected: true,
        on(event: string, fn: Handler) {
          (this.handlers[event] ??= []).push(fn);
          return this;
        },
        subscribe(topic: string) {
          this.subscribed.push(topic);
        },
        publish(topic: string, payload: string, _o?: unknown, cb?: () => void) {
          this.published.push([topic, payload]);
          cb?.();
        },
        end: vi.fn(),
      };
      broker.clients.push(c);
      return c;
    },
  },
}));
const emit = (event: string, ...args: unknown[]) => {
  for (const fn of broker.clients.at(-1)?.handlers[event] ?? []) fn(...args);
};

const close = vi.fn();
vi.mock("@/hooks/usePlayback", () => ({ usePlaybackActions: () => ({ close }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ profile: { id: "p1" }, adopt: vi.fn() }) }));

let commandCalls = 0;
let nextCommands: RemoteCommand[] = [];
let relay: RelayConnection | undefined;

function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<RemoteListener />, { wrapper });
}

const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(POLL_MS)));

describe("RemoteListener", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    commandCalls = 0;
    nextCommands = [];
    relay = undefined; // no Relay for Stream: 204
    broker.clients.length = 0;
    close.mockClear();
    vi.spyOn(api, "get").mockImplementation(async (path: string) => {
      if (path === "/remote/this_device") return { remote_control: true } as never;
      if (path === "/remote/relay") return relay as never;
      commandCalls += 1;
      return nextCommands as never;
    });
    vi.spyOn(api, "patch").mockResolvedValue({} as never);
  });
  afterEach(() => {
    focusManager.setFocused(undefined);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("carries out each command once, however often a poll answers it", async () => {
    nextCommands = [{ id: "c-stop-1", kind: "stop", payload: {} } as RemoteCommand];
    mount("/");
    await tick();
    await tick();
    expect(commandCalls).toBeGreaterThanOrEqual(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("stops asking from a hidden desktop tab", async () => {
    mount("/");
    await tick();
    const asked = commandCalls;
    expect(asked).toBeGreaterThan(0);
    act(() => focusManager.setFocused(false));
    await tick();
    await tick();
    expect(commandCalls).toBe(asked);
  });

  it("keeps asking from a TV's hidden tab", async () => {
    mount("/tv");
    await tick();
    const asked = commandCalls;
    act(() => focusManager.setFocused(false));
    await tick();
    await tick();
    expect(commandCalls).toBeGreaterThanOrEqual(asked + 2);
  });

  describe("with Relay's doorbell", () => {
    beforeEach(() => {
      relay = {
        url: "wss://relay.example.home/mqtt", username: "stream", password: "rt1.x.y", client_id: "stream-screen-1",
        bell_topic: "apps/stream/screens/1/bell", presence_topic: "apps/stream/screens/1/online", expires_at: "",
      };
    });

    it("asks the moment the bell rings, and polls only as a safety net meanwhile", async () => {
      mount("/tv");
      await tick();
      expect(broker.clients).toHaveLength(1);
      act(() => emit("connect"));
      const c = broker.clients[0];
      expect(c.subscribed).toEqual(["apps/stream/screens/1/bell"]);
      expect(c.published).toContainEqual(["apps/stream/screens/1/online", "online"]);

      // Connected: the two-second poll stops.
      await tick();
      const asked = commandCalls;
      await tick();
      await tick();
      expect(commandCalls).toBe(asked);

      nextCommands = [{ id: "c-stop-2", kind: "stop", payload: {} } as RemoteCommand];
      await act(async () => {
        emit("message", "apps/stream/screens/1/bell", "c-stop-2");
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(commandCalls).toBe(asked + 1);
      expect(close).toHaveBeenCalledTimes(1);

      // And the slow poll still runs.
      await act(async () => void (await vi.advanceTimersByTimeAsync(BELL_POLL_MS)));
      expect(commandCalls).toBeGreaterThan(asked + 1);
    });

    it("goes back to polling when Relay goes, and reconnects with a fresh login", async () => {
      mount("/tv");
      await tick();
      act(() => emit("connect"));
      act(() => emit("close"));
      const asked = commandCalls;
      await tick();
      expect(commandCalls).toBeGreaterThan(asked); // polling every two seconds again
      await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
      expect(broker.clients).toHaveLength(2);
      expect(vi.mocked(api.get).mock.calls.filter(([path]) => path === "/remote/relay")).toHaveLength(2);
    });
  });
});
