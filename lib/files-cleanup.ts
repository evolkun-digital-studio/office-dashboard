/** Structural interface keeps the deletion algorithm testable without credentials or network. */
export interface CleanupStorage {
  list: (prefix: string, options: { limit: number; offset: number; sortBy: { column: string; order: string } }) =>
    PromiseLike<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
  remove: (paths: string[]) => PromiseLike<{ error: unknown }>;
}

/** Remove a folder recursively in batches of 100; offset zero avoids deletion pagination skips. */
export async function removeFilePrefix(storage: CleanupStorage, prefix: string): Promise<void> {
  for (;;) {
    const { data, error } = await storage.list(prefix, { limit: 100, offset: 0, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    if (!data?.length) return;
    const files: string[] = [];
    for (const entry of data) {
      if (!entry.name || entry.name.includes("/") || entry.name === "." || entry.name === "..") throw new Error("Invalid storage entry.");
      const path = `${prefix}/${entry.name}`;
      if (entry.id === null) await removeFilePrefix(storage, path);
      else files.push(path);
    }
    if (files.length) {
      const { error: removeError } = await storage.remove(files);
      if (removeError) throw removeError;
    }
  }
}
