import { useCallback, useEffect, useState } from "react";
import { describeMemoryError, memoryRepository } from "../../memory/memory.repository";
import type { ConversationNote, Memory, MemoryCharacter, MemoryShare } from "../../memory/memory.model";

export interface MemoryData {
  loading: boolean;
  error: string;
  memories: Memory[];
  shares: MemoryShare[];
  characters: MemoryCharacter[];
  notes: ConversationNote[];
  paused: boolean;
  reload: () => Promise<void>;
  /** Runs a change, then refreshes. Returns an error message to show, or "" when it worked. */
  run: (change: () => Promise<unknown>) => Promise<string>;
}

/** Everything the Memory page needs, loaded together. All of it is the signed-in person's own data. */
export function useMemoryData(): MemoryData {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [memories, setMemories] = useState<Memory[]>([]);
  const [shares, setShares] = useState<MemoryShare[]>([]);
  const [characters, setCharacters] = useState<MemoryCharacter[]>([]);
  const [notes, setNotes] = useState<ConversationNote[]>([]);
  const [paused, setPaused] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [mem, sh, chars, nts, pz] = await Promise.all([
        memoryRepository.listMemories(),
        memoryRepository.listShares(),
        memoryRepository.listCharacters(),
        memoryRepository.listNotes(),
        memoryRepository.isPaused(),
      ]);
      setMemories(mem);
      setShares(sh);
      setCharacters(chars);
      setNotes(nts);
      setPaused(pz);
      setError("");
    } catch {
      setError("Couldn't load your memories. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const run = useCallback(
    async (change: () => Promise<unknown>): Promise<string> => {
      try {
        await change();
        await reload();
        return "";
      } catch (caught) {
        await reload();
        return describeMemoryError(caught);
      }
    },
    [reload]
  );

  return { loading, error, memories, shares, characters, notes, paused, reload, run };
}
