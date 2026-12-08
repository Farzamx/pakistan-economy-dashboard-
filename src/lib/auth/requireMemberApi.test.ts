import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.hoisted(() => vi.fn());
const createClientMock = vi.hoisted(() => vi.fn(async () => ({ auth: { getUser: getUserMock } })));
vi.mock("@/lib/supabase/server", () => ({ createClient: createClientMock }));

import { MEMBERS_ONLY_CACHE_CONTROL, requireMemberApi } from "./requireMemberApi";

beforeEach(() => {
  getUserMock.mockReset();
  createClientMock.mockClear();
});

async function expectRefusal(res: Response | null) {
  expect(res).not.toBeNull();
  expect(res!.status).toBe(401);
  expect(res!.headers.get("cache-control")).toBe("private, no-store");
  expect(res!.headers.get("www-authenticate")).toBe('Bearer realm="PEIC"');
  expect(await res!.json()).toEqual({ error: "login_required" });
}

describe("requireMemberApi", () => {
  it("lets a user validated by the Auth server through (null)", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });
    expect(await requireMemberApi()).toBeNull();
    expect(getUserMock).toHaveBeenCalledTimes(1); // auth.getUser(): validated by the server, not the cookie's own claims
  });

  it("refuses a signed-out caller", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expectRefusal(await requireMemberApi());
  });

  it("refuses when the Auth server rejects the token (forged / expired / revoked)", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: { message: "invalid JWT" } });
    await expectRefusal(await requireMemberApi());
  });

  it("refuses when an error comes back even alongside a user object (fails closed)", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: { message: "inconsistent" } });
    await expectRefusal(await requireMemberApi());
  });

  it("refuses when Supabase is unreachable or the client cannot be created (fails closed)", async () => {
    getUserMock.mockRejectedValueOnce(new Error("network down"));
    await expectRefusal(await requireMemberApi());
    createClientMock.mockRejectedValueOnce(new Error("cookies() unavailable"));
    await expectRefusal(await requireMemberApi());
  });

  it("members-only responses are never stored by a shared cache", () => {
    expect(MEMBERS_ONLY_CACHE_CONTROL).toBe("private, no-store");
  });
});
