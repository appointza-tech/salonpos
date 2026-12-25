import { describe, expect, it } from "vitest";
import {
  canDecideExpense,
  needsExpenseApproval,
  withReceptionistExpenses,
} from "@/pages/Expenses/expense-approval";

describe("expense approval", () => {
  it("sends outlet manager and receptionist expenses for approval", () => {
    expect(needsExpenseApproval("Outlet Manager")).toBe(true);
    expect(needsExpenseApproval("Receptionist")).toBe(true);
    expect(needsExpenseApproval("Owner")).toBe(false);
  });

  it("lets the assigned approver decide someone else's expense", () => {
    expect(
      canDecideExpense({
        actorId: 9,
        actorRoleName: "Outlet Manager",
        creatorId: 4,
        creatorApproverId: 9,
      }),
    ).toBe(true);
    expect(
      canDecideExpense({
        actorId: 4,
        actorRoleName: "Outlet Manager",
        creatorId: 4,
        creatorApproverId: 9,
      }),
    ).toBe(false);
    expect(
      canDecideExpense({
        actorId: 1,
        actorRoleName: "Owner",
        actorRoleCode: "ADMIN",
        creatorId: 4,
        creatorApproverId: 9,
      }),
    ).toBe(true);
  });

  it("adds expenses to receptionist screens", () => {
    expect(withReceptionistExpenses("Receptionist", ["/pos"])).toEqual(["/pos", "/expenses"]);
    expect(withReceptionistExpenses("Outlet Manager", ["/pos"])).toEqual(["/pos"]);
  });
});
