import * as BusyboyMemory from "@busyboy/memory";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { ServerConfig } from "../config.ts";

/**
 * Memory entries for a project's turns. Without a ServerConfig, as in most tests,
 * there is no T3 home to read and turns carry no memory.
 */
export const promptContext = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(ServerConfig);
  return (projectId: string) =>
    Option.match(config, {
      onNone: () =>
        Effect.succeed([] as ReadonlyArray<{ readonly key: string; readonly text: string }>),
      onSome: ({ baseDir }) =>
        Clock.currentTimeMillis.pipe(
          Effect.flatMap((millis) =>
            BusyboyMemory.forPrompt({
              root: BusyboyMemory.memoryRoot(baseDir),
              projectId,
              now: millis,
            }),
          ),
        ),
    });
});
