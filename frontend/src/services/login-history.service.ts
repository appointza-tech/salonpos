import { KriosBaseService } from "@/services/krios-base.service";
import type { LoginHistoryRes, LoginHistorySelectReq } from "@/model/login-history";

export class LoginHistoryService extends KriosBaseService<LoginHistoryRes> {
  constructor() {
    super("LoginHistory");
  }

  async list(req: LoginHistorySelectReq = new LoginHistorySelectReq()): Promise<LoginHistoryRes[]> {
    return this.postAction<LoginHistorySelectReq, LoginHistoryRes[]>("Select", req);
  }
}

export const loginHistoryService = new LoginHistoryService();
