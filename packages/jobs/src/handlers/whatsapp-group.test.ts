import { beforeEach, describe, expect, it, mock } from "bun:test";

const hoisted = <T>(factory: () => T): T => factory();

const mocks = hoisted(() => ({
  createWhatsAppGroup: mock(async () => ({ jid: "123@g.us" })),
  enqueue: mock(async () => "job-1"),
  getUserPhone: mock(async () => "+919800000000"),
  insertValues: mock(async () => undefined),
  addOrInvite: mock(
    async (_jid: string, _phone: string, _userId: string) => undefined
  ),
  getGroupablePhone: mock(async () => "+919800000000" as string | null),
  getAllGroupJidsForUser: mock(
    async (_userId: string, _options?: { currentOnly?: boolean }) =>
      mocks.groupJids
  ),
  groupJids: [] as string[],
  memberRows: [] as { userId: string }[],
  remove: mock(async (_jid: string, _phone: string) => undefined),
  userRows: [] as { banned: boolean | null; phone: string | null }[],
  selectFrom: [] as unknown[],
  updateSet: [] as unknown[],
}));

mock.module("@pi-dash/db", () => ({
  db: {
    insert: () => ({ values: mocks.insertValues }),
    select: () => ({
      from: (table: unknown) => {
        mocks.selectFrom.push(table);
        // Awaited for member lists; `.limit()` reads one user.
        return {
          where: () =>
            Object.assign(Promise.resolve(mocks.memberRows), {
              limit: async () => mocks.userRows,
            }),
        };
      },
    }),
    update: () => ({
      set: (values: unknown) => {
        mocks.updateSet.push(values);
        return { where: async () => undefined };
      },
    }),
  },
}));
mock.module("@pi-dash/whatsapp/cloud", () => ({
  isCloudApiEnabled: () => false,
}));
mock.module("@pi-dash/whatsapp/groups", () => ({
  addOrInviteToWhatsAppGroup: mocks.addOrInvite,
  addUsersToWhatsAppGroup: mock(),
  createWhatsAppGroup: mocks.createWhatsAppGroup,
  getAllGroupJidsForUser: mocks.getAllGroupJidsForUser,
  getTeamWhatsAppGroupJid: mock(),
  inviteToWhatsAppGroup: mock(),
  manageOrientationGroupMembership: mock(),
  removeFromWhatsAppGroup: mocks.remove,
}));
mock.module("@pi-dash/whatsapp/users", () => ({
  filterGroupable: mock(async (userIds: string[]) => userIds),
  getGroupablePhone: mocks.getGroupablePhone,
  getUserPhone: mocks.getUserPhone,
  getUserPhones: mock(),
}));
mock.module("../enqueue", () => ({ enqueue: mocks.enqueue }));
mock.module("uuidv7", () => ({ uuidv7: () => "group-1" }));

const { handleWhatsAppCreateGroup, handleWhatsAppSyncUser } =
  await import("./whatsapp-group");
const { teamMember } = await import("@pi-dash/db/schema/team");
const { teamEventMember } = await import("@pi-dash/db/schema/team-event");

function job(entityType: "event" | "team", entityId: string) {
  return {
    data: { creatorUserId: "creator", entityId, entityType, groupName: "G" },
    id: "job-1",
  } as never;
}

beforeEach(() => {
  mock.clearAllMocks();
  mocks.memberRows = [];
  mocks.selectFrom.length = 0;
  mocks.updateSet.length = 0;
});

describe("handleWhatsAppCreateGroup", () => {
  it("links the group, then adds the team's members except the creator", async () => {
    mocks.memberRows = [
      { userId: "creator" },
      { userId: "u1" },
      { userId: "u2" },
    ];

    await handleWhatsAppCreateGroup([job("team", "t1")]);

    expect(mocks.createWhatsAppGroup).toHaveBeenCalledWith("G", [
      "+919800000000",
    ]);
    expect(mocks.updateSet).toEqual([{ whatsappGroupId: "group-1" }]);
    expect(mocks.selectFrom).toEqual([teamMember]);
    expect(mocks.enqueue).toHaveBeenCalledWith(
      "whatsapp-add-members",
      { groupId: "group-1", userIds: ["u1", "u2"] },
      { singletonKey: "whatsapp-link-team-t1-group-1" }
    );
  });

  it("reads event members for an event group", async () => {
    mocks.memberRows = [{ userId: "u3" }];

    await handleWhatsAppCreateGroup([job("event", "e1")]);

    expect(mocks.selectFrom).toEqual([teamEventMember]);
    expect(mocks.enqueue).toHaveBeenCalledWith(
      "whatsapp-add-members",
      { groupId: "group-1", userIds: ["u3"] },
      { singletonKey: "whatsapp-link-event-e1-group-1" }
    );
  });

  it("queues nothing when no one else is on the team yet", async () => {
    mocks.memberRows = [{ userId: "creator" }];

    await handleWhatsAppCreateGroup([job("team", "t1")]);

    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("doesn't fail the job, and so create a second group, when queueing fails", async () => {
    mocks.memberRows = [{ userId: "u1" }];
    mocks.enqueue.mockRejectedValueOnce(new Error("queue down"));

    await handleWhatsAppCreateGroup([job("team", "t1")]);

    expect(mocks.updateSet).toEqual([{ whatsappGroupId: "group-1" }]);
  });
});

describe("handleWhatsAppSyncUser", () => {
  const syncJob = { data: { userId: "u1" }, id: "job-2" } as never;

  beforeEach(() => {
    mocks.groupJids = ["team@g.us", "all@g.us"];
    mocks.userRows = [{ banned: false, phone: "+919811111111" }];
  });

  it("puts someone who agreed back in each of their current groups", async () => {
    await handleWhatsAppSyncUser([syncJob]);

    expect(mocks.getAllGroupJidsForUser).toHaveBeenCalledWith("u1", {
      currentOnly: true,
    });
    expect(mocks.addOrInvite.mock.calls).toEqual([
      ["team@g.us", "+919811111111", "u1"],
      ["all@g.us", "+919811111111", "u1"],
    ]);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("takes someone who said no out of every group", async () => {
    mocks.getGroupablePhone.mockResolvedValueOnce(null);

    await handleWhatsAppSyncUser([syncJob]);

    expect(mocks.getAllGroupJidsForUser).toHaveBeenCalledWith("u1", {
      currentOnly: false,
    });
    expect(mocks.remove.mock.calls).toEqual([
      ["team@g.us", "+919811111111"],
      ["all@g.us", "+919811111111"],
    ]);
    expect(mocks.addOrInvite).not.toHaveBeenCalled();
  });

  it("takes a banned person out of every group even if they agreed", async () => {
    mocks.userRows = [{ banned: true, phone: "+919811111111" }];

    await handleWhatsAppSyncUser([syncJob]);

    expect(mocks.remove).toHaveBeenCalledTimes(2);
    expect(mocks.addOrInvite).not.toHaveBeenCalled();
  });

  it("finishes the other groups, then fails for a retry, when one fails", async () => {
    mocks.getGroupablePhone.mockResolvedValueOnce(null);
    mocks.remove.mockRejectedValueOnce(new Error("gateway down"));

    await expect(handleWhatsAppSyncUser([syncJob])).rejects.toThrow(
      "Failed to sync 1/2 groups"
    );
    expect(mocks.remove).toHaveBeenCalledTimes(2);
  });
});
