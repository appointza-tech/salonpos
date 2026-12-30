export class LoginHistoryRes {
  id: number = 0;
  orgId: number = 0;
  locationId: number = 0;
  userId: number = 0;
  userName: string = "";
  identifier: string = "";
  role: string = "";
  outlet: string = "";
  eventName: string = "";
  success: boolean = false;
  reason: string = "";
  ipAddress: string = "";
  userAgent: string = "";
  device: string = "";
  acceptLanguage: string = "";
  city: string = "";
  region: string = "";
  country: string = "";
  location: string = "";
  createdon: string = "";
}

export class LoginHistorySelectReq {
  id: number = 0;
  orgId: number = 0;
  userId: number = 0;
  success: string = "";
}
