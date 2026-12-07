import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";

export class TaskViewConfig extends Context.Service<
  TaskViewConfig,
  {
    readonly baseDir: string;
    readonly pollInterval: Duration.Input;
  }
>()("@busyboy/taskview/server/config/TaskViewConfig") {}
