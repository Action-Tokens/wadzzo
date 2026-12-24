import { beforeEach, describe, expect, it, vi } from "vitest";

const stopped = vi.fn<(db: unknown, id: string) => Promise<boolean>>();
vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({
  isJobCancelled: (db: unknown, id: string) => stopped(db, id),
  setJobProgress: async () => undefined,
}));

import { Run, StoppedError } from "./run";

const newRun = () => new Run("job-1", {} as never, "conv-1", { engine: false });

describe("stopping an answer (the chat's Stop)", () => {
  beforeEach(() => stopped.mockReset());

  it("checkStop throws StoppedError once the job is stopped", async () => {
    stopped.mockResolvedValue(true);
    await expect(newRun().checkStop()).rejects.toBeInstanceOf(StoppedError);
    expect(stopped).toHaveBeenCalledWith(expect.anything(), "job-1");
  });

  it("checkStop lets a running job go on", async () => {
    stopped.mockResolvedValue(false);
    await expect(newRun().checkStop()).resolves.toBeUndefined();
  });
});
