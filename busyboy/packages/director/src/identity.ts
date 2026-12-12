export const DIRECTOR_TAG = "busyboy:director";
export const DIRECTOR_TITLE = "디렉터";

/** Sent once when a project is created so the manager greets first. Hidden in the transcript. */
export const MANAGER_GREETING =
  "안녕. 이 저장소에서 지금 맡길 수 있는 일을 짧게 제안해 줘. 인사 한 줄 다음에 할 일 세 가지만.";

export const AVATAR_COLORS = ["violet", "green", "amber", "blue"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export function avatarForName(name: string): AvatarColor {
  let hash = 0;
  for (const char of name) hash = (hash * 33 + (char.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? "violet";
}
