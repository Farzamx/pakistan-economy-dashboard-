// Phase 1 (L3): getUserEconomicProfile names the owner explicitly — the id the Auth server validates for this session — on top of RLS.
// The browser Supabase client is mocked; the cross-user check against a real database is in the Staging test (scratchpad p1/l3_rls).

import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.hoisted(() => vi.fn());
const eqMock = vi.hoisted(() => vi.fn());
const maybeSingleMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: getUserMock },
    from: fromMock,
  }),
}));

import { NotSignedInError, getUserEconomicProfile } from "./economicProfile";

beforeEach(() => {
  for (const m of [getUserMock, eqMock, maybeSingleMock, fromMock]) m.mockReset();
  fromMock.mockReturnValue({ select: () => ({ eq: eqMock }) });
  eqMock.mockReturnValue({ maybeSingle: maybeSingleMock });
});

describe("getUserEconomicProfile ownership", () => {
  it("filters on the validated user's own id", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "user-a" } }, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: { user_id: "user-a", city: "Lahore" }, error: null });
    const profile = await getUserEconomicProfile();
    expect(fromMock).toHaveBeenCalledWith("user_economic_profile");
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-a");
    expect(profile?.city).toBe("Lahore");
  });

  it("returns null when the owner has no saved profile", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "user-b" } }, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: null });
    expect(await getUserEconomicProfile()).toBeNull();
    expect(eqMock).toHaveBeenCalledWith("user_id", "user-b");
  });

  it("refuses a signed-out caller before any query", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(getUserEconomicProfile()).rejects.toBeInstanceOf(NotSignedInError);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("refuses when the Auth server rejects the session (invalid identity), even if a user object is present", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "user-a" } }, error: { message: "invalid JWT" } });
    await expect(getUserEconomicProfile()).rejects.toBeInstanceOf(NotSignedInError);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("takes no user id from its caller (no parameter to pass one)", () => {
    expect(getUserEconomicProfile.length).toBe(0);
  });

  it("propagates a database error unchanged (the caller falls back to the local copy)", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: { id: "user-a" } }, error: null });
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(getUserEconomicProfile()).rejects.toEqual({ message: "boom" });
  });
});
