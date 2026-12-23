import { describe, expect, it } from "vitest";

describe("Support Tickets Ownership & Account Saving", () => {
  it("generates TKT-XXXXXX, saves to user account, and enforces strict owner-only tracking", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevPath = process.env.CRICSCORE_TEST_STORE_PATH;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    process.env.CRICSCORE_TEST_STORE_PATH = `/tmp/cricscore-tickets-${Date.now()}.json`;

    try {
      const store = await import("@/lib/store");
      store.resetLocalStoreCacheForTests();

      const created = await store.createContactMessage({
        user_id: "user-owner-1",
        name: "Arjun",
        email: "arjun@example.com",
        category: "SCORING_ISSUE",
        subject: "Over count discrepancy",
        message: "Please verify the 4th over count in Match 2.",
        client_ip: "127.0.0.1",
      });

      expect(created.ticket_code).toMatch(/^TKT-[A-F0-9]{6}$/);
      expect(created.status).toBe("OPEN");

      // Owner sees it in Account & Privacy saved list
      const ownerList = await store.listUserSavedTickets("user-owner-1");
      expect(ownerList).toHaveLength(1);
      expect(ownerList[0].ticket_code).toBe(created.ticket_code);
      expect("client_ip" in ownerList[0]).toBe(false);

      // Different user cannot see or track it
      const otherList = await store.listUserSavedTickets("user-other-2");
      expect(otherList).toHaveLength(0);

      const otherLookup = await store.findContactMessageByTicket(
        created.ticket_code,
        { userId: "user-other-2", email: "other@example.com" }
      );
      expect(otherLookup.ticket).toBeNull();
      expect(otherLookup.forbidden).toBe(true);

      // Owner can track by ticket_id directly
      const ownerLookup = await store.findContactMessageByTicket(
        created.ticket_code,
        { userId: "user-owner-1" }
      );
      expect(ownerLookup.forbidden).toBe(false);
      expect(ownerLookup.ticket?.ticket_code).toBe(created.ticket_code);

      // Admin can view and update status
      const updated = await store.updateContactMessage(created.id, {
        status: "RESOLVED",
        admin_reply: "Corrected and verified.",
      });
      expect(updated?.status).toBe("RESOLVED");
      expect(updated?.admin_reply).toBe("Corrected and verified.");
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      process.env.CRICSCORE_TEST_STORE_PATH = prevPath;
    }
  });
});
