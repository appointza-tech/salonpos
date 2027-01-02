import { describe, expect, it } from "vitest";
import { getCustomerRewardOptions } from "@/pages/Loyalty/rewards/reward-quote";
import { salonToday } from "@/pages/Book/salon-time";
import type { Db } from "@/store";

describe("getCustomerRewardOptions", () => {
  it("returns two Pending wheel spins with the same label", () => {
    const db: Db = {
      wheelSpins: [
        {
          id: 101,
          customerId: 47,
          status: "Pending",
          label: "Referral · Percentage discount 10",
          rewardType: "Percentage discount",
          orgId: 4,
          createdAt: salonToday(),
        },
        {
          id: 102,
          customerId: 47,
          status: "Pending",
          label: "Referral · Percentage discount 10",
          rewardType: "Percentage discount",
          orgId: 4,
          createdAt: salonToday(),
        },
      ],
      scratchPlays: [],
      loyalty: [{ orgId: 4, rewardValidityDays: 365 }],
    };
    const opts = getCustomerRewardOptions(db, 47);
    expect(opts.wheelSpins).toHaveLength(2);
  });
});