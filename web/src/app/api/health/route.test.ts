import { expect, test, vi } from "vitest";

import { GET } from "@/app/api/health/route";
import { isDatabaseUp } from "@/server/data/health";
import { isEngineUp } from "@/server/engine/health";

vi.mock("@/server/data/health", () => ({ isDatabaseUp: vi.fn() }));
vi.mock("@/server/engine/health", () => ({ isEngineUp: vi.fn() }));

test.each([
  { database: true, engine: true, code: 200, status: "ok" },
  { database: false, engine: true, code: 503, status: "unavailable" },
  { database: true, engine: false, code: 503, status: "unavailable" },
])(
  "database $database and engine $engine gives $code",
  async ({ database, engine, code, status }) => {
    vi.mocked(isDatabaseUp).mockResolvedValue(database);
    vi.mocked(isEngineUp).mockResolvedValue(engine);

    const response = await GET();

    expect(response.status).toBe(code);
    expect(await response.json()).toEqual({
      status,
      database: database ? "up" : "down",
      engine: engine ? "up" : "down",
    });
  },
);
