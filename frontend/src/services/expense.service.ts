/** Auto-generated — run: node scripts/generate-api-services.mjs */
import { KriosBaseService } from "@/services/krios-base.service";
import type { ExpenseRes } from "@/model/expenses";

export type ExpenseImportRes = {
  created: number;
  skipped: number;
  items: ExpenseRes[];
  errors: string[];
};

export class ExpenseService extends KriosBaseService<ExpenseRes> {
  constructor() {
    super("Expense");
  }

  async importRows(req: { orgId: number; rows: Array<Partial<ExpenseRes>> }): Promise<ExpenseImportRes> {
    return this.postAction<typeof req, ExpenseImportRes>("Import", req);
  }
}

export const expenseService = new ExpenseService();
