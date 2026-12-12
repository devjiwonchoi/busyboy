export {
  AVATAR_COLORS,
  DIRECTOR_TAG,
  DIRECTOR_TITLE,
  MANAGER_GREETING,
  avatarForName,
  type AvatarColor,
} from "./identity.ts";
export { parseDirectorIntent, type StartProjectIntent } from "./intent.ts";
export {
  exchangeLines,
  managerHref,
  planWorkspace,
  projectReadyReply,
  runProjectStart,
  type DirectorLine,
  type KnownProject,
  type StartProjectOutcome,
  type StartProjectPorts,
} from "./start.ts";
