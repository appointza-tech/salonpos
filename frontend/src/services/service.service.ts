/** Auto-generated — run: node scripts/generate-api-services.mjs */
import { KriosBaseService } from "@/services/krios-base.service";
import type { ServiceRes } from "@/model/services";
import type { ApplyToOutletsRes } from "@/lib/outlet-apply";

export class ServiceService extends KriosBaseService<ServiceRes> {
  constructor() {
    super("Service");
  }

  async applyToOutlets(req: { orgId: number; itemIds: number[]; targetLocationIds: number[] }): Promise<ApplyToOutletsRes> {
    return this.postAction<typeof req, ApplyToOutletsRes>("ApplyToOutlets", req);
  }

  async frequent(req: { orgId: number; locationId: number; limit?: number }): Promise<{
    items: Array<{ serviceId: number; name: string; count: number; pinned: boolean }>;
    pinnedIds: number[];
  }> {
    return this.postAction<typeof req, {
      items: Array<{ serviceId: number; name: string; count: number; pinned: boolean }>;
      pinnedIds: number[];
    }>("Frequent", req);
  }

  async pinFrequent(req: { orgId: number; locationId: number; serviceId: number; pinned: boolean }) {
    return this.postAction<typeof req, {
      items: Array<{ serviceId: number; name: string; count: number; pinned: boolean }>;
      pinnedIds: number[];
    }>("PinFrequent", req);
  }
}

export const serviceService = new ServiceService();
