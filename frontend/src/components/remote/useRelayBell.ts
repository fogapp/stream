import { useEffect, useEffectEvent, useState } from "react";
import mqtt, { type MqttClient } from "mqtt";
import { api } from "@/api/client";
import type { RelayConnection } from "@/types";

/** The longest a screen waits before trying Relay again. */
const MAX_BACKOFF_MS = 60_000;

/**
 * Listens on this screen's doorbell in Relay, the household's MQTT broker
 * (Remote::Doorbell): `onRing` runs the moment a command is sent to it.
 * The bell carries nothing but "ask now"; the command itself still comes
 * from the poll. While connected it says so on its presence topic, and
 * its will says otherwise when it goes.
 *
 * Every connection is made with a fresh login from Stream (they last an
 * hour), so a screen that loses Relay asks Stream again rather than
 * retrying a login that may have expired. When Stream has no Relay, or
 * Relay is down, this stays quiet and the poll does everything.
 *
 * Answers whether the bell is connected now.
 */
export function useRelayBell(enabled: boolean, onRing: () => void): boolean {
  const [connected, setConnected] = useState(false);
  const ring = useEffectEvent(onRing);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let client: MqttClient | null = null;
    let presence: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let backoff = 5_000;

    const again = () => {
      if (stopped) return;
      timer = setTimeout(() => void start(), backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    };

    const start = async () => {
      let conn: RelayConnection | undefined;
      try {
        conn = await api.get<RelayConnection | undefined>("/remote/relay");
      } catch {
        again();
        return;
      }
      if (stopped || !conn) return; // no Relay for Stream: the poll is all there is
      presence = conn.presence_topic;
      const c = mqtt.connect(conn.url, {
        username: conn.username,
        password: conn.password,
        clientId: conn.client_id,
        protocolVersion: 5,
        clean: true,
        reconnectPeriod: 0, // reconnecting takes a fresh login: see again()
        connectTimeout: 10_000,
        will: { topic: conn.presence_topic, payload: "offline", qos: 1, retain: true },
      });
      client = c;
      const bell = conn.bell_topic;
      c.on("connect", () => {
        backoff = 5_000;
        setConnected(true);
        c.subscribe(bell, { qos: 1 });
        c.publish(conn.presence_topic, "online", { qos: 1, retain: true });
      });
      c.on("message", (topic) => {
        if (topic === bell) ring();
      });
      c.on("error", () => undefined); // "close" follows, and handles it
      c.on("close", () => {
        setConnected(false);
        if (client === c) {
          client = null;
          c.end(true);
          again();
        }
      });
    };

    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      const c = client;
      client = null;
      setConnected(false);
      if (c?.connected && presence) {
        c.publish(presence, "offline", { qos: 1, retain: true }, () => c.end());
      } else {
        c?.end(true);
      }
    };
  }, [enabled]);

  return connected;
}
