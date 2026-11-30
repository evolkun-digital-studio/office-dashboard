export interface GroupDraft { name: string; description: string; avatar: string; members: string[] }
export function validateGroup(input: GroupDraft): GroupDraft {
  if (!input || typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 50 || typeof input.description !== "string" || input.description.length > 200
      || typeof input.avatar !== "string" || input.avatar.length > 24 || !Array.isArray(input.members) || input.members.length > 100 || input.members.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error("Choose a group name (up to 50), description (up to 200), avatar, and up to 100 team members.");
  return { name: input.name.trim(), description: input.description.trim(), avatar: input.avatar || "#a9cfff", members: [...new Set(input.members)] };
}
export function nextGroupAdmins(members: string[], admins: string[], joinedAt: Record<string, { toMillis(): number } | undefined>) {
  const remaining = admins.filter((id) => members.includes(id));
  if (remaining.length || !members.length) return remaining;
  return [[...members].sort((a, b) => (joinedAt[a]?.toMillis() ?? 0) - (joinedAt[b]?.toMillis() ?? 0) || a.localeCompare(b))[0]];
}
