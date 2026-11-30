// webos-service registration (Luna). Runs on the TV under Node 0.12+ (see docs/PLATFORM.md), bundled to ES5.
import { SERVICE_ID } from "../../shared/api";
import { dispatch, getHandlers } from "./handlers";
import { setCaBundleFile } from "./net/http";

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
const Service = require("webos-service");
const service: any = new Service(SERVICE_ID);

// Mozilla's roots next to the bundle (scripts/service-bundle.mjs copies them); the TV's own store is frozen
setCaBundleFile(__dirname + "/ca/cacert.pem");

const names = Object.keys(getHandlers());
names.forEach((name) => {
  service.register(name, (message: any) => {
    const params = message && message.payload ? message.payload : {};
    dispatch(name, params).then(
      (reply) => message.respond(Object.assign({ returnValue: true }, reply)),
      (e: Error) => message.respond({ returnValue: false, errorText: String((e && e.message) || e) }),
    );
  });
});

// keepAlive: the player holds a subscribed call to it while a video plays through the stream proxy. A Luna
// activity (when webos-service offers one) plus a periodic reply keep the service process from being reaped.
const HEARTBEAT_MS = 20000;
const keepers: { [id: string]: { message: any; activity: any } } = {};
let beat = 0;
let timer: any = null;

function release(id: string): void {
  const k = keepers[id];
  if (!k) return;
  delete keepers[id];
  try {
    if (k.activity && service.activityManager && service.activityManager.complete) {
      service.activityManager.complete(k.activity, () => undefined);
    }
  } catch {
    /* nothing to release */
  }
  if (!Object.keys(keepers).length && timer) {
    clearInterval(timer);
    timer = null;
  }
}

function tick(): void {
  beat++;
  Object.keys(keepers).forEach((id) => {
    try {
      keepers[id].message.respond({ returnValue: true, subscribed: true, beat });
    } catch {
      release(id);
    }
  });
}

service.register("keepAlive", (message: any) => {
  const payload = message && message.payload ? message.payload : {};
  if (!payload.subscribe) {
    message.respond({ returnValue: true, subscribed: false });
    return;
  }
  const id = String(message.uniqueToken || Math.random());
  keepers[id] = { message, activity: null };
  try {
    if (service.activityManager && service.activityManager.create) {
      service.activityManager.create("jutsu-keepalive-" + id, (activity: any) => {
        if (keepers[id]) keepers[id].activity = activity;
      });
    }
  } catch (e) {
    console.log("keepAlive: no activity: " + (e as Error).message);
  }
  if (typeof message.on === "function") message.on("cancel", () => release(id));
  if (!timer) timer = setInterval(tick, HEARTBEAT_MS);
  message.respond({ returnValue: true, subscribed: true, beat });
});

console.log("jutsu service up: " + names.join(", ") + ", keepAlive");
